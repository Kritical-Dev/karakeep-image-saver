import assert from "node:assert/strict";
import { test } from "node:test";

import { normalizeConfig } from "../src/core/config.js";

test("normalizeConfig trims and normalizes the server", () => {
  assert.deepEqual(
    normalizeConfig({ server: " https://example.com/ ", apiKey: " k " }),
    { server: "https://example.com", apiKey: "k", lists: {} },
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

test("normalizeConfig keeps per-site lists", () => {
  const config = normalizeConfig({
    server: "https://example.com",
    apiKey: "k",
    lists: {
      pinterest: { id: "list_1", name: "Inspiration" },
      x: { id: "list_2", name: "Later" },
    },
  });

  assert.deepEqual(config.lists, {
    pinterest: { id: "list_1", name: "Inspiration" },
    x: { id: "list_2", name: "Later" },
  });
});

test("normalizeConfig drops broken list entries", () => {
  const config = normalizeConfig({
    server: "https://example.com",
    apiKey: "k",
    lists: {
      good: { id: "list_1", name: "Fine" },
      noId: { name: "No id" },
      emptyId: { id: "" },
      notAnObject: "nope",
      nullEntry: null,
    },
  });

  assert.deepEqual(config.lists, {
    good: { id: "list_1", name: "Fine" },
  });
});
