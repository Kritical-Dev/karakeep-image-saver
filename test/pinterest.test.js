import assert from "node:assert/strict";
import { test } from "node:test";

import { cleanTitle, pickTitle } from "../src/core/naming.js";
import {
  cleanPinterestTitle,
  isPinimgUrl,
  normalizePinimgUrl,
  originalPinimgUrl,
  parseSrcset,
  pinimgImageCandidates,
  pinimgSizeRank,
  pinimgUrlWithSize,
  pinterest,
} from "../src/plugins/pinterest.js";

const size = (value) => `https://i.pinimg.com/${value}/ab/cd/hash.jpg`;

test("isPinimgUrl allows only https pinimg.com hosts without userinfo", () => {
  assert.equal(isPinimgUrl(size("736x")), true);
  assert.equal(isPinimgUrl("https://pinimg.com/a/b.jpg"), true);
  assert.equal(isPinimgUrl("http://i.pinimg.com/736x/a/b.jpg"), false);
  assert.equal(isPinimgUrl("https://127.0.0.1?.pinimg.com/"), false);
  assert.equal(isPinimgUrl("https://evil.com#.pinimg.com/"), false);
  assert.equal(isPinimgUrl("https://user:pass@i.pinimg.com/a/b.jpg"), false);
  assert.equal(isPinimgUrl("https://notpinimg.com/a/b.jpg"), false);
  assert.equal(isPinimgUrl("http://169.254.169.254/latest/meta-data/"), false);
});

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

test("pinimgImageCandidates walks down from the displayed size and rejects non-pinimg URLs", () => {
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
  assert.deepEqual(pinimgImageCandidates("https://i.pinimg.com/a.jpg", null), [
    "https://i.pinimg.com/a.jpg",
  ]);
  assert.deepEqual(
    pinimgImageCandidates("https://example.com/a.jpg", null),
    [],
  );
});

test("pinimgImageCandidates merges srcset without duplicates and strips non-pinimg URLs", () => {
  const srcset = [
    `${size("474x")} 474w`,
    `${size("1200x")} 1200w`,
    "http://127.0.0.1:8080/secret.png 9999w",
    "https://169.254.169.254?.pinimg.com/ 9999w",
  ].join(", ");

  assert.deepEqual(pinimgImageCandidates(size("236x"), srcset), [
    size("originals"),
    size("1200x"),
    size("736x"),
    size("474x"),
    size("236x"),
  ]);
});

test("pinterest plugin strips Pinterest-specific title boilerplate and noise", () => {
  assert.equal(
    cleanTitle("This may contain: a red barn", cleanPinterestTitle),
    "a red barn",
  );
  assert.equal(
    cleanTitle("This may contain an image of: a red barn", cleanPinterestTitle),
    "a red barn",
  );
  assert.equal(
    cleanTitle("This contains an image of: a red barn", cleanPinterestTitle),
    "a red barn",
  );
  assert.equal(cleanTitle("This pin may contain: x", cleanPinterestTitle), "x");
  assert.equal(
    cleanTitle("This may contain a red barn", cleanPinterestTitle),
    "a red barn",
  );
  assert.equal(
    cleanTitle("Cozy Cabin | Pinterest", cleanPinterestTitle),
    "Cozy Cabin",
  );
  assert.equal(cleanTitle("This may contain:", cleanPinterestTitle), "");
  assert.equal(
    pickTitle(
      ["Pin", "Pinterest", "Cozy Cabin | Pinterest"],
      "Pinterest",
      pinterest,
    ),
    "Cozy Cabin",
  );
});

test("pinterest.findInlineTargets injects beside hover and closeup action buttons and skips avatars", () => {
  const avatar = {
    currentSrc: "https://i.pinimg.com/75x75_RS/ab/cd/avatar.jpg",
    naturalWidth: 75,
    naturalHeight: 75,
    getBoundingClientRect: () => ({ width: 32, height: 32 }),
  };
  const pinImg = {
    currentSrc: size("736x"),
    naturalWidth: 736,
    naturalHeight: 1100,
    getBoundingClientRect: () => ({ width: 236, height: 350 }),
  };
  const hoverBar = { id: "hover-bar" };
  const pinCard = {
    querySelector: (sel) => (sel.includes("pin-action-bar") ? hoverBar : null),
    querySelectorAll: (sel) => (sel === "img" ? [avatar, pinImg] : []),
  };

  const closeupBar = {
    id: "closeup-bar",
    closest: () => closeupBody,
  };
  const closeupBody = {
    querySelectorAll: (sel) => (sel === "img" ? [pinImg] : []),
  };

  const fakeDoc = {
    querySelectorAll: (sel) => {
      if (sel.includes("closeup-action-bar")) return [closeupBar];
      if (sel.includes("pinWrapper")) return [pinCard];
      return [];
    },
  };

  const targets = pinterest.findInlineTargets(fakeDoc);
  assert.equal(targets.length, 2);
  assert.equal(targets[0].container, closeupBar);
  assert.equal(targets[0].variant, "pill");
  assert.deepEqual(targets[0].getImages(), [pinImg]);
  assert.equal(targets[1].container, hoverBar);
  assert.equal(targets[1].variant, "pill");
  assert.deepEqual(targets[1].getImages(), [pinImg]);
});
