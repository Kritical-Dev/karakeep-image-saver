import assert from "node:assert/strict";
import { test } from "node:test";

import {
  MIN_IMAGE_SIZE,
  buildImageCandidates,
  findImageAt,
  isLargeEnough,
} from "../src/core/targeting.js";
import { pinterest } from "../src/plugins/pinterest.js";

function fakeRect(left, top, width, height) {
  return {
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
  };
}

test("findImageAt skips ownHost and resolves direct IMG or wrapped IMG under overlay", () => {
  const host = { tagName: "DIV" };
  const img = {
    tagName: "IMG",
    getBoundingClientRect: () => fakeRect(10, 10, 200, 200),
  };

  // Direct IMG hit after skipping ownHost.
  assert.equal(
    findImageAt(50, 50, host, () => [host, img]),
    img,
  );

  // Overlay div covering a link wrapper that contains the IMG.
  const link = {
    tagName: "A",
    querySelectorAll: () => [img],
  };
  const overlayDiv = {
    tagName: "DIV",
    closest: (selector) => (selector.includes("a") ? link : null),
  };
  assert.equal(
    findImageAt(50, 50, host, () => [overlayDiv]),
    img,
  );

  // Pointer outside IMG bounds inside wrapper returns null.
  assert.equal(
    findImageAt(500, 500, host, () => [overlayDiv]),
    null,
  );
});

test("isLargeEnough checks max of rendered and intrinsic dimensions on both axes", () => {
  assert.equal(
    isLargeEnough(
      { naturalWidth: 50, naturalHeight: 50 },
      fakeRect(0, 0, MIN_IMAGE_SIZE, MIN_IMAGE_SIZE),
    ),
    true,
  );
  assert.equal(
    isLargeEnough(
      { naturalWidth: 400, naturalHeight: 400 },
      fakeRect(0, 0, 80, 80),
    ),
    true,
  );
  assert.equal(
    isLargeEnough(
      { naturalWidth: 400, naturalHeight: 40 },
      fakeRect(0, 0, 400, 40),
    ),
    false,
  );
});

test("buildImageCandidates enforces HTTPS and plugin.isAllowedImageUrl on all candidates", () => {
  const fakeImg = {
    currentSrc: "https://i.pinimg.com/236x/ab/cd/hash.jpg",
    getAttribute: () =>
      "http://127.0.0.1/secret.png 9999w, https://evil.com/big.jpg 5000w",
  };

  const candidates = buildImageCandidates(fakeImg, pinterest);
  assert.equal(candidates.length, 5);
  assert.equal(
    candidates.every((url) => url.startsWith("https://i.pinimg.com/")),
    true,
  );

  // Even a buggy plugin returning non-HTTPS or disallowed URLs gets filtered.
  const buggyPlugin = {
    isAllowedImageUrl: (url) => url.startsWith("https://cdn.example.com/"),
    getImageCandidates: () => [
      "http://cdn.example.com/insecure.jpg",
      "https://127.0.0.1/private.jpg",
      "https://cdn.example.com/ok.jpg",
    ],
  };
  assert.deepEqual(
    buildImageCandidates(
      { currentSrc: "https://cdn.example.com/ok.jpg" },
      buggyPlugin,
    ),
    ["https://cdn.example.com/ok.jpg"],
  );
});
