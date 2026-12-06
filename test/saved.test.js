import assert from "node:assert/strict";
import { test } from "node:test";

import {
  MAX_ENTRIES,
  SAVED_KEY,
  exportSaved,
  getKarakeepBookmarkId,
  getSavedEntry,
  importSaved,
  isSaved,
  isSavedForMode,
  markSaved,
  resetSaved,
} from "../src/core/saved.js";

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

test("markSaved merges with entries written by another tab", () => {
  withGmStore({}, (store) => {
    markSaved("img/a.jpg", "bm_a", 100);

    // Simulate a second tab writing another key directly into GM storage.
    store.set(SAVED_KEY, {
      ...store.get(SAVED_KEY),
      "img/b.jpg": { at: 200, id: "bm_b" },
    });

    markSaved("img/c.jpg", "bm_c", 300);

    assert.equal(isSaved("img/a.jpg"), true);
    assert.equal(isSaved("img/b.jpg"), true);
    assert.equal(isSaved("img/c.jpg"), true);
    assert.equal(getSavedEntry("img/b.jpg")?.id, "bm_b");
  });
});

test("markSaved prunes oldest entries past MAX_ENTRIES", () => {
  const seeded = {};
  for (let i = 0; i < MAX_ENTRIES; i += 1) {
    seeded[`img/${i}.jpg`] = { at: i + 1, id: `bm_${i}` };
  }

  withGmStore({ [SAVED_KEY]: seeded }, (store) => {
    markSaved("img/newest.jpg", "bm_new", MAX_ENTRIES + 10);

    const saved = store.get(SAVED_KEY);
    assert.equal(Object.keys(saved).length, MAX_ENTRIES);
    assert.equal(Boolean(saved["img/0.jpg"]), false);
    assert.equal(Boolean(saved["img/1.jpg"]), true);
    assert.equal(saved["img/newest.jpg"]?.id, "bm_new");

    resetSaved();
    assert.deepEqual(store.get(SAVED_KEY), {});
  });
});

test("isSavedForMode tracks local and Karakeep saves independently and reads legacy local entries", () => {
  withGmStore(
    {
      [SAVED_KEY]: {
        "legacy/a.jpg": { at: 1, id: "local:x/a.jpg" },
      },
    },
    () => {
      // Legacy local record counts for local mode, NOT Karakeep mode.
      assert.equal(isSavedForMode("legacy/a.jpg", "local"), true);
      assert.equal(isSavedForMode("legacy/a.jpg", "karakeep"), false);
      assert.equal(getKarakeepBookmarkId("legacy/a.jpg"), undefined);

      // Saving the same item to Karakeep preserves both records.
      markSaved("legacy/a.jpg", "bm_legacy", { mode: "karakeep", now: 2 });
      assert.equal(isSavedForMode("legacy/a.jpg", "local"), true);
      assert.equal(isSavedForMode("legacy/a.jpg", "karakeep"), true);
      assert.equal(getKarakeepBookmarkId("legacy/a.jpg"), "bm_legacy");

      // Fresh local save does not block Karakeep mode.
      markSaved("img/fresh.jpg", "x/fresh.jpg", { mode: "local", now: 3 });
      assert.equal(isSavedForMode("img/fresh.jpg", "local"), true);
      assert.equal(isSavedForMode("img/fresh.jpg", "karakeep"), false);
    },
  );
});

test("exportSaved and importSaved merge valid entries and ignore malformed data", () => {
  withGmStore({}, () => {
    markSaved("a/1", "bm_1", { mode: "karakeep", now: 10 });
    const exported = exportSaved();
    assert.equal(exported["a/1"].id, "bm_1");

    assert.equal(
      importSaved({
        "b/2": { localPath: "reddit/2.mp4", at: 20 },
        bad: { at: 30 },
      }),
      true,
    );
    assert.equal(isSavedForMode("a/1", "karakeep"), true);
    assert.equal(isSavedForMode("b/2", "local"), true);
    assert.equal(isSaved("bad"), false);
  });
});
