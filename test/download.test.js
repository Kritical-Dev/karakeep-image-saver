import { test } from "node:test";
import assert from "node:assert/strict";
import { download } from "../src/download.js";

const url = "https://i.redd.it/picture.png";
const post = {
  site: "reddit",
  title: "Picture",
  id: "abc",
  items: [{ kind: "image", urls: [url] }],
};
let db, requests, downloads, response;
test.beforeEach(() => {
  globalThis.location = { href: "https://www.reddit.com/r/Warframe/" };
  db = { "folder.reddit": "Art" };
  requests = [];
  downloads = [];
  globalThis.GM_getValue = (key, fallback) => db[key] ?? fallback;
  globalThis.GM_setValue = (key, value) => {
    db[key] = value;
  };
  response = () => [200, "image/png"];
  globalThis.GM_xmlhttpRequest = (options) => {
    requests.push(options);
    assert.equal(options.anonymous, true);
    assert.equal(options.redirect, "error");
    const [status, type, body] = response(options);
    options.onload({
      status,
      responseHeaders: "Content-Type: " + type + "; charset=UTF-8",
      responseText: JSON.stringify(body),
    });
  };
  globalThis.GM_download = (options) => {
    downloads.push(options);
    options.onload();
  };
});
test("rejects cross-site and forged requests before making a connection", async () => {
  await assert.rejects(download({ ...post, site: "x" }));
  await assert.rejects(
    download({
      ...post,
      items: [{ kind: "image", urls: ["https://bad.example/x.jpg"] }],
    }),
  );
  assert.equal(requests.length, 0);
  assert.equal(downloads.length, 0);
});
test("only completed files enter history and force saves a second copy", async () => {
  assert.equal((await download(post)).saved, 1);
  assert.equal((await download(post)).skipped, 1);
  assert.equal((await download(post, true)).saved, 1);
  assert.equal(downloads.length, 2);
  assert.equal(downloads[0].name, "Art/Picture - abc.png");
  assert.equal(downloads[0].conflictAction, "uniquify");
  assert.equal(db.recent.length, 1);
  assert.match(db.recent[0], /^[0-9a-f]{32}$/);
});
test("concurrent clicks share a transfer and wait for completion", async () => {
  let started;
  const ready = new Promise((resolve) => {
    started = resolve;
  });
  globalThis.GM_download = (o) => {
    downloads.push(o);
    started();
  };
  const both = Promise.all([download(post), download(post)]);
  await ready;
  assert.equal(db.recent, undefined);
  downloads[0].onload();
  assert.deepEqual((await both).map((r) => r.saved).sort(), [0, 1]);
  assert.equal(downloads.length, 1);
});
test("cancel stops a gallery without recording or retrying it", async () => {
  const ok = GM_download;
  globalThis.GM_download = (o) => {
    downloads.push(o);
    o.onerror({
      error: "not_succeeded",
      details: { current: "USER_CANCELED" },
    });
  };
  const result = await download({
    ...post,
    items: [...post.items, { kind: "image", urls: [url + "2.png"] }],
  });
  assert.match(result.error, /cancelled/);
  assert.equal(downloads.length, 1);
  assert.equal(db.recent, undefined);
  globalThis.GM_download = ok;
  assert.equal((await download(post)).saved, 1);
});
test("blocked extensions surface actionable errors", async () => {
  globalThis.GM_download = (o) => o.onerror({ error: "not_whitelisted" });
  assert.match((await download(post)).error, /png.*Tampermonkey/);
  assert.equal(db.recent, undefined);
});
test("a non-image original falls back to the displayed preview", async () => {
  const preview = "https://preview.redd.it/picture.png?width=640";
  response = (o) => [200, o.url === preview ? "image/png" : "text/html"];
  await download({ ...post, items: [{ kind: "image", urls: [preview] }] });
  assert.equal(downloads[0].url, preview);
});
test("Pinterest tries the next size and supports hosts that reject HEAD", async () => {
  location.href = "https://www.pinterest.com/pin/42/";
  const src = "https://i.pinimg.com/236x/aa/bb/cc/test.jpg";
  response = (o) => [
    o.url.includes("originals") ? 404 : o.method === "HEAD" ? 405 : 206,
    "image/jpeg",
  ];
  await download({
    site: "pinterest",
    title: "A pin",
    id: "42",
    items: [{ kind: "image", urls: [src] }],
  });
  assert.deepEqual(
    requests.map((o) => o.method),
    ["HEAD", "HEAD", "GET"],
  );
  assert.equal(requests[2].headers.Range, "bytes=0-511");
  assert.equal(downloads[0].name, "pinterest/A pin - 42.jpg");
  assert.equal(downloads[0].url, src.replace("236x", "1200x"));
});
test("a failed slide preserves numbering and only missing slides retry", async () => {
  response = (o) => [o.url === url ? 200 : 404, "image/png"];
  const gallery = {
    ...post,
    items: [
      { kind: "image", urls: ["https://i.redd.it/bad.png"] },
      ...post.items,
    ],
  };
  const result = await download(gallery);
  assert.equal(result.saved, 1);
  assert.equal(result.failed, 1);
  assert.equal(downloads[0].name, "Art/Picture - abc-02.png");
  response = () => [200, "image/png"];
  assert.equal((await download(gallery)).skipped, 1);
  assert.equal(downloads[1].name, "Art/Picture - abc-01.png");
});

test("mixed X galleries retain photos while resolving the best matching video", async () => {
  location.href = "https://x.com/example/status/123456";
  const photo = "https://pbs.twimg.com/media/test.jpg";
  const video = "https://video.twimg.com/clip.mp4";
  response = ({ url }) =>
    url.startsWith("https://cdn.syndication.twimg.com/")
      ? [
          200,
          "application/json",
          {
            mediaDetails: [
              { type: "photo", media_url_https: photo },
              {
                type: "video",
                video_info: { variants: [{ url: video, bitrate: 12000 }] },
              },
            ],
          },
        ]
      : [200, url === video ? "video/mp4" : "image/jpeg"];
  const progress = [];
  const result = await download(
    {
      site: "x",
      id: "123456",
      title: "Mixed gallery",
      needsVideo: true,
      items: [{ kind: "image", urls: [photo] }],
    },
    false,
    (i, n) => progress.push([i, n]),
  );
  assert.equal(result.saved, 2);
  assert.deepEqual(progress, [
    [1, 2],
    [2, 2],
  ]);
  assert.deepEqual(
    downloads.map((o) => o.name),
    ["x/Mixed gallery - 123456-01.jpg", "x/Mixed gallery - 123456-02.mp4"],
  );
});

function gallery(size, prefix = "slide") {
  return {
    ...post,
    items: Array.from({ length: size }, (_, i) => ({
      kind: "image",
      urls: ["https://i.redd.it/" + prefix + i + ".png"],
    })),
  };
}
test("parallel galleries share a tab limit, retain order in filenames and record progress", async () => {
  let pending = 0,
    peak = 0;
  const progress = [];
  globalThis.GM_download = (o) => {
    downloads.push(o);
    peak = Math.max(peak, ++pending);
    setTimeout(
      () => {
        pending--;
        o.onload();
      },
      o.url.includes("1.png") ? 14 : 3,
    );
  };
  const results = await Promise.all([
    download(gallery(7), false, (i, n) => progress.push([i, n])),
    download(gallery(5, "other")),
  ]);
  assert.equal(peak, 3);
  assert.equal(pending, 0);
  assert.deepEqual(
    results.map((r) => r.saved),
    [7, 5],
  );
  assert.equal(new Set(db.recent).size, 12);
  assert.deepEqual(
    progress,
    Array.from({ length: 7 }, (_, i) => [i + 1, 7]),
  );
  for (const o of downloads) {
    const i = Number(o.url.match(/(\d+)\.png/)[1]);
    assert.equal(o.name, "Art/Picture - abc-0" + (i + 1) + ".png");
  }
});
test("a mid-gallery cancel stops queued files and awaits any running transfers", async () => {
  let done = 0;
  globalThis.GM_download = (o) => {
    downloads.push(o);
    if (o.url.endsWith("slide1.png"))
      o.onerror({ details: { current: "USER_CANCELED" } });
    else
      setTimeout(() => {
        done++;
        o.onload();
      }, 5);
  };
  const result = await download(gallery(9));
  assert.ok(downloads.length >= 2 && downloads.length <= 4);
  assert.equal(result.failed, 1);
  assert.match(result.error, /cancelled/);
  assert.equal(done, downloads.length - 1);
  assert.equal(db.recent.length, done);
});
test("video galleries stay serial", async () => {
  const group = gallery(5);
  group.items[2] = { kind: "video", urls: ["https://v.redd.it/clip/file.mp4"] };
  response = ({ url }) => [
    200,
    url.endsWith(".mp4") ? "video/mp4" : "image/png",
  ];
  let pending = 0,
    peak = 0;
  globalThis.GM_download = (o) => {
    peak = Math.max(++pending, peak);
    setTimeout(() => {
      pending--;
      o.onload();
    }, 3);
  };
  const result = await download(group);
  assert.equal(result.saved, 5);
  assert.equal(peak, 1);
});
