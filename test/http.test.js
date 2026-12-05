import assert from "node:assert/strict";
import { test } from "node:test";

import {
  SaveError,
  headerValue,
  httpError,
  parseErrorText,
} from "../src/core/http.js";

test("httpError maps statuses to codes", () => {
  assert.equal(httpError(401, "").code, "auth");
  assert.equal(
    httpError(403, "API key is missing required scope").code,
    "auth",
  );
  assert.equal(httpError(403, "quota exceeded").code, "other");
  assert.equal(httpError(413, "").code, "too_large");
  assert.equal(httpError(429, "").code, "rate_limited");
  assert.equal(httpError(400, "").code, "unsupported");
  assert.equal(httpError(500, "").code, "other");
});

test("only image-size failures are retryable", () => {
  assert.equal(httpError(413, "").retryable, true);
  assert.equal(httpError(400, "").retryable, true);
  assert.equal(httpError(401, "").retryable, false);
  assert.equal(httpError(429, "").retryable, false);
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

test("headerValue reads a header out of a raw header block", () => {
  const raw = "HTTP/2 200\r\ncontent-type: image/png\r\nx-cdn: abc";
  assert.equal(headerValue(raw, "content-type"), "image/png");
  assert.equal(headerValue(raw, "missing"), "");
  assert.equal(headerValue("", "content-type"), "");
});

test("SaveError keeps its code and detail", () => {
  const error = new SaveError("auth", "nope", "detail");
  assert.equal(error.code, "auth");
  assert.equal(error.detail, "detail");
  assert.equal(error.retryable, false);
  assert.equal(error instanceof Error, true);
});
