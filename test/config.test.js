import assert from "node:assert/strict";
import { test } from "node:test";

import { normalizeConfig } from "../src/core/config.js";

test("normalizeConfig trims and normalizes the server", () => {
  assert.deepEqual(
    normalizeConfig({ server: " https://example.com/ ", apiKey: " k " }),
    {
      server: "https://example.com",
      apiKey: "k",
      listId: undefined,
      listName: undefined,
    },
  );
  assert.equal(
    normalizeConfig({ server: "https://example.com", apiKey: "k", listId: "" })
      .listId,
    undefined,
  );
});

test("normalizeConfig rejects unusable input", () => {
  assert.equal(normalizeConfig(null), null);
  assert.equal(normalizeConfig({}), null);
  assert.equal(normalizeConfig({ server: "https://example.com" }), null);
  assert.equal(normalizeConfig({ server: "", apiKey: "k" }), null);
  assert.equal(
    normalizeConfig({ server: "ftp://example.com", apiKey: "k" }),
    null,
  );
  assert.equal(normalizeConfig({ server: "example.com", apiKey: "k" }), null);
});

test("normalizeConfig keeps the default list", () => {
  const config = normalizeConfig({
    server: "https://example.com",
    apiKey: "k",
    listId: "list_1",
    listName: "Inspiration",
  });
  assert.equal(config.listId, "list_1");
  assert.equal(config.listName, "Inspiration");
});
