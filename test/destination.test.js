import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DESTINATIONS_KEY,
  exportAllDestinations,
  getDestination,
  importAllDestinations,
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
  // Strips Unicode format characters (ZWJ, zero-width space, bidi marks).
  assert.equal(sanitizeFolderPath("emoji\u200d\u200bfolder"), "emojifolder");
});

test("normalizeDestination defaults folder to pluginId and mode to karakeep", () => {
  assert.deepEqual(normalizeDestination(null, "x"), {
    mode: "karakeep",
    folder: "x",
    filenameTemplate: "",
    gallerySubfolders: false,
    karakeepListMode: "default",
    autoTag: false,
    syncNativeSave: true,
  });
  assert.deepEqual(
    normalizeDestination(
      {
        mode: "local",
        folder: "saved/{collection}",
        filenameTemplate: "{author}-{title}",
        gallerySubfolders: true,
      },
      "x",
    ),
    {
      mode: "local",
      folder: "saved/{collection}",
      filenameTemplate: "{author}-{title}",
      gallerySubfolders: true,
      karakeepListMode: "default",
      autoTag: false,
      syncNativeSave: true,
    },
  );
  assert.deepEqual(
    normalizeDestination(
      {
        mode: "unknown",
        folder: "",
        karakeepListMode: "collection",
        autoTag: true,
        syncNativeSave: false,
      },
      "pinterest",
    ),
    {
      mode: "karakeep",
      folder: "",
      filenameTemplate: "",
      gallerySubfolders: false,
      karakeepListMode: "collection",
      autoTag: true,
      syncNativeSave: false,
    },
  );
});

test("setDestination stores independent folders per site and merges across tabs", () => {
  withGmStore({}, (store) => {
    setDestination("x", { mode: "local", folder: "media/x" });
    assert.equal(isLocalMode("x"), true);
    assert.equal(isLocalMode("pinterest"), false);
    assert.equal(getDestination("x").folder, "media/x");
    assert.equal(getDestination("pinterest").folder, "pinterest");

    // Simulate another tab updating pinterest directly in storage.
    store.set(DESTINATIONS_KEY, {
      ...store.get(DESTINATIONS_KEY),
      pinterest: { mode: "local", folder: "pins", syncNativeSave: false },
    });

    setDestination("x", { folder: "x-clips" });
    assert.equal(getDestination("x").folder, "x-clips");
    assert.equal(getDestination("pinterest").folder, "pins");
    assert.equal(getDestination("pinterest").syncNativeSave, false);

    // Export / import round-trips sanitized destination settings.
    const exported = exportAllDestinations();
    assert.equal(exported.x.folder, "x-clips");
    store.clear();
    assert.equal(importAllDestinations(exported), true);
    assert.equal(getDestination("x").folder, "x-clips");
    assert.equal(getDestination("pinterest").folder, "pins");

    // Rejects empty payloads, invalid plugin IDs, and prototype keys.
    assert.equal(importAllDestinations({}), false);
    assert.equal(
      importAllDestinations(
        JSON.parse('{"__proto__":{"mode":"local"},"bad id!":{"mode":"local"}}'),
      ),
      false,
    );
    assert.equal({}.mode, undefined);
  });
});
