import assert from "node:assert/strict";
import test from "node:test";

import {
  INLINE_ATTR,
  InlineManager,
  classifyMutations,
} from "../src/core/inline.js";

test("classifyMutations ignores our own inline button mounts and detects external additions", () => {
  const ownHost = {
    nodeType: 1,
    hasAttribute: (name) => name === INLINE_ATTR,
  };
  const nativeOverlay = {
    nodeType: 1,
    hasAttribute: () => false,
  };

  assert.deepEqual(
    classifyMutations([
      { type: "childList", addedNodes: [ownHost], removedNodes: [] },
      { type: "childList", addedNodes: [], removedNodes: [ownHost] },
    ]),
    { hasExternalChange: false, hasExternalAddition: false },
  );

  assert.deepEqual(
    classifyMutations([
      { type: "childList", addedNodes: [nativeOverlay], removedNodes: [] },
    ]),
    { hasExternalChange: true, hasExternalAddition: true },
  );

  assert.deepEqual(
    classifyMutations([
      { type: "childList", addedNodes: [], removedNodes: [nativeOverlay] },
    ]),
    { hasExternalChange: true, hasExternalAddition: false },
  );
});

test("InlineManager.onMutations scans immediately before paint on external element insertion and coalesces same-frame bursts", () => {
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  const rafCallbacks = [];
  let scheduledTimers = 0;

  globalThis.window = {
    requestAnimationFrame(cb) {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    },
    cancelAnimationFrame() {},
    setTimeout() {
      scheduledTimers += 1;
      return scheduledTimers;
    },
    clearTimeout() {},
  };
  globalThis.document = {};

  try {
    let scanCalls = 0;
    const manager = new InlineManager({
      plugin: {
        findInlineTargets() {
          scanCalls += 1;
          return [];
        },
      },
      onActivate() {},
      onContextMenu() {},
    });

    const nativeOverlay = { nodeType: 1, hasAttribute: () => false };
    const ownHost = {
      nodeType: 1,
      hasAttribute: (name) => name === INLINE_ATTR,
    };

    // Own host mount does nothing.
    manager.onMutations([
      { type: "childList", addedNodes: [ownHost], removedNodes: [] },
    ]);
    assert.equal(scanCalls, 0);
    assert.equal(scheduledTimers, 0);

    // First external element addition runs synchronously before paint (0ms lag).
    manager.onMutations([
      { type: "childList", addedNodes: [nativeOverlay], removedNodes: [] },
    ]);
    assert.equal(scanCalls, 1);
    assert.equal(rafCallbacks.length, 1);

    // Second external addition in the same frame coalesces to next rAF.
    manager.onMutations([
      { type: "childList", addedNodes: [nativeOverlay], removedNodes: [] },
    ]);
    assert.equal(scanCalls, 1);
    assert.equal(scheduledTimers, 0);

    // Flushing rAF executes the coalesced scan once.
    rafCallbacks.shift()();
    assert.equal(scanCalls, 2);

    // Pure removal falls back to debounced scan.
    manager.onMutations([
      { type: "childList", addedNodes: [], removedNodes: [nativeOverlay] },
    ]);
    assert.equal(scanCalls, 2);
    assert.equal(scheduledTimers, 1);
  } finally {
    globalThis.window = originalWindow;
    globalThis.document = originalDocument;
  }
});

test("InlineManager.scan reads saved storage once per pass and skips unchanged button redraws", () => {
  const originalDocument = globalThis.document;
  const prevGet = globalThis.GM_getValue;
  const prevSet = globalThis.GM_setValue;
  let gmGetCalls = 0;
  let replaceChildrenCalls = 0;

  globalThis.GM_getValue = (key, fallback) => {
    gmGetCalls += 1;
    if (key === "karakeep.saved") {
      return { "k:1": { at: 1, id: "bm_1" } };
    }
    return fallback;
  };
  globalThis.GM_setValue = () => {};

  const makeEl = (tag) => {
    const el = {
      tagName: tag.toUpperCase(),
      dataset: {},
      style: { cssText: "", setProperty() {} },
      isConnected: true,
      attributes: new Map(),
      setAttribute(name, value) {
        this.attributes.set(name, value);
      },
      addEventListener() {},
      append() {},
      remove() {
        this.isConnected = false;
      },
      replaceChildren() {
        replaceChildrenCalls += 1;
      },
      attachShadow() {
        return { append() {} };
      },
    };
    return el;
  };
  globalThis.document = {
    createElement: makeEl,
    createElementNS: (_ns, tag) => makeEl(tag),
  };

  try {
    const targets = Array.from({ length: 5 }, (_, idx) => ({
      container: { append() {} },
      getMediaItems: () => [{ type: "image", key: `k:${idx + 1}` }],
    }));

    const manager = new InlineManager({
      plugin: { findInlineTargets: () => targets },
      getOptions: () => ({ mode: "karakeep", allowVideos: true }),
      onActivate() {},
      onContextMenu() {},
    });

    manager.scan();
    // Only 1 GM_getValue call for karakeep.saved across all 5 targets!
    assert.equal(gmGetCalls, 1);
    const drawsAfterFirstScan = replaceChildrenCalls;

    // Second unchanged scan still reads saved once and performs 0 icon redraws.
    manager.scan();
    assert.equal(gmGetCalls, 2);
    assert.equal(replaceChildrenCalls, drawsAfterFirstScan);
  } finally {
    globalThis.document = originalDocument;
    if (prevGet === undefined) delete globalThis.GM_getValue;
    else globalThis.GM_getValue = prevGet;
    if (prevSet === undefined) delete globalThis.GM_setValue;
    else globalThis.GM_setValue = prevSet;
  }
});

test("InlineManager inserts before a native control and releases mount observers on replacement and teardown", (t) => {
  const origDoc = globalThis.document;
  const origWindow = globalThis.window;
  t.after(() => {
    globalThis.document = origDoc;
    globalThis.window = origWindow;
  });

  const element = () => ({
    isConnected: true,
    dataset: {},
    style: {},
    setAttribute() {},
    addEventListener() {},
    append() {},
    replaceChildren() {},
    remove() {
      this.isConnected = false;
    },
    attachShadow: element,
  });
  globalThis.document = { createElement: element, createElementNS: element };
  globalThis.window = { removeEventListener() {} };
  let mounts = 0;
  let stops = 0;
  let inserted;
  const share = {};
  const target = {
    before: share,
    container: {
      insertBefore(host, anchor) {
        assert.equal(anchor, share);
        inserted = host;
      },
    },
    observeMount(host) {
      assert.equal(host, inserted);
      mounts++;
      return () => stops++;
    },
    getMediaItems: () => [{ type: "image", key: "reddit:media/test" }],
  };
  const manager = new InlineManager({
    plugin: { findInlineTargets: () => [target] },
  });
  manager.scan();
  assert.ok(inserted);
  manager.scan();
  assert.equal(mounts, 1);
  const previous = inserted;
  previous.nodeType = 1;
  previous.hasAttribute = (name) => name === INLINE_ATTR;
  let rescan;
  globalThis.window.setTimeout = (cb) => {
    rescan = cb;
    return 1;
  };
  previous.remove();
  manager.onMutations([
    {
      type: "childList",
      target: target.container,
      removedNodes: [previous],
    },
  ]);
  assert.equal(typeof rescan, "function");
  rescan();
  assert.notEqual(inserted, previous);
  assert.equal(mounts, 2);
  assert.equal(stops, 1);
  assert.equal(manager.entries.size, 1);
  manager.destroy();
  assert.equal(stops, 2);
  assert.equal(inserted.isConnected, false);
  assert.equal(manager.entries.size, 0);
});

test("compact post icons reflect the current destination, including local-only video", () => {
  const manager = new InlineManager({ plugin: {} });
  const target = {
    variant: "compact",
    getMediaItems: () => [{ type: "image", key: "photo" }],
  };
  let rendered;
  const control = {
    getState: () => "idle",
    setState: (...args) => {
      rendered = args;
    },
  };
  manager.syncEntry({ control, target }, { mode: "local" }, {});
  assert.equal(rendered[2], "download");
  manager.syncEntry({ control, target }, { mode: "karakeep" }, {});
  assert.equal(rendered[2], "idle");
  target.getMediaItems = () => [{ type: "video", key: "clip" }];
  manager.syncEntry({ control, target }, { mode: "karakeep" }, {});
  assert.equal(rendered[2], "download");
  manager.syncEntry(
    { control, target },
    { mode: "karakeep" },
    { clip: { localPath: "saved.mp4" } },
  );
  assert.equal(rendered[0], "saved");
});
