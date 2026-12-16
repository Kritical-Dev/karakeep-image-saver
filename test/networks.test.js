import { test } from "node:test";
import assert from "node:assert/strict";
import { fixtures } from "./network-fixtures.js";
import { networks } from "../src/networks.js";
import { domains, names, matches, siteOf, kindOf } from "../src/sites.js";
import { variants, imageItem } from "../src/media.js";

test("every new network has a fixture, folder name, host permission and working file rules", () => {
  assert.deepEqual(Object.keys(networks), Object.keys(fixtures));
  for (const [site, [, path, media]] of Object.entries(fixtures)) {
    assert.ok(names[site]);
    for (const host of domains[site]) {
      assert.ok(matches.includes("https://*." + host + "/*"));
      assert.equal(siteOf("https://www." + host + "/feed"), site);
      assert.equal(siteOf("https://" + host + ".invalid/feed"), undefined);
    }
    const url = "https://" + path;
    assert.equal(
      kindOf(site, url),
      media === "video" ? "video" : "image",
      site,
    );
    assert.equal(kindOf(site, "https://bad.example/f.jpg"), undefined);
    assert.equal(kindOf(site, "http://" + path), undefined);
    assert.equal(
      kindOf(site, "https://" + new URL(url).hostname + ".invalid/f.jpg"),
      undefined,
    );
  }
});
test("Truth Social accepts only direct MP4s from Rumble video paths", () => {
  const base = "https://hugh.cdn.rumble.cloud";
  const clip = base + "/video/path/clip.mp4?token=abcd";
  assert.equal(kindOf("truthsocial", clip), "video");
  assert.equal(kindOf("truthsocial", base + "/ads/clip.mp4"), undefined);
  assert.equal(kindOf("truthsocial", base + "/video/clip.jpg"), undefined);
  assert.equal(kindOf("mastodon", clip), undefined);
});
test("full-size variants retain working previews and signed attachment queries", () => {
  const sky = "https://" + fixtures.bluesky[1];
  assert.deepEqual(variants("bluesky", sky), [
    sky.replace("thumbnail", "fullsize"),
    sky,
  ]);
  const mastodon = "https://" + fixtures.mastodon[1];
  assert.deepEqual(variants("mastodon", mastodon), [
    mastodon.replace("small", "original"),
    mastodon,
  ]);
  const discord = "https://" + fixtures.discord[1];
  assert.deepEqual(variants("discord", discord), [
    "https://cdn.discordapp.com/attachments/123/456/file.png?ex=123&hm=abc",
    discord,
  ]);
  assert.equal(
    variants("giphy", "https://" + fixtures.giphy[1])[0],
    "https://media1.giphy.com/media/hello/giphy.gif",
  );
});
test("extensionless Bluesky images and responsive URLs with commas remain intact", () => {
  const photo = "https://cdn.bsky.app/img/feed_thumbnail/plain/did:plc:abc/xyz";
  assert.equal(kindOf("bluesky", photo), "image");
  const url =
    "https://images.unsplash.com/photo-123?auto=format,compress&w=1280";
  const img = {
    getAttribute: (key) =>
      key === "srcset"
        ? url + " 1280w, https://images.unsplash.com/photo-123?w=100 100w"
        : null,
  };
  assert.equal(imageItem("unsplash", img).urls[0], url);
});
test("unrelated assets and streaming playlists are excluded", () => {
  for (const [site, path] of [
    ["bluesky", "cdn.bsky.app/img/avatar/plain/id@jpeg"],
    ["discord", "cdn.discordapp.com/avatars/123/avatar.png"],
    ["facebook", "static.xx.fbcdn.net/asset.png"],
    ["giphy", "media.giphy.com/avatars/id.jpg"],
    ["linkedin", "media.licdn.com/dms/image/v2/a/company-logo/0/abc"],
    ["youtube", "i.ytimg.com/vi/id/default.jpg"],
    ["unsplash", "images.unsplash.com/profile-123"],
    ["tiktok", "v16.tiktokcdn.com/a/stream.m3u8"],
  ])
    assert.equal(kindOf(site, "https://" + path), undefined);
});
