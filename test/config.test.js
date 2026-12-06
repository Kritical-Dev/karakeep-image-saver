import assert from "node:assert/strict";
import { test } from "node:test";

import {
  CONFIG_KEY,
  getConfig,
  getDefaultList,
  isExplicitInbox,
  isInsecureRemoteServer,
  normalizeConfig,
  normalizeServerUrl,
  parseCustomHeadersJson,
  saveConfig,
  setDefaultList,
} from "../src/core/config.js";
import { SAVED_KEY } from "../src/core/saved.js";

function withGmStore(initial, run) {
  const store = new Map(Object.entries(initial));
  const previous = {
    get: globalThis.GM_getValue,
    set: globalThis.GM_setValue,
  };
  globalThis.GM_getValue = (key, fallback) =>
    store.has(key) ? store.get(key) : fallback;
  globalThis.GM_setValue = (key, value) => store.set(key, value);
  try {
    return run(store);
  } finally {
    if (previous.get === undefined) delete globalThis.GM_getValue;
    else globalThis.GM_getValue = previous.get;
    if (previous.set === undefined) delete globalThis.GM_setValue;
    else globalThis.GM_setValue = previous.set;
  }
}

test("normalizeConfig trims and normalizes the server", () => {
  assert.deepEqual(
    normalizeConfig({ server: " https://example.com/ ", apiKey: " k " }),
    {
      server: "https://example.com",
      apiKey: "k",
      lists: {},
      customHeaders: {},
    },
  );
  assert.equal(
    normalizeServerUrl("https://example.com/karakeep///"),
    "https://example.com/karakeep",
  );
});

test("normalizeConfig rejects unusable or malformed server URLs", () => {
  assert.equal(normalizeConfig(null), null);
  assert.equal(normalizeConfig({}), null);
  assert.equal(normalizeConfig({ server: "https://example.com" }), null);
  assert.equal(normalizeConfig({ server: "", apiKey: "k" }), null);
  assert.equal(normalizeConfig({ server: "https://", apiKey: "k" }), null);
  assert.equal(
    normalizeConfig({ server: "ftp://example.com", apiKey: "k" }),
    null,
  );
  assert.equal(normalizeConfig({ server: "example.com", apiKey: "k" }), null);
  assert.equal(
    normalizeConfig({ server: "https://example.com?foo=bar", apiKey: "k" }),
    null,
  );
  assert.equal(
    normalizeConfig({ server: "https://example.com#frag", apiKey: "k" }),
    null,
  );
  assert.equal(
    normalizeConfig({ server: "https://user:pass@example.com", apiKey: "k" }),
    null,
  );
});

test("isInsecureRemoteServer warns on remote http but allows localhost and https", () => {
  assert.equal(isInsecureRemoteServer("http://karakeep.example.com"), true);
  assert.equal(isInsecureRemoteServer("http://192.168.1.50:3000"), true);
  assert.equal(isInsecureRemoteServer("http://localhost:3000"), false);
  assert.equal(isInsecureRemoteServer("http://127.0.0.1:3000"), false);
  assert.equal(isInsecureRemoteServer("http://[::1]:3000"), false);
  assert.equal(isInsecureRemoteServer("https://karakeep.example.com"), false);
});

test("normalizeConfig keeps per-site lists and valid custom headers", () => {
  const config = normalizeConfig({
    server: "https://example.com",
    apiKey: "k",
    lists: {
      pinterest: { id: "list_1", name: "Inspiration" },
      x: { id: "list_2", name: "Later" },
    },
    customHeaders: {
      "CF-Access-Client-Id": "id-123",
      Authorization: "Basic nope",
      "Content-Type": "text/plain",
      "Bad\r\nHeader": "x",
      "X-Injected": "a\r\nb",
    },
  });

  assert.deepEqual(config.lists, {
    pinterest: { id: "list_1", name: "Inspiration" },
    x: { id: "list_2", name: "Later" },
  });
  assert.deepEqual(config.customHeaders, {
    "CF-Access-Client-Id": "id-123",
  });
});

test("normalizeConfig drops broken list entries", () => {
  const config = normalizeConfig({
    server: "https://example.com",
    apiKey: "k",
    lists: {
      good: { id: "list_1", name: "Fine" },
      noId: { name: "No id" },
      emptyId: { id: "" },
      notAnObject: "nope",
      nullEntry: null,
    },
  });

  assert.deepEqual(config.lists, {
    good: { id: "list_1", name: "Fine" },
  });
});

test("parseCustomHeadersJson validates syntax, types, reserved names, and CRLF", () => {
  assert.deepEqual(parseCustomHeadersJson(""), { ok: true, headers: {} });
  assert.deepEqual(parseCustomHeadersJson('{"CF-Access-Client-Id": "abc"}'), {
    ok: true,
    headers: { "CF-Access-Client-Id": "abc" },
  });
  assert.equal(parseCustomHeadersJson("not json").ok, false);
  assert.equal(parseCustomHeadersJson("[]").ok, false);
  assert.equal(parseCustomHeadersJson('{"Authorization": "x"}').ok, false);
  assert.equal(parseCustomHeadersJson('{"Content-Type": "x"}').ok, false);
  assert.equal(parseCustomHeadersJson('{"X-Test": "a\\nb"}').ok, false);
  assert.equal(parseCustomHeadersJson('{"Bad Name": "a"}').ok, false);
});

test("saveConfig resets lists and saved cache on server/key change and merges cross-tab updates", () => {
  withGmStore(
    {
      [CONFIG_KEY]: {
        server: "https://one.example.com",
        apiKey: "key-1",
        lists: { pinterest: { id: "l1", name: "Inspo" } },
        customHeaders: {},
      },
      [SAVED_KEY]: {
        "ab/cd/1.jpg": { at: 1, id: "b1" },
        "x:video/99": { at: 2, localPath: "x/clip.mp4" },
        "both/2.jpg": { at: 3, id: "b2", localPath: "pinterest/two.jpg" },
      },
    },
    (store) => {
      // Updating customHeaders keeps lists and saved cache intact.
      assert.equal(saveConfig({ customHeaders: { "X-Proxy": "yes" } }), true);
      assert.deepEqual(getConfig().lists, {
        pinterest: { id: "l1", name: "Inspo" },
      });
      assert.equal(store.get(SAVED_KEY)["ab/cd/1.jpg"]?.id, "b1");

      // Another tab updates the API key in storage; saving a list shouldn't
      // revert the rotated key.
      store.set(CONFIG_KEY, {
        ...store.get(CONFIG_KEY),
        apiKey: "key-from-tab-2",
      });
      assert.equal(
        saveConfig({ lists: { pinterest: { id: "l2", name: "Art" } } }),
        true,
      );
      assert.equal(getConfig().apiKey, "key-from-tab-2");

      // Switching servers clears old server list IDs and Karakeep bookmark IDs
      // while preserving independent local download history.
      assert.equal(
        saveConfig({ server: "https://two.example.com", apiKey: "key-2" }),
        true,
      );
      assert.deepEqual(getConfig().lists, {});
      assert.deepEqual(store.get(SAVED_KEY), {
        "x:video/99": { at: 2, localPath: "x/clip.mp4" },
        "both/2.jpg": { at: 3, localPath: "pinterest/two.jpg" },
      });
    },
  );
});

test("setDefaultList distinguishes explicit inbox preference from unset default list", () => {
  withGmStore(
    {
      [CONFIG_KEY]: {
        server: "https://one.example.com",
        apiKey: "key-1",
        lists: {},
        customHeaders: {},
      },
    },
    () => {
      assert.equal(getDefaultList("x"), undefined);
      assert.equal(isExplicitInbox("x"), false);

      // Explicitly choosing inbox stores `{ inbox: true }`.
      assert.equal(setDefaultList("x", null), true);
      assert.equal(getDefaultList("x"), undefined);
      assert.equal(isExplicitInbox("x"), true);

      // Choosing a concrete list clears the explicit inbox flag.
      assert.equal(setDefaultList("x", { id: "list_x", name: "X" }), true);
      assert.deepEqual(getDefaultList("x"), { id: "list_x", name: "X" });
      assert.equal(isExplicitInbox("x"), false);

      // Clearing after a 404 resets to unset (so plugin default can re-resolve).
      assert.equal(setDefaultList("x", null, { clear: true }), true);
      assert.equal(getDefaultList("x"), undefined);
      assert.equal(isExplicitInbox("x"), false);
    },
  );
});
