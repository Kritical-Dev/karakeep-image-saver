import assert from "node:assert/strict";
import { test } from "node:test";

import {
  SaveError,
  apiRequest,
  headerValue,
  httpError,
  parseErrorText,
} from "../src/core/http.js";

test("httpError maps statuses to codes and preserves status", () => {
  assert.equal(httpError(0, "").code, "network");
  assert.equal(httpError(401, "").code, "auth");
  assert.equal(httpError(401, "").status, 401);
  assert.equal(
    httpError(403, "API key is missing required scope").code,
    "auth",
  );
  assert.equal(httpError(403, "quota exceeded").code, "other");
  assert.equal(httpError(404, "").code, "not_found");
  assert.equal(httpError(413, "").code, "too_large");
  assert.equal(httpError(429, "").code, "rate_limited");
  assert.equal(httpError(400, "").code, "unsupported");
  assert.equal(httpError(500, "").code, "other");
});

test("only 413 is retryable by default (400 is non-retryable to avoid duplicate uploads)", () => {
  assert.equal(httpError(413, "").retryable, true);
  assert.equal(httpError(400, "").retryable, false);
  assert.equal(httpError(401, "").retryable, false);
  assert.equal(httpError(404, "").retryable, false);
  assert.equal(httpError(429, "").retryable, false);
});

test("apiRequest fails closed when GM_xmlhttpRequest is unavailable", async () => {
  const prevGm = globalThis.GM_xmlhttpRequest;
  const prevFetch = globalThis.fetch;
  let fetchCalled = false;
  delete globalThis.GM_xmlhttpRequest;
  globalThis.fetch = () => {
    fetchCalled = true;
    throw new Error("fetch should not be called");
  };

  try {
    await assert.rejects(
      () => apiRequest({ method: "GET", url: "https://example.com" }),
      (err) => err instanceof SaveError && err.code === "grant_missing",
    );
    assert.equal(fetchCalled, false);
  } finally {
    if (prevGm !== undefined) globalThis.GM_xmlhttpRequest = prevGm;
    globalThis.fetch = prevFetch;
  }
});

test("parseErrorText unwraps common error shapes", () => {
  assert.equal(
    parseErrorText('{"error":"Asset is too big"}'),
    "Asset is too big",
  );
  assert.equal(
    parseErrorText('{"message":"API key is missing required scope"}'),
    "API key is missing required scope",
  );
  assert.equal(parseErrorText('{"error":{"message":"nested"}}'), "nested");
  assert.equal(parseErrorText("plain failure"), "plain failure");
  assert.equal(parseErrorText(""), "");
});

test("headerValue reads a header out of a raw header block case-insensitively", () => {
  const raw = "HTTP/2 200\r\nContent-Type: image/png\r\nx-cdn: abc";
  assert.equal(headerValue(raw, "content-type"), "image/png");
  assert.equal(headerValue(raw, "Content-Type"), "image/png");
  assert.equal(headerValue(raw, "missing"), "");
  assert.equal(headerValue("", "content-type"), "");
});

test("SaveError keeps its code, detail, and status", () => {
  const error = new SaveError("auth", "nope", "detail", false, 403);
  assert.equal(error.code, "auth");
  assert.equal(error.detail, "detail");
  assert.equal(error.retryable, false);
  assert.equal(error.status, 403);
  assert.equal(error instanceof Error, true);
});
