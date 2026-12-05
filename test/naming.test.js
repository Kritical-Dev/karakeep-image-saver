import assert from "node:assert/strict";
import { test } from "node:test";

import {
  buildFileName,
  cleanTitle,
  extensionForContentType,
  pickTitle,
  slugify,
} from "../src/core/naming.js";

test("cleanTitle strips Pinterest UI noise", () => {
  assert.equal(cleanTitle("This may contain: a red barn"), "a red barn");
  assert.equal(
    cleanTitle("This may contain an image of: a red barn"),
    "a red barn",
  );
  assert.equal(
    cleanTitle("This contains an image of: a red barn"),
    "a red barn",
  );
  assert.equal(cleanTitle("This pin may contain: x"), "x");
  assert.equal(cleanTitle("This may contain a red barn"), "a red barn");
  assert.equal(cleanTitle("Image of: a cat"), "a cat");
  assert.equal(cleanTitle("Cozy Cabin | Pinterest"), "Cozy Cabin");
  assert.equal(cleanTitle("  lots   of\tspace  "), "lots of space");
});

test("cleanTitle leaves unrelated text alone", () => {
  assert.equal(cleanTitle("This is a test"), "This is a test");
  assert.equal(cleanTitle(undefined), "");
  assert.equal(cleanTitle("This may contain:"), "");
});

test("pickTitle skips noise and empty candidates", () => {
  assert.equal(pickTitle(["photo", "Real Title"], "Pinterest"), "Real Title");
  assert.equal(pickTitle(["  Cozy   Cabin "], "Pinterest"), "Cozy Cabin");
  assert.match(
    pickTitle(["", "image", "  "], "Pinterest"),
    /^Pinterest image \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/,
  );
});

test("pickTitle falls back to a timestamp", () => {
  const title = pickTitle(
    ["", "image"],
    "Pinterest",
    new Date("2026-12-05T14:03:00"),
  );
  assert.equal(title, "Pinterest image 2026-12-05 14:03");
});

test("slugify produces filesystem-safe names", () => {
  assert.equal(
    slugify("Cozy Cabin — Winter ✨ 2026!"),
    "cozy-cabin-winter-2026",
  );
  assert.equal(slugify("!!!"), "");
  assert.equal(slugify("A".repeat(200)).length, 80);
});

test("buildFileName uses the content type", () => {
  assert.equal(buildFileName("Cozy Cabin", "image/webp"), "cozy-cabin.webp");
  assert.equal(buildFileName("", "image/jpeg"), "image.jpg");
  assert.equal(extensionForContentType("image/avif"), ".jpg");
});
