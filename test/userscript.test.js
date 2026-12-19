import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import { domains, matches, siteOf } from "../src/sites.js";

test("the installer is limited to four site families and explicit media hosts", async () => {
  const script = await readFile("social-downloads.user.js", "utf8");
  assert.ok(script.startsWith("// ==UserScript==\n"));
  const header = script.split("// ==/UserScript==")[0];
  assert.deepEqual(Object.keys(domains).sort(), [
    "instagram",
    "pinterest",
    "reddit",
    "x",
  ]);
  assert.deepEqual(
    [...header.matchAll(/^\/\/ @match\s+(\S+)/gm)].map((m) => m[1]),
    matches,
  );
  assert.doesNotMatch(
    header,
    /@connect\s+\*|@include|@require|@grant\s+unsafeWindow/,
  );
  assert.match(header, /@noframes/);
  assert.doesNotMatch(script, /browser\.(downloads|runtime|tabs|storage)/);
  for (const domain of [
    "facebook.com",
    "youtube.com",
    "tiktok.com",
    "bsky.app",
  ]) {
    assert.equal(siteOf("https://www." + domain + "/"), undefined);
  }
});
