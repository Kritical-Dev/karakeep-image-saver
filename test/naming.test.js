import assert from "node:assert/strict";
import { test } from "node:test";

import {
  buildFileName,
  cleanTitle,
  disambiguateTitles,
  extensionForContentType,
  pickTitle,
  slugify,
} from "../src/core/naming.js";

test("cleanTitle strips generic prefixes and applies optional plugin cleanup", () => {
  assert.equal(cleanTitle("Image of: a cat"), "a cat");
  assert.equal(cleanTitle("Photo of a sunset"), "a sunset");
  assert.equal(cleanTitle("  lots   of\tspace  "), "lots of space");
  assert.equal(
    cleanTitle("Demo | Example", (s) => s.replace(/\s*\|\s*Example$/i, "")),
    "Demo",
  );
});

test("cleanTitle leaves unrelated text alone", () => {
  assert.equal(cleanTitle("This is a test"), "This is a test");
  assert.equal(cleanTitle(undefined), "");
});

test("pickTitle skips generic and plugin noise candidates", () => {
  assert.equal(pickTitle(["photo", "Real Title"], "Example"), "Real Title");
  assert.equal(
    pickTitle(["board", "Real Title"], "Example", { noiseTitles: ["board"] }),
    "Real Title",
  );
  assert.equal(pickTitle(["  Cozy   Cabin "], "Example"), "Cozy Cabin");
  assert.match(
    pickTitle(["", "image", "  "], "Example"),
    /^Example image \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/,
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

test("buildFileName uses the content type and disambiguateTitles numbers duplicates", () => {
  assert.equal(buildFileName("Cozy Cabin", "image/webp"), "cozy-cabin.webp");
  assert.equal(buildFileName("", "image/jpeg"), "image.jpg");
  assert.equal(buildFileName("Clip", "video/mp4", "video"), "clip.mp4");
  assert.equal(extensionForContentType("image/avif"), ".jpg");
  assert.deepEqual(disambiguateTitles(["Same", "Unique", "Same"]), [
    "Same (1/2)",
    "Unique",
    "Same (2/2)",
  ]);
});
