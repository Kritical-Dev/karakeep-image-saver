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
