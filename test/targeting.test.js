import assert from "node:assert/strict";
import { test } from "node:test";

import {
  MIN_IMAGE_SIZE,
  buildImageCandidates,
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
