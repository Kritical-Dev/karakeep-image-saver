import assert from "node:assert/strict";
import { test } from "node:test";

import {
  normalizePinimgUrl,
  originalPinimgUrl,
  parseSrcset,
  pinimgImageCandidates,
  pinimgSizeRank,
  pinimgUrlWithSize,
} from "../src/plugins/pinterest.js";

const size = (value) => `https://i.pinimg.com/${value}/ab/cd/hash.jpg`;

test("normalizePinimgUrl ignores the size segment", () => {
  assert.equal(normalizePinimgUrl(size("736x")), "ab/cd/hash.jpg");
  assert.equal(normalizePinimgUrl(size("originals")), "ab/cd/hash.jpg");
  assert.equal(
    normalizePinimgUrl(`${size("236x")}?v=2`),
    normalizePinimgUrl(size("originals")),
  );
  assert.equal(normalizePinimgUrl("https://example.com/a/b.jpg"), "a/b.jpg");
});

test("pinimgUrlWithSize swaps the first path segment", () => {
  assert.equal(pinimgUrlWithSize(size("236x"), "originals"), size("originals"));
  assert.equal(
    pinimgUrlWithSize(`${size("236x")}?v=3`, "originals"),
    `${size("originals")}?v=3`,
  );
  assert.equal(
    pinimgUrlWithSize("https://example.com/a.jpg", "originals"),
    undefined,
  );
  assert.equal(
    pinimgUrlWithSize("https://i.pinimg.com/a.jpg", "originals"),
    undefined,
  );
  assert.equal(originalPinimgUrl(size("736x")), size("originals"));
});

test("pinimgSizeRank reads the encoded size", () => {
  assert.equal(pinimgSizeRank(size("236x")), 236);
  assert.equal(pinimgSizeRank(size("1200x")), 1200);
  assert.equal(pinimgSizeRank(size("originals")), Number.POSITIVE_INFINITY);
  assert.equal(
    pinimgSizeRank("https://i.pinimg.com/75x75_RS/ab/cd/hash.jpg"),
    75,
  );
  assert.equal(pinimgSizeRank("https://example.com/a/b.jpg"), undefined);
});

test("parseSrcset understands width and density descriptors", () => {
  assert.deepEqual(parseSrcset("a.jpg 1x, b.jpg 2x"), [
    { url: "a.jpg", width: undefined, density: 1 },
    { url: "b.jpg", width: undefined, density: 2 },
  ]);
  assert.deepEqual(parseSrcset(""), []);
  assert.deepEqual(parseSrcset(undefined), []);
});

test("pinimgImageCandidates walks down from the displayed size", () => {
  assert.deepEqual(pinimgImageCandidates(size("236x"), null), [
    size("originals"),
    size("1200x"),
    size("736x"),
    size("474x"),
    size("236x"),
  ]);
  assert.deepEqual(pinimgImageCandidates(size("736x"), null), [
    size("originals"),
    size("1200x"),
    size("736x"),
  ]);
  assert.deepEqual(pinimgImageCandidates(size("originals"), null), [
    size("originals"),
  ]);
  assert.deepEqual(pinimgImageCandidates("", null), []);
  assert.deepEqual(pinimgImageCandidates("https://example.com/a.jpg", null), [
    "https://example.com/a.jpg",
  ]);
});

test("pinimgImageCandidates merges srcset without duplicates", () => {
  const srcset = `${size("474x")} 474w, ${size("1200x")} 1200w`;
  assert.deepEqual(pinimgImageCandidates(size("236x"), srcset), [
    size("originals"),
    size("1200x"),
    size("736x"),
    size("474x"),
    size("236x"),
  ]);
});
