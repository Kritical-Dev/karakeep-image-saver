import assert from "node:assert/strict";
import { test } from "node:test";

import { SaveError } from "../src/core/http.js";
import {
  buildMultipartBody,
  createBookmark,
  describeTestError,
  downloadImage,
  fetchLists,
  testConnection,
  uploadAsset,
} from "../src/core/karakeep.js";

function withGmRequest(handler, run) {
  const previous = globalThis.GM_xmlhttpRequest;
  const calls = [];
  globalThis.GM_xmlhttpRequest = (options) => {
    calls.push(options);
    const result = handler(options, calls.length);
    if (result?.error) {
      options.onerror?.(result.error);
      return;
    }
    options.onload?.(result);
  };
  return Promise.resolve()
    .then(() => run(calls))
    .finally(() => {
      if (previous === undefined) delete globalThis.GM_xmlhttpRequest;
      else globalThis.GM_xmlhttpRequest = previous;
    });
}

const config = {
  server: "https://karakeep.example.com",
  apiKey: "secret-key",
  lists: {},
  customHeaders: { "CF-Access-Client-Id": "cf-id" },
};

test("testConnection falls back to /api/v1/bookmarks?limit=1 when users:read is missing", async () => {
  await withGmRequest(
    (req) => {
      if (req.url.endsWith("/api/v1/users/me")) {
        return {
          status: 403,
          responseText: JSON.stringify({
            message: "API key is missing required scope: users:read",
          }),
        };
      }
      if (req.url.endsWith("/api/v1/bookmarks?limit=1")) {
        return { status: 200, responseText: JSON.stringify({ bookmarks: [] }) };
      }
      return { status: 500, responseText: "" };
    },
    async (calls) => {
      const who = await testConnection(config);
      assert.equal(who, "connected");
      assert.equal(calls.length, 2);
      assert.equal(calls[0].headers["CF-Access-Client-Id"], "cf-id");
      assert.equal(calls[0].headers.Authorization, "Bearer secret-key");
      assert.equal(calls[1].headers["CF-Access-Client-Id"], "cf-id");
    },
  );
});

test("downloadImage never sends Authorization or customHeaders to image CDNs", async () => {
  await withGmRequest(
    () => ({
      status: 200,
      responseHeaders: "content-type: image/jpeg",
      response: new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" }),
    }),
    async (calls) => {
      const image = await downloadImage(
        "https://i.pinimg.com/originals/ab/cd/hash.jpg",
      );
      assert.equal(image.contentType, "image/jpeg");
      assert.deepEqual(Object.keys(calls[0].headers), ["Accept"]);
      assert.equal(calls[0].headers.Authorization, undefined);
      assert.equal(calls[0].headers["CF-Access-Client-Id"], undefined);
    },
  );
});

test("uploadAsset marks 400 retryable while createBookmark keeps 400 non-retryable", async () => {
  await withGmRequest(
    () => ({
      status: 400,
      responseText: JSON.stringify({ error: "Unsupported asset type" }),
    }),
    async () => {
      const blob = new Blob([new Uint8Array([1, 2, 3])], {
        type: "image/jpeg",
      });
      await assert.rejects(
        () => uploadAsset(blob, "test.jpg", "image/jpeg", config),
        (err) =>
          err instanceof SaveError &&
          err.status === 400 &&
          err.retryable === true,
      );

      await assert.rejects(
        () =>
          createBookmark(
            {
              assetId: "asset_1",
              fileName: "test.jpg",
              title: "Test",
              sourceUrl: "https://www.pinterest.com/pin/1/",
            },
            config,
          ),
        (err) =>
          err instanceof SaveError &&
          err.status === 400 &&
          err.retryable === false,
      );
    },
  );
});

test("fetchLists defaults missing userRole to owner for older Karakeep servers and surfaces 404", async () => {
  await withGmRequest(
    () => ({
      status: 200,
      responseText: JSON.stringify({
        lists: [
          { id: "1", name: "Old Server List" },
          { id: "2", name: "Smart", type: "smart", userRole: "owner" },
          { id: "3", name: "Read Only", type: "manual", userRole: "viewer" },
          { id: "4", name: "Shared Edit", type: "manual", userRole: "editor" },
        ],
      }),
    }),
    async () => {
      const lists = await fetchLists(config);
      assert.deepEqual(
        lists.map((l) => l.id),
        ["1", "4"],
      );
    },
  );

  await withGmRequest(
    () => ({ status: 404, responseText: "Not Found" }),
    async () => {
      await assert.rejects(
        () => fetchLists(config),
        (err) =>
          err instanceof SaveError &&
          err.code === "not_found" &&
          /doesn't support lists/i.test(err.message),
      );
    },
  );
});

test("buildMultipartBody sanitizes quotes, backslashes, and newlines", async () => {
  const blob = new Blob(["abc"], { type: "image/png" });
  const { body, contentType } = buildMultipartBody(
    blob,
    'bad"\\\r\nname.png',
    "image/png\r\nX-Injected: 1",
  );
  assert.match(contentType, /^multipart\/form-data; boundary=----karakeep/);
  const text = await body.text();
  assert.match(text, /filename="bad____name\.png"/);
  assert.equal(text.includes("X-Injected"), false);
});

test("describeTestError preserves 403 scope details and handles 401", () => {
  assert.equal(
    describeTestError(
      new SaveError(
        "auth",
        "API key is missing a scope",
        "API key is missing required scope: bookmarks:read",
        false,
        403,
      ),
    ),
    "API key is missing required scope: bookmarks:read",
  );
  assert.equal(
    describeTestError(new SaveError("auth", "Sign in", "", false, 401)),
    "That API key was rejected.",
  );
});
