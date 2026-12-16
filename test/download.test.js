import { test } from "node:test";
import assert from "node:assert/strict";

const sender = {
  url: "https://www.reddit.com/r/Warframe/",
  tab: { id: 1 },
  frameId: 0,
};
const url = "https://i.redd.it/picture.png";
const post = {
  site: "reddit",
  title: "Picture",
  id: "abc",
  items: [{ kind: "image", urls: [url] }],
};
let send, changed, lookup, probes, downloads, db, click, menu;
const settings = { folders: { reddit: "Art" } };
globalThis.browser = {
  menus: {
    create(options) {
      menu = options;
    },
    onClicked: {
      addListener(fn) {
        click = fn;
      },
    },
  },
  runtime: {
    onInstalled: {
      addListener(fn) {
        fn();
      },
    },
    onMessage: {
      addListener: (fn) => {
        send = fn;
      },
    },
  },
  downloads: {
    onChanged: {
      addListener: (fn) => {
        changed = fn;
      },
    },
    onErased: { addListener() {} },
    async download(options) {
      downloads.push(options);
      return downloads.length;
    },
    async search({ id }) {
      return [{ id, state: lookup }];
    },
  },
  storage: {
    local: {
      get: async (key) => ({ [key]: db[key] }),
      set: async (values) => Object.assign(db, values),
    },
  },
};
await import("../src/background.js");
test.beforeEach(() => {
  lookup = "complete";
  probes = [];
  downloads = [];
  db = { ...settings };
  globalThis.fetch = async (url, options) => {
    probes.push(url);
    assert.equal(options.credentials, "omit");
    assert.equal(options.redirect, "error");
    return new Response(null, { headers: { "content-type": "image/png" } });
  };
});
const run = (p = post, source = sender, force = false) =>
  send({ type: "download", post: p, force }, source);
test("the background rejects cross-site, subframe and forged media requests", async () => {
  for (const source of [
    { ...sender, frameId: 1 },
    { ...sender, url: "https://x.com/" },
    { ...sender, tab: null },
  ]) {
    assert.ok((await run(post, source)).error);
  }
  assert.ok(
    (
      await run({
        ...post,
        items: [{ kind: "image", urls: ["https://bad.example/x.jpg"] }],
      })
    ).error,
  );
  assert.equal(probes.length, 0);
  assert.equal(downloads.length, 0);
});
test("only completed files enter duplicate history, with explicit re-download", async () => {
  assert.equal((await run()).saved, 1);
  assert.deepEqual(downloads, [
    {
      url,
      filename: "Art/Picture - abc.png",
      conflictAction: "uniquify",
      saveAs: false,
    },
  ]);
  assert.equal((await run()).skipped, 1);
  assert.equal(downloads.length, 1);
  assert.equal((await run(post, sender, true)).saved, 1);
  assert.equal(downloads.length, 2);
  assert.equal(db.recent.length, 1);
  assert.equal(db.recent[0].includes("picture"), false);
});
test("concurrent requests share one in-flight download and await Firefox", async () => {
  lookup = "in_progress";
  const both = Promise.all([run(), run()]);
  while (!downloads.length)
    await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(db.recent, undefined);
  changed({ id: 1, state: { current: "complete" } });
  await both;
  assert.equal(downloads.length, 1);
  assert.equal(db.recent.length, 1);
});
test("interrupted files can be retried", async () => {
  lookup = "interrupted";
  assert.equal((await run()).failed, 1);
  assert.equal(db.recent, undefined);
  lookup = "complete";
  assert.equal((await run()).saved, 1);
});
test("HTML returned for an original falls back to the preview", async () => {
  const preview = "https://preview.redd.it/picture.png?width=640";
  globalThis.fetch = async (src) =>
    new Response(null, {
      headers: { "content-type": src === preview ? "image/png" : "text/html" },
    });
  const response = await run({
    ...post,
    items: [{ kind: "image", urls: [preview] }],
  });
  assert.equal(response.saved, 1);
  assert.equal(downloads[0].url, preview);
});

test("Pinterest tries the original first and saves the next available size on failure", async () => {
  const source = "https://i.pinimg.com/236x/aa/bb/cc/test.jpg";
  globalThis.fetch = async (src) => {
    probes.push(src);
    return new Response(null, {
      status: src.includes("originals") ? 404 : 206,
      headers: { "content-type": "image/jpeg" },
    });
  };
  const response = await run(
    {
      site: "pinterest",
      title: "A pin",
      id: "42",
      items: [{ kind: "image", urls: [source] }],
    },
    { ...sender, url: "https://www.pinterest.com/pin/42/" },
  );
  assert.equal(response.saved, 1);
  assert.deepEqual(probes, [
    source.replace("236x", "originals"),
    source.replace("236x", "1200x"),
  ]);
  assert.equal(downloads[0].filename, "pinterest/A pin - 42.jpg");
});
test("one failed gallery slide does not prevent later downloads", async () => {
  const items = [
    { kind: "image", urls: ["https://i.redd.it/bad.png"] },
    ...post.items,
  ];
  globalThis.fetch = async (src) =>
    new Response(null, {
      status: src === url ? 200 : 403,
      headers: { "content-type": "image/png" },
    });
  const result = await run({ ...post, items });
  assert.equal(result.saved, 1);
  assert.equal(result.failed, 1);
  assert.equal(downloads[0].filename, "Art/Picture - abc-02.png");
});

test("only an explicit Firefox media-menu click can save an unlisted HTTPS file", async () => {
  const info = {
    menuItemId: menu.id,
    mediaType: "image",
    pageUrl: "https://community.example/post",
    srcUrl: "https://cdn.example/photo.jpg",
  };
  assert.deepEqual(menu.contexts, ["image", "video"]);
  for (const overrides of [
    { menuItemId: "other" },
    { mediaType: "audio" },
    { pageUrl: "file:///local" },
    { srcUrl: "javascript:alert(1)" },
    { srcUrl: "blob:https://example.com/abc" },
    { srcUrl: "https://username@host.example/img.jpg" },
  ])
    await click({ ...info, ...overrides });
  assert.equal(downloads.length, 0);
  assert.ok(
    (await run({ ...post, items: [{ kind: "image", urls: [info.srcUrl] }] }))
      .error,
  );
  await click(info);
  assert.deepEqual(downloads, [{ url: info.srcUrl, saveAs: true }]);
  assert.equal(probes.length, 0);
});
