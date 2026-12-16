import { test } from "node:test";
import assert from "node:assert/strict";
import { alignXHeaders, pins, tweets, instagramPosts } from "../src/social.js";
import { redditPosts } from "../src/reddit.js";

function page(t, querySelectorAll) {
  globalThis.document = { querySelectorAll };
  t.after(() => {
    delete globalThis.document;
  });
}
function photo(src, closest = () => null) {
  return {
    src,
    width: 480,
    height: 420,
    alt: "Sample",
    closest,
    getAttribute: () => null,
    matches: (sel) => sel === "img",
  };
}
test("one pin yields one control, even with multiple image copies", (t) => {
  const row = {};
  const card = {
    closest: () => ({ href: "https://www.pinterest.com/pin/1234/" }),
    querySelector: (s) => (s.includes("action-bar") ? row : null),
    querySelectorAll: () => [],
  };
  const img = photo("https://i.pinimg.com/736x/ab/12/abc.jpg", (s) =>
    s.includes("pinWrapper") ? card : null,
  );
  page(t, () => [img, { ...img }]);
  const result = pins();
  assert.equal(result.length, 1);
  assert.equal(result[0].container, row);
  assert.equal(
    result[0].read().items[0].urls[0],
    "https://i.pinimg.com/originals/ab/12/abc.jpg",
  );
});
test("public X articles can lack test IDs, and quoted images stay separate", (t) => {
  const group = { id: "_r_4_-counts", closest: () => tweet };
  const quote = { closest: () => null };
  const img = photo(
    "https://pbs.twimg.com/media/testing?format=jpg&name=small",
    () => tweet,
  );
  const other = photo(
    "https://pbs.twimg.com/media/quote?format=jpg",
    () => quote,
  );
  const tweet = {
    matches: (s) => s === "article",
    querySelector: (s) =>
      s.includes("/status/")
        ? { href: "https://x.com/name/status/55555" }
        : null,
    querySelectorAll: (s) =>
      s.includes("img") ? [img, other] : s.includes("role=") ? [group] : [],
    contains: (n) => n === quote,
  };
  page(t, (s) => (s === "article" ? [tweet] : []));
  document.querySelector = () => null;
  const [target] = tweets();
  assert.equal(target.container, group);
  assert.equal(target.read().items.length, 1);
  assert.equal(target.read().id, "55555");
});
test("X centers Explain beside More without drifting on repeated scans", (t) => {
  const post = { querySelector: () => more };
  const more = {
    closest: () => post,
    getBoundingClientRect: () => ({ x: 64, y: 10, width: 16, height: 16 }),
  };
  let top = 13;
  const explain = {
    closest: () => post,
    style: { translate: "" },
    getBoundingClientRect: () => ({
      x: 30,
      y: top + (parseFloat(explain.style.translate.split(" ")[1]) || 0),
      width: 20,
      height: 20,
    }),
  };
  page(t, () => [explain]);
  alignXHeaders();
  alignXHeaders();
  assert.equal(explain.style.translate, "0px -5px");
  top = 4;
  alignXHeaders();
  assert.equal(explain.style.translate, "0px 4px");
  top = 8;
  alignXHeaders();
  assert.equal(explain.style.translate, "");
  top = 42;
  alignXHeaders();
  assert.equal(explain.style.translate, "");
  top = 12;
  explain.style.translate = "2px 1px";
  alignXHeaders();
  assert.equal(explain.style.translate, "2px 1px");
});
test("X waits for the post action bar instead of mounting beside Explain this post", (t) => {
  const image = photo("https://pbs.twimg.com/media/test.jpg", () => tweet);
  const header = {
    id: "",
    closest: () => tweet,
    querySelector: (s) => (s.includes("Explain this post") ? {} : null),
  };
  const groups = [header];
  const tweet = {
    matches: (s) => s === "article",
    querySelector: () => null,
    querySelectorAll: (s) =>
      s.includes("img") ? [image] : s.includes("role=") ? groups : [],
  };
  page(t, () => [tweet]);
  document.querySelector = () => null;
  assert.equal(tweets()[0].container, null);
  const actions = {
    ...header,
    querySelector: (s) => (s.includes("x-engagement-button") ? {} : null),
  };
  groups.push(actions);
  assert.equal(tweets()[0].container, actions);
  actions.querySelector = (s) =>
    s.includes('data-testid="reply"') ? {} : null;
  assert.equal(tweets()[0].container, actions);
});
test("public Instagram grid cards resolve without article wrappers", async (t) => {
  const image = photo("https://scontent-xx.cdninstagram.com/image.jpg");
  const anchor = {
    href: "https://www.instagram.com/user/p/AbCdEF/",
    closest: () => anchor,
    querySelector: (s) => (s === "img" ? image : null),
    querySelectorAll: (s) => (s.startsWith("img") ? [image] : []),
  };
  page(t, (s) => (s.includes("main a") ? [anchor] : []));
  globalThis.location = { pathname: "/user/" };
  t.after(() => {
    delete globalThis.location;
  });
  const [target] = instagramPosts();
  assert.equal(target.owner, anchor);
  assert.equal(target.data.id, "AbCdEF");
  assert.equal((await target.read()).items[0].kind, "image");
});
test("Warframe comments post and Home use one slot even with background and lazy copies", async (t) => {
  const attrs = {
    id: "t3_1yl7fd5",
    "content-href": "https://i.redd.it/jt9hyb0cgn7i1.png",
    "post-type": "image",
    "post-title": "Test new cascade",
  };
  const image = photo(
    "https://preview.redd.it/new-cascade-v0-jt9hyb0cgn7i1.png?width=640",
  );
  const frame = {
    querySelector: () => null,
    querySelectorAll: () => [image, { ...image, id: "background" }],
  };
  const post = {
    querySelectorAll: () => [],
    matches: () => false,
    closest: () => null,
    querySelector: (s) => (s.includes("post-media-container") ? frame : null),
    getAttribute: (k) => attrs[k],
  };
  page(t, () => [post]);
  const [target] = redditPosts();
  assert.equal(target.container, post);
  assert.equal(target.slot, "action-row-whitespace");
  assert.equal(target.data.kind, "Image");
  assert.equal((await target.read()).items.length, 1);
  attrs["view-type"] = "compactView";
  assert.equal(redditPosts()[0].slot, "action-bar-ad-cta");
  attrs["post-type"] = "video";
  attrs["content-href"] = "https://v.redd.it/clip";
  const [video] = redditPosts();
  assert.equal(video.data.kind, "Video");
  assert.deepEqual(video.data.items, []);
  assert.equal(video.data.lookup, true);
});
