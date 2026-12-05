import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DESTINATIONS_KEY,
  getDestination,
  isLocalMode,
  normalizeDestination,
  sanitizeFolderPath,
  setDestination,
} from "../src/core/destination.js";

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

test("sanitizeFolderPath strips path traversal, slashes, and illegal chars", () => {
  assert.equal(sanitizeFolderPath("x"), "x");
  assert.equal(sanitizeFolderPath("media/x/videos"), "media/x/videos");
  assert.equal(sanitizeFolderPath("  /media\\x/ "), "media/x");
  assert.equal(sanitizeFolderPath("../../etc/passwd"), "etc/passwd");
  assert.equal(sanitizeFolderPath("a/./b/../c"), "a/b/c");
  assert.equal(sanitizeFolderPath('bad:name*?"<>|'), "badname");
  assert.equal(sanitizeFolderPath("..."), "");
  assert.equal(sanitizeFolderPath(""), "");
});

test("normalizeDestination defaults folder to pluginId and mode to karakeep", () => {
  assert.deepEqual(normalizeDestination(null, "x"), {
    mode: "karakeep",
    folder: "x",
  });
  assert.deepEqual(
    normalizeDestination({ mode: "local", folder: "saved/x" }, "x"),
    { mode: "local", folder: "saved/x" },
  );
  assert.deepEqual(
    normalizeDestination({ mode: "unknown", folder: "" }, "pinterest"),
    { mode: "karakeep", folder: "" },
  );
});

test("setDestination stores independent folders per site and merges across tabs", () => {
  withGmStore({}, (store) => {
    setDestination("x", { mode: "local", folder: "media/x" });
    assert.equal(isLocalMode("x"), true);
    assert.equal(isLocalMode("pinterest"), false);
    assert.deepEqual(getDestination("x"), { mode: "local", folder: "media/x" });
    assert.deepEqual(getDestination("pinterest"), {
      mode: "karakeep",
      folder: "pinterest",
    });

    // Simulate another tab updating pinterest directly in storage.
    store.set(DESTINATIONS_KEY, {
      ...store.get(DESTINATIONS_KEY),
      pinterest: { mode: "local", folder: "pins" },
    });

    setDestination("x", { folder: "x-clips" });
    assert.deepEqual(getDestination("x"), { mode: "local", folder: "x-clips" });
    assert.deepEqual(getDestination("pinterest"), {
      mode: "local",
      folder: "pins",
    });
  });
});
