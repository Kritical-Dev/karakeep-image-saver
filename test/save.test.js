import assert from "node:assert/strict";
import { test } from "node:test";

import { SaveError } from "../src/core/http.js";
import { describeListError, performSave } from "../src/core/save.js";

const base = {
  candidates: ["a.jpg", "b.jpg", "c.jpg"],
  imageKey: "key",
  title: "Title",
  sourceUrl: "https://example.com/pin/1",
};

/** Build a fake `saveImage` that fails for some copies and records the order. */
function fakeSave(failures) {
  const tried = [];
  const saveImage = async (url) => {
    tried.push(url);
    const failure = failures[url];
    if (failure) throw failure;
    return { bookmarkId: `bookmark:${url}` };
  };
  return { tried, saveImage };
}

test("stops at the first copy that works", async () => {
  const { tried, saveImage } = fakeSave({});
  const result = await performSave({ ...base, saveImage });

  assert.deepEqual(tried, ["a.jpg"]);
  assert.deepEqual(result, { ok: true, bookmarkId: "bookmark:a.jpg" });
});

test("falls back only on retryable failures", async () => {
  const { tried, saveImage } = fakeSave({
    "a.jpg": new SaveError("network", "gone", "", true),
    "b.jpg": new SaveError("too_large", "too big", "", true),
  });
  const result = await performSave({ ...base, saveImage });

  assert.deepEqual(tried, ["a.jpg", "b.jpg", "c.jpg"]);
  assert.equal(result.ok, true);
});

test("does not retry auth or rate-limit failures", async () => {
  const auth = fakeSave({ "a.jpg": new SaveError("auth", "nope") });
  const authResult = await performSave({ ...base, saveImage: auth.saveImage });
  assert.deepEqual(auth.tried, ["a.jpg"]);
  assert.equal(authResult.ok, false);
  assert.equal(authResult.code, "auth");

  const limited = fakeSave({
    "a.jpg": new SaveError("rate_limited", "slow down"),
  });
  const limitedResult = await performSave({
    ...base,
    saveImage: limited.saveImage,
  });
  assert.deepEqual(limited.tried, ["a.jpg"]);
  assert.equal(limitedResult.code, "rate_limited");
});

test("returns the last failure when every copy fails", async () => {
  const failure = new SaveError("network", "all gone", "detail", true);
  const { tried, saveImage } = fakeSave({
    "a.jpg": failure,
    "b.jpg": failure,
    "c.jpg": failure,
  });
  const result = await performSave({ ...base, saveImage });

  assert.deepEqual(tried, ["a.jpg", "b.jpg", "c.jpg"]);
  assert.deepEqual(result, {
    ok: false,
    code: "network",
    message: "all gone",
  });
});

test("a list warning still counts as a successful save", async () => {
  const saveImage = async () => ({
    bookmarkId: "bookmark:1",
    warning: "Saved, but not added to the list",
  });
  const result = await performSave({ ...base, saveImage });

  assert.equal(result.ok, true);
  assert.equal(result.bookmarkId, "bookmark:1");
  assert.match(result.warning, /not added to the list/);
});

test("describeListError explains auth, 404, and detail cases", () => {
  assert.equal(
    describeListError(new SaveError("auth", "nope")),
    "Saved, but the key can't edit lists",
  );
  assert.equal(
    describeListError(new SaveError("not_found", "missing", "", false, 404)),
    "Saved, but that list no longer exists",
  );
  assert.equal(
    describeListError(new SaveError("other", "failed", "500 Server Error")),
    "Saved, but not added to the list: 500 Server Error",
  );
  assert.equal(
    describeListError(new Error("boom")),
    "Saved, but not added to the list",
  );
});
