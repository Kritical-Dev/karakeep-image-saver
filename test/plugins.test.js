import assert from "node:assert/strict";
import { test } from "node:test";

import { REQUIRED_PLUGIN_FIELDS } from "../src/plugin-api.js";
import { SITE_PLUGINS, getPluginForHost } from "../src/plugins/index.js";

test("every plugin implements the contract", () => {
  assert.ok(SITE_PLUGINS.length > 0);

  for (const plugin of SITE_PLUGINS) {
    for (const field of REQUIRED_PLUGIN_FIELDS) {
      assert.ok(plugin[field], `${plugin.id} is missing ${field}`);
    }
    assert.ok(plugin.pageMatches.length > 0, `${plugin.id} has no @match`);
    assert.equal(typeof plugin.matchesHost, "function");
    assert.equal(typeof plugin.getImageKey, "function");
  }
});

test("@match patterns are unique across plugins", () => {
  const seen = new Map();
  for (const plugin of SITE_PLUGINS) {
    for (const pattern of plugin.pageMatches) {
      assert.equal(seen.has(pattern), false, `${pattern} is duplicated`);
      seen.set(pattern, plugin.id);
    }
  }
});

test("plugins are selected by hostname and reject spoofed suffixes", () => {
  assert.equal(getPluginForHost("www.pinterest.com")?.id, "pinterest");
  assert.equal(getPluginForHost("pinterest.de")?.id, "pinterest");
  assert.equal(getPluginForHost("uk.pinterest.com")?.id, "pinterest");
  assert.equal(getPluginForHost("www.pinterest.co.uk")?.id, "pinterest");
  assert.equal(getPluginForHost("www.pinterest.com.au")?.id, "pinterest");
  assert.equal(getPluginForHost("x.com")?.id, "x");
  assert.equal(getPluginForHost("www.x.com")?.id, "x");
  assert.equal(getPluginForHost("twitter.com")?.id, "x");
  assert.equal(getPluginForHost("mobile.twitter.com")?.id, "x");
  assert.equal(getPluginForHost("www.instagram.com")?.id, "instagram");
  assert.equal(getPluginForHost("instagram.com")?.id, "instagram");
  assert.equal(getPluginForHost("m.instagram.com")?.id, "instagram");
  assert.equal(getPluginForHost("www.reddit.com")?.id, "reddit");
  assert.equal(getPluginForHost("old.reddit.com")?.id, "reddit");
  assert.equal(getPluginForHost("sh.reddit.com")?.id, "reddit");
  assert.equal(getPluginForHost("example.com"), undefined);
  assert.equal(getPluginForHost("notpinterest.com"), undefined);
  assert.equal(getPluginForHost("pinterest.com.evil.com"), undefined);
  assert.equal(getPluginForHost("x.com.evil.com"), undefined);
  assert.equal(getPluginForHost("notx.com"), undefined);
  assert.equal(getPluginForHost("instagram.com.evil.com"), undefined);
  assert.equal(getPluginForHost("notinstagram.com"), undefined);
  assert.equal(getPluginForHost("reddit.com.evil.com"), undefined);
  assert.equal(getPluginForHost("notreddit.com"), undefined);
});
