import { test } from "node:test";
import assert from "node:assert/strict";
import { kindOf, siteOf } from "../src/sites.js";
import {
  bestVideo,
  cleanName,
  dedupe,
  imageItem,
  instagramId,
  instagramGallery,
  instagramMedia,
  item,
  pathFor,
  redditListing,
  variants,
  xMedia,
} from "../src/media.js";
import { actionLocation, redgifsId } from "../src/reddit.js";

test("only known HTTPS pages and site-specific media are eligible", () => {
  for (const page of [
    "https://reddit.com.example.org",
    "https://instagram.com@evil.test",
    "http://www.reddit.com",
    "https://x.com:3000",
    "about:blank",
  ])
    assert.equal(siteOf(page), undefined);
  assert.equal(siteOf("https://old.reddit.com/"), "reddit");
  assert.equal(siteOf("https://www.pinterest.co.uk/"), "pinterest");
  for (const url of [
    "https://preview.redd.it.evil.org/f.jpg",
    "https://i.redd.it:81/file.png",
    "https://a:b@i.redd.it/file.png",
    "https://i.redd.it/file.html",
    "https://external-preview.redd.it/link.jpg",
    "https://v.redd.it/abc/poster.jpg",
    "https://v.redd.it/abc/index.m3u8",
    "https://v.redd.it/abc/DASHPlaylist.mpd",
    "https://pbs.twimg.com/media/photo.jpg",
    "blob:https://reddit.com",
  ])
    assert.equal(kindOf("reddit", url), undefined);
  assert.equal(
    kindOf("x", "https://pbs.twimg.com/profile_images/avatar.jpg"),
    undefined,
  );
  assert.equal(
    kindOf("instagram", "https://scontent-abc.xx.fbcdn.net/test.jpg"),
    "image",
  );
  assert.equal(
    kindOf("instagram", "https://www.fbcdn.net/photo.jpg"),
    undefined,
  );
  assert.equal(kindOf("invalid", "https://i.redd.it/example.jpg"), undefined);
});

test("Reddit preview and original collapse into one gallery file", () => {
  const full = "https://i.redd.it/jt9hyb0cgn7i1.png";
  const preview =
    "https://preview.redd.it/i-went-to-test-new-cascade-v0-jt9hyb0cgn7i1.png?width=640&amp;format=png";
  const media = dedupe([
    item("reddit", "image", [full]),
    item("reddit", "image", [preview]),
  ]);
  assert.equal(media.length, 1);
  assert.deepEqual(media[0].urls, [full, preview.replace("&amp;", "&")]);
});
test("gallery follows post order, drops invalid sources and retains GIF animations", () => {
  const data = {
    gallery_data: {
      items: [{ media_id: "b" }, { media_id: "a" }, { media_id: "bad" }],
    },
    media_metadata: {
      a: { s: { u: "https://i.redd.it/a.png" } },
      b: { s: { mp4: "https://preview.redd.it/b.gif?format=mp4" } },
      bad: { s: { u: "https://evil.test/x.jpg" } },
    },
  };
  const result = redditListing([
    { data: { children: [{ data: { crosspost_parent_list: [data] } }] } },
  ]);
  assert.deepEqual(
    result.map((i) => i.kind),
    ["video", "image"],
  );
  assert.deepEqual(redditListing([]), []);
});
test("Reddit action slot works without an accessible shadow tree, including Compact", () => {
  let view = "cardView";
  const post = {
    getAttribute: () => view,
    get shadowRoot() {
      throw Error("unavailable");
    },
    querySelector: () => null,
  };
  assert.equal(actionLocation(post, false).slot, "action-row-whitespace");
  view = "compactView";
  assert.equal(actionLocation(post, false).slot, "action-bar-ad-cta");
  const row = {};
  const tree = {
    querySelector: (s) => (s.includes("data-testid") ? row : null),
  };
  assert.equal(
    actionLocation(
      { ...tree, shadowRoot: tree, getAttribute: () => view },
      false,
    ).container,
    row,
  );
  assert.equal(
    actionLocation({ querySelector: () => row }, true).container,
    row,
  );
});
test("RedGIFs accepts only supported domains and clip paths", () => {
  assert.equal(
    redgifsId("https://www.redgifs.com/watch/FancyClip"),
    "fancyclip",
  );
  assert.equal(redgifsId("https://redgifs.com.evil.org/ifr/fake"), undefined);
  assert.equal(redgifsId("https://redgifs.com/settings"), undefined);
});
test("packaged video is ranked by pixels and playlist URLs are discarded", () => {
  const base = "https://packaged-media.redd.it/a/pb/";
  const media = bestVideo(
    "reddit",
    [360, 1080, 720]
      .map((h) => ({
        source: {
          url: base + h + ".mp4",
          dimensions: { width: 700, height: h },
        },
      }))
      .concat({ url: base + "list.m3u8", bitrate: 9999999 }),
  );
  assert.equal(media.urls[0], base + "1080.mp4");
  assert.equal(media.urls.length, 3);
});
test("Pinterest and X prefer originals with fallbacks", () => {
  const pin = "https://i.pinimg.com/736x/ef/ab/image.jpg";
  assert.equal(variants("pinterest", pin)[0], pin.replace("736x", "originals"));
  const tweet = "https://pbs.twimg.com/media/key?format=jpg&name=small";
  assert.equal(variants("x", tweet)[0], tweet.replace("small", "orig"));
  const video = "https://video.twimg.com/a.mp4";
  assert.equal(
    xMedia({
      mediaDetails: [
        {
          type: "video",
          video_info: {
            variants: [
              { url: video, bitrate: 10 },
              { url: "https://video.twimg.com/b.mp4", bitrate: 2 },
            ],
          },
        },
      ],
    })[0].urls[0],
    video,
  );
});
test("Instagram picks the widest responsive image and carousel video", () => {
  const base = "https://scontent.cdninstagram.com/";
  const photo = imageItem("instagram", {
    src: base + "small.jpg",
    getAttribute: (k) =>
      k === "srcset" ? base + "s.jpg 400w, " + base + "big.jpg 1440w" : null,
  });
  assert.equal(photo.urls[0], base + "big.jpg");
  const media = instagramMedia({
    items: [
      {
        carousel_media: [
          {
            video_versions: [
              { width: 800, height: 600, url: base + "clip.mp4" },
            ],
          },
          { image_versions2: { candidates: [{ url: base + "photo.jpg" }] } },
        ],
      },
    ],
  });
  assert.deepEqual(
    media.map((m) => m.kind),
    ["video", "image"],
  );
  assert.equal(instagramId("AAAAB"), "1");
  assert.equal(instagramId("../id"), undefined);
});
test("Instagram recovers all slides for the selected post only", () => {
  const base = "https://scontent.cdninstagram.com/";
  const slides = Array.from({ length: 7 }, (_, i) => ({
    image_versions2: { candidates: [{ url: base + i + ".jpg" }] },
  }));
  const script = (...posts) => ({
    textContent: JSON.stringify({ payload: [{ posts }] }),
  });
  const current = { code: "Post42", carousel_media: slides };
  const other = { code: "Post420", carousel_media: slides.slice(2) };
  const found = instagramGallery("Post42", [
    { textContent: '{"carousel_media":"Post42"' },
    script(current, other),
  ]);
  assert.deepEqual(
    found.map((item) => item.urls[0]),
    slides.map((_, i) => base + i + ".jpg"),
  );
  assert.deepEqual(instagramGallery("Post42", [script(other)]), []);
  assert.deepEqual(
    instagramGallery("Post42", [
      script({ ...current, carousel_media: [...slides, {}] }),
    ]),
    [],
  );
});
test("filenames stay inside a single chosen folder and use the returned content type", () => {
  const path = pathFor(
    "../Media/",
    { site: "reddit", title: " ../Bad/name: foo. ", id: "a1" },
    1,
    3,
    "https://i.redd.it/abc.png",
    "image/webp",
  );
  assert.equal(path, "Media/Bad name foo - a1-02.webp");
  assert.equal(cleanName("CON"), "_CON");
  assert.equal(cleanName(".."), "");
});
