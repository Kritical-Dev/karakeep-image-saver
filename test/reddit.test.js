import assert from "node:assert/strict";
import { test } from "node:test";

import { cleanTitle, pickTitle } from "../src/core/naming.js";
import { buildImageCandidates } from "../src/core/targeting.js";
import {
  clearRedditPostCache,
  extractMediaFromRedditPostJson,
  extractPackagedMp4Urls,
  extractRedgifsId,
  extractRedgifsMp4Urls,
  fetchRedditPostMedia,
  fetchRedgifsMp4Urls,
  isAllowedRedditMetadataUrl,
  isRedgifsVideoUrl,
  isRedditHost,
  isRedditMediaUrl,
  isRedditVideoUrl,
  normalizeRedditMediaUrl,
  parseRedditPostUrl,
  redditImageCandidates,
  upgradePreviewToIReddIt,
} from "../src/plugins/reddit-media.js";
import {
  DEFAULT_REDDIT_LIST_NAME,
  cleanRedditTitle,
  isEligibleRedditImage,
  reddit,
} from "../src/plugins/reddit.js";

test("isRedditHost, isRedditMediaUrl, isRedditVideoUrl, and isAllowedRedditMetadataUrl enforce strict allowlists", () => {
  assert.equal(isRedditHost("www.reddit.com"), true);
  assert.equal(isRedditHost("old.reddit.com"), true);
  assert.equal(isRedditHost("sh.reddit.com"), true);
  assert.equal(isRedditHost("reddit.com"), true);
  assert.equal(isRedditHost("reddit.com.evil.com"), false);
  assert.equal(isRedditHost("notreddit.com"), false);

  assert.equal(isRedditMediaUrl("https://i.redd.it/abc123.jpg"), true);
  assert.equal(
    isRedditMediaUrl("https://preview.redd.it/abc123.jpg?width=1080&auto=webp"),
    true,
  );
  assert.equal(
    isRedditMediaUrl("https://v.redd.it/xyz789/DASH_1080.mp4?source=fallback"),
    true,
  );
  assert.equal(
    isRedditMediaUrl(
      "https://packaged-media.redd.it/xyz789/pb/m2-res_1080p.mp4?v=1",
    ),
    true,
  );

  // Reject icons, static assets, external previews, non-HTTPS, userinfo, spoofed hosts.
  assert.equal(
    isRedditMediaUrl("https://styles.redditmedia.com/t5_abc/icon.png"),
    false,
  );
  assert.equal(
    isRedditMediaUrl("https://external-preview.redd.it/thumb.jpg"),
    false,
  );
  assert.equal(isRedditMediaUrl("http://i.redd.it/abc123.jpg"), false);
  assert.equal(
    isRedditMediaUrl("https://user:pass@i.redd.it/abc123.jpg"),
    false,
  );
  assert.equal(
    isRedditMediaUrl("https://i.redd.it.evil.com/abc123.jpg"),
    false,
  );

  assert.equal(
    isRedditVideoUrl("https://v.redd.it/xyz789/DASH_1080.mp4"),
    true,
  );
  assert.equal(
    isRedditVideoUrl("https://v.redd.it/xyz789/HLSPlaylist.m3u8"),
    false,
  );
  assert.equal(
    isRedditVideoUrl("https://preview.redd.it/anim.gif?format=mp4&s=deadbeef"),
    true,
  );
  assert.equal(isRedditVideoUrl("https://i.redd.it/abc123.jpg"), false);

  assert.equal(
    isAllowedRedditMetadataUrl(
      "https://www.reddit.com/comments/1abc23/.json?raw_json=1",
    ),
    true,
  );
  assert.equal(
    isAllowedRedditMetadataUrl("https://evil.com/comments/1abc23/.json"),
    false,
  );
  assert.equal(
    isAllowedRedditMetadataUrl("https://www.reddit.com/api/me.json"),
    false,
  );
});

test("upgradePreviewToIReddIt, normalizeRedditMediaUrl, and redditImageCandidates upgrade previews and share dedupe keys", () => {
  const preview =
    "https://preview.redd.it/cool-sunset-v0-abc123def.jpg?width=640&auto=webp&s=123";
  const previewLarge =
    "https://preview.redd.it/cool-sunset-v0-abc123def.jpg?width=1080&auto=webp&s=456";
  const original = "https://i.redd.it/abc123def.jpg";

  assert.equal(upgradePreviewToIReddIt(preview), original);
  assert.equal(normalizeRedditMediaUrl(preview), "reddit:media/abc123def");
  assert.equal(normalizeRedditMediaUrl(original), "reddit:media/abc123def");
  assert.equal(
    normalizeRedditMediaUrl("https://v.redd.it/vid42/DASH_720.mp4"),
    "reddit:video/vid42",
  );

  const candidates = redditImageCandidates(
    preview,
    `${preview} 640w, https://evil.com/spoof.jpg 4096w, ${previewLarge} 1080w`,
  );
  assert.deepEqual(candidates, [original, previewLarge, preview]);

  assert.deepEqual(
    buildImageCandidates(
      {
        currentSrc: preview,
        getAttribute: (name) =>
          name === "srcset" ? `${previewLarge} 1080w` : null,
      },
      reddit,
    ),
    [original, previewLarge, preview],
  );
});

test("parseRedditPostUrl and cleanRedditTitle handle subreddits, user profiles, and boilerplate", () => {
  assert.deepEqual(
    parseRedditPostUrl(
      "https://www.reddit.com/r/EarthPorn/comments/1AbC23/nice_view/",
    ),
    {
      postId: "1abc23",
      subreddit: "EarthPorn",
      user: undefined,
      canonicalUrl: "https://www.reddit.com/r/EarthPorn/comments/1abc23/",
    },
  );
  assert.deepEqual(
    parseRedditPostUrl("https://old.reddit.com/u/alice/comments/xyz99/"),
    {
      postId: "xyz99",
      subreddit: undefined,
      user: "alice",
      canonicalUrl: "https://www.reddit.com/user/alice/comments/xyz99/",
    },
  );
  assert.equal(
    parseRedditPostUrl("https://evil.com/r/pics/comments/123/"),
    null,
  );

  assert.equal(
    cleanTitle("Alpine lake at dawn : r/EarthPorn - Reddit", cleanRedditTitle),
    "Alpine lake at dawn",
  );
  assert.equal(
    pickTitle(["Reddit", "Post image", "Real post title"], "Reddit", reddit),
    "Real post title",
  );
});

test("extractPackagedMp4Urls picks highest-resolution muxed MP4 and rejects disallowed URLs", () => {
  const low = "https://packaged-media.redd.it/abc/pb/m2-res_480p.mp4?v=1";
  const high = "https://packaged-media.redd.it/abc/pb/m2-res_1080p.mp4?v=1";
  const json = JSON.stringify({
    playbackMp4s: {
      duration: 10,
      permutations: [
        { source: { url: low, dimensions: { width: 480, height: 854 } } },
        {
          source: {
            url: "https://evil.com/4k.mp4",
            dimensions: { width: 3840, height: 2160 },
          },
        },
        { source: { url: high, dimensions: { width: 1080, height: 1920 } } },
      ],
    },
  });

  assert.deepEqual(extractPackagedMp4Urls(json), [high, low]);
  assert.deepEqual(extractPackagedMp4Urls("not-json"), []);
});

test("extractMediaFromRedditPostJson handles videos, crossposts, galleries, and single images", () => {
  const crosspostVideo = extractMediaFromRedditPostJson({
    crosspost_parent_list: [
      {
        secure_media: {
          reddit_video: {
            fallback_url:
              "https://v.redd.it/cp99/DASH_1080.mp4?source=fallback&amp;foo=1",
          },
        },
      },
    ],
  });
  assert.deepEqual(crosspostVideo, {
    type: "video",
    urls: ["https://v.redd.it/cp99/DASH_1080.mp4?source=fallback&foo=1"],
  });

  const gallery = extractMediaFromRedditPostJson({
    is_gallery: true,
    gallery_data: { items: [{ media_id: "img1" }, { media_id: "img2" }] },
    media_metadata: {
      img1: { s: { u: "https://preview.redd.it/img1.jpg?width=1080&amp;s=1" } },
      img2: { s: { gif: "https://i.redd.it/img2.gif" } },
    },
  });
  assert.equal(gallery?.type, "gallery");
  assert.equal(gallery?.items.length, 2);
  assert.equal(gallery?.items[0].candidates[0], "https://i.redd.it/img1.jpg");
  assert.equal(gallery?.items[1].candidates[0], "https://i.redd.it/img2.gif");
});

test("fetchRedditPostMedia accepts t3_ prefix, enforces same-origin reddit.com, and deduplicates concurrent requests", async () => {
  clearRedditPostCache();
  let calls = 0;
  const mp4 = "https://v.redd.it/r1/DASH_720.mp4?source=fallback";
  const fakeFetch = async (url, options) => {
    calls += 1;
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(
      url,
      "https://www.reddit.com/comments/1n2o8dd/.json?raw_json=1",
    );
    assert.equal(options.credentials, "same-origin");
    return {
      ok: true,
      headers: { get: () => "application/json; charset=utf-8" },
      json: async () => [
        {
          data: {
            children: [
              {
                data: {
                  secure_media: { reddit_video: { fallback_url: mp4 } },
                },
              },
            ],
          },
        },
      ],
    };
  };

  // Disallowed origin fails closed without calling fetch.
  assert.equal(
    await fetchRedditPostMedia("t3_1n2o8dd", {
      fetchImpl: fakeFetch,
      origin: "https://evil.com",
    }),
    null,
  );
  assert.equal(calls, 0);

  // Concurrent requests with `t3_` prefix share one network call and cache result.
  const [a, b] = await Promise.all([
    fetchRedditPostMedia("t3_1n2o8dd", {
      fetchImpl: fakeFetch,
      origin: "https://www.reddit.com",
    }),
    fetchRedditPostMedia("1n2o8dd", {
      fetchImpl: fakeFetch,
      origin: "https://www.reddit.com",
    }),
  ]);
  assert.deepEqual(a, { type: "video", urls: [mp4] });
  assert.deepEqual(b, { type: "video", urls: [mp4] });
  assert.equal(calls, 1);
  clearRedditPostCache();
});

test("isEligibleRedditImage excludes blurred backdrops, avatars, and icons", () => {
  assert.equal(
    isEligibleRedditImage({
      currentSrc: "https://preview.redd.it/blur.jpg",
      className: "post-background-image-filter",
      naturalWidth: 1080,
      naturalHeight: 1080,
    }),
    false,
  );
  assert.equal(
    isEligibleRedditImage({
      currentSrc: "https://i.redd.it/pic.jpg",
      alt: "User avatar",
      naturalWidth: 200,
      naturalHeight: 200,
    }),
    false,
  );
  assert.equal(
    isEligibleRedditImage({
      currentSrc: "https://i.redd.it/pic.jpg",
      alt: "Mountain photo",
      naturalWidth: 1080,
      naturalHeight: 1350,
    }),
    true,
  );
});

test("reddit.findInlineTargets handles Shreddit galleries, packaged videos, and Old Reddit posts", async () => {
  const actionRow = {
    getAttribute: (attr) => (attr === "data-testid" ? "action-row" : null),
    querySelector: () => null,
  };
  const slide1Img = {
    currentSrc: "https://preview.redd.it/gal-v0-aaa111.jpg?width=640",
    alt: "Slide 1",
    naturalWidth: 640,
    naturalHeight: 640,
    getAttribute: (attr) =>
      attr === "data-lazy-srcset"
        ? "https://preview.redd.it/gal-v0-aaa111.jpg?width=1080 1080w"
        : null,
  };
  const slide2Img = {
    currentSrc: "",
    src: "",
    alt: "Slide 2",
    naturalWidth: 0,
    naturalHeight: 0,
    getAttribute: (attr) =>
      attr === "data-lazy-src"
        ? "https://preview.redd.it/bbb222.png?w=640"
        : null,
  };
  const carousel = {
    querySelectorAll: (sel) =>
      sel === "ul li"
        ? [
            {
              querySelector: () => slide1Img,
              querySelectorAll: () => [slide1Img],
            },
            {
              querySelector: () => slide2Img,
              querySelectorAll: () => [slide2Img],
            },
          ]
        : [],
  };
  const galleryPost = {
    shadowRoot: {
      querySelector: (sel) => (sel.includes("action-row") ? actionRow : null),
    },
    getAttribute: (attr) => {
      if (attr === "id") return "t3_gal1";
      if (attr === "permalink") return "/r/pics/comments/gal1/my_gallery/";
      if (attr === "subreddit-prefixed-name") return "r/pics";
      if (attr === "post-title") return "My Gallery";
      return null;
    },
    querySelector: (sel) => (sel === "gallery-carousel" ? carousel : null),
    querySelectorAll: () => [],
  };

  const vidActionRow = {
    getAttribute: (attr) => (attr === "data-testid" ? "action-row" : null),
    querySelector: () => null,
  };
  const packagedMp4 =
    "https://packaged-media.redd.it/vid9/pb/m2-res_1080p.mp4?v=1";
  const player = {
    getAttribute: (attr) =>
      attr === "packaged-media-json"
        ? JSON.stringify({
            playbackMp4s: {
              permutations: [
                {
                  source: {
                    url: packagedMp4,
                    dimensions: { width: 1080, height: 1920 },
                  },
                },
              ],
            },
          })
        : null,
    querySelectorAll: () => [],
  };
  const videoPost = {
    shadowRoot: {
      querySelector: (sel) =>
        sel.includes("action-row") ? vidActionRow : null,
    },
    getAttribute: (attr) => {
      if (attr === "id") return "t3_vid9";
      if (attr === "permalink") return "/r/videos/comments/vid9/clip/";
      if (attr === "post-title") return "Cool Clip";
      return null;
    },
    querySelector: (sel) => (sel.includes("shreddit-player") ? player : null),
    querySelectorAll: () => [],
  };

  const oldButtons = { querySelector: () => null };
  const oldThing = {
    getAttribute: (attr) => {
      if (attr === "data-fullname") return "t3_old7";
      if (attr === "data-permalink") return "/r/art/comments/old7/sketch/";
      if (attr === "data-subreddit") return "art";
      if (attr === "data-url") return "https://i.redd.it/sketch7.png";
      if (attr === "data-domain") return "i.redd.it";
      return null;
    },
    querySelector: (sel) => {
      if (sel === "ul.flat-list.buttons") return oldButtons;
      if (sel === "a.title") return { textContent: "Pencil Sketch" };
      return null;
    },
    querySelectorAll: () => [],
  };

  const fakeDoc = {
    querySelectorAll: (sel) => {
      if (sel === "shreddit-post") return [galleryPost, videoPost];
      if (sel.includes("thing.link")) return [oldThing];
      return [];
    },
  };

  const targets = reddit.findInlineTargets(fakeDoc);
  assert.equal(targets.length, 3);

  const galleryItems = targets[0].getMediaItems();
  assert.equal(galleryItems.length, 2);
  assert.equal(galleryItems[0].candidates[0], "https://i.redd.it/aaa111.jpg");
  assert.equal(galleryItems[1].candidates[0], "https://i.redd.it/bbb222.png");

  const videoItems = targets[1].getMediaItems();
  assert.equal(videoItems.length, 1);
  assert.equal(videoItems[0].type, "video");
  assert.deepEqual(videoItems[0].candidates, [packagedMp4]);

  const oldItems = targets[2].getMediaItems();
  assert.equal(oldItems.length, 1);
  assert.equal(oldItems[0].type, "image");
  assert.deepEqual(oldItems[0].candidates, ["https://i.redd.it/sketch7.png"]);
  assert.equal(oldItems[0].title, "Pencil Sketch");
});

test("reddit.observeNativeSave syncs Shreddit and Old Reddit Save clicks to list 'Reddit' and ignores Unsave", () => {
  const originalDocument = globalThis.document;
  let clickHandler = null;

  const photo = {
    currentSrc: "https://i.redd.it/saved1.jpg",
    alt: "Saved post",
    naturalWidth: 1080,
    naturalHeight: 1080,
  };
  const shredditPost = {
    nodeType: 1,
    tagName: "SHREDDIT-POST",
    querySelector: (sel) => (sel.includes("lightboxed-content") ? photo : null),
    querySelectorAll: () => [photo],
  };
  const saveMenuItem = {
    nodeType: 1,
    tagName: "LI",
    textContent: "Save",
    getAttribute: (attr) => (attr === "role" ? "menuitem" : null),
    hasAttribute: () => false,
  };
  const unsaveMenuItem = {
    nodeType: 1,
    tagName: "LI",
    textContent: "Unsave",
    getAttribute: (attr) => (attr === "role" ? "menuitem" : null),
    hasAttribute: () => false,
  };

  globalThis.document = {
    addEventListener(type, fn) {
      if (type === "click") clickHandler = fn;
    },
    removeEventListener() {},
  };

  try {
    const events = [];
    const stop = reddit.observeNativeSave((payload) => events.push(payload));

    assert.equal(reddit.defaultListName, DEFAULT_REDDIT_LIST_NAME);

    clickHandler({
      button: 0,
      target: shredditPost,
      composedPath: () => [saveMenuItem, shredditPost],
    });
    assert.equal(events.length, 1);
    assert.equal(events[0].listName, "Reddit");
    assert.deepEqual(events[0].images, [photo]);

    // Duplicate click within dedupe window is ignored.
    clickHandler({
      button: 0,
      target: shredditPost,
      composedPath: () => [saveMenuItem, shredditPost],
    });
    assert.equal(events.length, 1);

    // Unsave click is ignored.
    clickHandler({
      button: 0,
      target: shredditPost,
      composedPath: () => [unsaveMenuItem, shredditPost],
    });
    assert.equal(events.length, 1);

    const attributes = {
      "data-fullname": "t3_old42",
      "data-subreddit": "pics",
      "data-author": "photographer",
      "data-url": "https://v.redd.it/clip",
    };
    const oldPhoto = {
      ...photo,
      currentSrc: "https://i.redd.it/old42.png",
      closest: (selector) => (selector === ".thing.link" ? thing : null),
    };
    const thing = {
      getAttribute: (name) => attributes[name],
      querySelectorAll: (selector) =>
        selector === ".expando img" ? [oldPhoto] : [],
    };
    const link = {
      nodeType: 1,
      textContent: "save",
      closest: (selector) =>
        selector === ".link-save-button a" ? link : thing,
    };
    clickHandler({ button: 0, target: link });
    assert.equal(events.length, 1, "skip the video's poster");
    attributes["data-url"] = oldPhoto.currentSrc;
    clickHandler({ button: 0, target: link });
    assert.equal(events.length, 2);
    assert.deepEqual(events[1].images, [oldPhoto]);
    assert.equal(reddit.getItemMeta(oldPhoto).collection, "pics");
    assert.equal(reddit.getItemMeta(oldPhoto).author, "photographer");

    stop();
  } finally {
    globalThis.document = originalDocument;
  }
});

test("RedGIFs ID parsing, strict allowlists, guest token caching, and 401 refresh work end-to-end", async () => {
  clearRedditPostCache();

  assert.equal(
    extractRedgifsId("https://www.redgifs.com/watch/FancyClip123"),
    "fancyclip123",
  );
  assert.equal(
    extractRedgifsId(
      '<iframe src="https://v3.redgifs.com/ifr/TestId99?mute=0"></iframe>',
    ),
    "testid99",
  );
  assert.equal(extractRedgifsId("https://evil.com/watch/bad"), null);

  assert.equal(
    isRedgifsVideoUrl("https://media.redgifs.com/FancyClip123.mp4?expires=1"),
    true,
  );
  assert.equal(
    isRedgifsVideoUrl("https://thumbs4.redgifs.com/FancyClip123-mobile.mp4"),
    true,
  );
  assert.equal(
    isRedgifsVideoUrl("https://api.redgifs.com/v2/gifs/abc.mp4"),
    false,
  );
  assert.equal(
    isRedgifsVideoUrl("https://media.redgifs.com/FancyClip123.m3u8"),
    false,
  );
  assert.equal(
    isAllowedRedditMetadataUrl("https://api.redgifs.com/v2/auth/temporary"),
    true,
  );
  assert.equal(
    isAllowedRedditMetadataUrl("https://api.redgifs.com/v2/gifs/fancyclip123"),
    true,
  );
  assert.equal(
    isAllowedRedditMetadataUrl("https://api.redgifs.com/v2/me"),
    false,
  );

  const hdUrl = "https://media.redgifs.com/FancyClip123.mp4?signature=hd";
  const sdUrl =
    "https://media.redgifs.com/FancyClip123-mobile.mp4?signature=sd";
  assert.deepEqual(
    extractRedgifsMp4Urls({
      gif: {
        urls: {
          hd: hdUrl,
          sd: sdUrl,
          poster: "https://media.redgifs.com/FancyClip123.jpg",
        },
      },
    }),
    [hdUrl, sdUrl],
  );

  // Simulate expired guest token triggering one automatic refresh on 401.
  let tokenCount = 0;
  let gifCalls = 0;
  const fakeFetchJson = async (url, options = {}) => {
    if (url === "https://api.redgifs.com/v2/auth/temporary") {
      tokenCount += 1;
      return { token: `tok_${tokenCount}` };
    }
    if (url === "https://api.redgifs.com/v2/gifs/fancyclip123") {
      gifCalls += 1;
      if (options.headers?.Authorization === "Bearer tok_1") {
        const err = new Error("Unauthorized");
        err.status = 401;
        throw err;
      }
      assert.equal(options.headers?.Authorization, "Bearer tok_2");
      return { gif: { urls: { hd: hdUrl, sd: sdUrl } } };
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  assert.deepEqual(await fetchRedgifsMp4Urls("FancyClip123", fakeFetchJson), [
    hdUrl,
    sdUrl,
  ]);
  assert.equal(tokenCount, 2);
  assert.equal(gifCalls, 2);

  // Subsequent lookup for same ID uses TTL cache without extra API calls.
  assert.deepEqual(await fetchRedgifsMp4Urls("fancyclip123", fakeFetchJson), [
    hdUrl,
    sdUrl,
  ]);
  assert.equal(gifCalls, 2);

  // Shreddit RedGIFs embed target resolves directly through the plugin.
  const actionRow = {
    getAttribute: (attr) => (attr === "data-testid" ? "action-row" : null),
    querySelector: () => null,
  };
  const embedEl = {
    getAttribute: (attr) =>
      attr === "html"
        ? '<iframe src="https://www.redgifs.com/ifr/FancyClip123"></iframe>'
        : null,
  };
  const rgPost = {
    shadowRoot: {
      querySelector: (sel) => (sel.includes("action-row") ? actionRow : null),
    },
    getAttribute: (attr) => {
      if (attr === "id") return "t3_rg1";
      if (attr === "permalink") return "/r/gifs/comments/rg1/test/";
      if (attr === "post-title") return "RedGIFs Clip";
      return null;
    },
    querySelector: (sel) => (sel.includes("shreddit-embed") ? embedEl : null),
    querySelectorAll: () => [],
  };

  const targets = reddit.findInlineTargets({
    querySelectorAll: (sel) => (sel === "shreddit-post" ? [rgPost] : []),
  });
  assert.equal(targets.length, 1);
  const items = targets[0].getMediaItems();
  assert.equal(items.length, 1);
  assert.equal(items[0].type, "video");
  assert.equal(items[0].key, "reddit:redgifs/fancyclip123");
  assert.deepEqual(await items[0].resolveCandidates(fakeFetchJson), [
    hdUrl,
    sdUrl,
  ]);

  // Concurrent 401 refreshes share a single /v2/auth/temporary call.
  clearRedditPostCache();
  let concurrentTokens = 0;
  const concurrentFetch = async (url, options = {}) => {
    if (url === "https://api.redgifs.com/v2/auth/temporary") {
      concurrentTokens += 1;
      await new Promise((resolve) => setTimeout(resolve, 10));
      return { token: `ctok_${concurrentTokens}` };
    }
    if (options.headers?.Authorization === "Bearer ctok_1") {
      const err = new Error("Unauthorized");
      err.status = 401;
      throw err;
    }
    return { gif: { urls: { hd: hdUrl } } };
  };
  const [r1, r2] = await Promise.all([
    fetchRedgifsMp4Urls("clipone", concurrentFetch),
    fetchRedgifsMp4Urls("cliptwo", concurrentFetch),
  ]);
  assert.deepEqual(r1, [hdUrl]);
  assert.deepEqual(r2, [hdUrl]);
  assert.equal(concurrentTokens, 2);

  clearRedditPostCache();
});

test("Reddit comments pages use the header menu even when the action row is inaccessible", () => {
  const menuGroup = {};
  const menu = { parentElement: menuGroup };
  const header = {
    id: "pdp-credit-bar",
    querySelector: (selector) =>
      selector === "shreddit-post-overflow-menu" ? menu : null,
  };
  const post = {
    getAttribute: (attr) =>
      attr === "content-href" ? "https://i.redd.it/jt9hyb0cgn7i1.png" : null,
    querySelector: (selector) =>
      selector.includes("credit-bar") ? header : null,
    get shadowRoot() {
      throw new Error("inaccessible action row");
    },
  };
  const targets = reddit.findInlineTargets({
    querySelectorAll: (selector) =>
      selector === "shreddit-post" ? [post] : [],
  });
  assert.equal(targets.length, 1);
  assert.equal(targets[0].container, menuGroup);
  assert.equal(targets[0].before, menu);
  assert.equal(targets[0].variant, "compact");
  assert.equal(targets[0].getMediaItems()[0].key, "reddit:media/jt9hyb0cgn7i1");
});

test("Reddit feed mounts by Share after hydration and recovers from shadow row replacement", async (t) => {
  const original = "https://i.redd.it/jt9hyb0cgn7i1.png";
  const preview =
    "https://preview.redd.it/i-went-to-test-new-cascade-its-a-troll-mode-v0-jt9hyb0cgn7i1.png?width=640&auto=webp";
  const attrs = {
    id: "t3_1yl7fd5",
    permalink:
      "/r/Warframe/comments/1yl7fd5/i_went_to_test_new_cascade_its_a_troll_mode/",
    "post-type": "image",
    "content-href": original,
    author: "TazFull",
  };
  const photo = {
    id: "post-image",
    currentSrc: preview,
    naturalWidth: 640,
    naturalHeight: 361,
    closest: (sel) => (sel === "shreddit-post" ? post : null),
  };
  const credit = { querySelector: () => null };
  const share = {};
  const row = {
    querySelector: (sel) =>
      sel.includes('slot[name="share-button"]') ? share : null,
  };
  let currentRow = null;
  const root = {
    querySelector: (sel) => (sel.includes("action-row") ? currentRow : null),
  };
  const post = {
    getAttribute: (name) => attrs[name],
    querySelector: (sel) => (sel.includes("credit-bar") ? credit : null),
    querySelectorAll: (sel) =>
      sel === "img"
        ? [{ ...photo, className: "post-background-image-filter" }, photo]
        : [],
  };
  const scan = () =>
    reddit.findInlineTargets({
      querySelectorAll: (sel) => (sel === "shreddit-post" ? [post] : []),
    });
  let notify;
  let watching;
  let define;
  const defined = new Promise((resolve) => {
    define = resolve;
  });
  const oldObserver = globalThis.MutationObserver;
  const oldRegistry = globalThis.customElements;
  t.after(() => {
    if (oldObserver === undefined) delete globalThis.MutationObserver;
    else globalThis.MutationObserver = oldObserver;
    if (oldRegistry === undefined) delete globalThis.customElements;
    else globalThis.customElements = oldRegistry;
  });
  globalThis.customElements = { whenDefined: () => defined };
  globalThis.MutationObserver = class {
    constructor(cb) {
      notify = cb;
    }
    observe(target) {
      watching = target;
    }
    disconnect() {
      watching = null;
    }
  };

  const [fallback] = scan();
  assert.equal(fallback.container, credit);
  let rescans = 0;
  const onChange = () => rescans++;
  const stop = fallback.observeMount(
    { isConnected: true, getRootNode: () => null },
    onChange,
  );
  post.shadowRoot = root;
  define();
  await defined;
  assert.equal(watching, root);
  assert.equal(rescans, 0);
  currentRow = row;
  notify();
  assert.equal(rescans, 1);
  stop();
  assert.equal(watching, null);

  const [target] = scan();
  assert.equal(target.container, row);
  assert.equal(target.before, share);
  const [item] = target.getMediaItems();
  assert.equal(item.key, "reddit:media/jt9hyb0cgn7i1");
  assert.deepEqual(item.candidates, [original, preview]);
  assert.equal(
    item.sourceUrl,
    "https://www.reddit.com/r/Warframe/comments/1yl7fd5/",
  );
  assert.equal(item.meta.collection, "Warframe");
  assert.equal(item.meta.author, "TazFull");
  assert.deepEqual(reddit.getItemMeta(photo), item.meta);

  const host = { isConnected: true, getRootNode: () => root };
  const disconnect = target.observeMount(host, onChange);
  notify(); // Vote count updates leave the button alone.
  assert.equal(rescans, 1);
  currentRow = { ...row };
  host.isConnected = false;
  notify();
  assert.equal(rescans, 2);
  assert.equal(scan()[0].container, currentRow);
  disconnect();
  assert.equal(watching, null);
});

test("lazy image placeholders use allowed responsive URLs once they appear", () => {
  const fields = {};
  const img = {
    currentSrc: "data:image/gif;base64,AAAA",
    getAttribute: (name) => fields[name],
    naturalWidth: 0,
    naturalHeight: 0,
  };
  const post = { querySelectorAll: (sel) => (sel === "img" ? [img] : []) };
  const scan = () =>
    reddit.findInlineTargets({
      querySelectorAll: (sel) => (sel === "shreddit-post" ? [post] : []),
    });
  assert.equal(scan().length, 0);
  fields["data-lazy-srcset"] =
    "https://evil.test/1.jpg 1920w, https://preview.redd.it/lazy.png?width=640 640w";
  const [item] = scan()[0].getMediaItems();
  assert.deepEqual(item.candidates, [
    "https://i.redd.it/lazy.png",
    "https://preview.redd.it/lazy.png?width=640",
  ]);
});

test("Reddit video links never download posters, manifests or video landing pages as photos", async () => {
  const poster = { currentSrc: "https://preview.redd.it/poster.jpg" };
  const attrs = { id: "t3_clip", "content-href": "https://v.redd.it/clip" };
  let player = null;
  const post = {
    getAttribute: (name) => attrs[name],
    querySelector: (sel) => (sel.includes("shreddit-player") ? player : null),
    querySelectorAll: (sel) => (sel === "img" ? [poster] : []),
  };
  const doc = {
    querySelectorAll: (sel) => (sel === "shreddit-post" ? [post] : []),
  };
  const [target] = reddit.findInlineTargets(doc);
  const [video] = target.getMediaItems();
  assert.equal(video.type, "video");
  assert.equal(video.key, "reddit:video/clip");
  assert.deepEqual(video.candidates, []);
  assert.deepEqual(target.getImages(), []);
  assert.deepEqual(reddit.findInlineTargets(doc, { allowVideos: false }), []);
  for (const url of [
    attrs["content-href"],
    "https://v.redd.it/clip/index.m3u8",
    "https://v.redd.it/clip/DASHPlaylist.mpd",
  ]) {
    assert.equal(reddit.isAllowedImageUrl(url), false);
    assert.deepEqual(redditImageCandidates(url), []);
    assert.equal(extractMediaFromRedditPostJson({ url }), null);
  }
  const mp4 = "https://v.redd.it/clip/DASH_720.mp4";
  player = { getAttribute: (key) => (key === "src" ? mp4 : null) };
  assert.deepEqual(await video.resolveCandidates(), [mp4]);
  assert.deepEqual(target.getMediaItems()[0].candidates, [mp4]);
  player = null;
  attrs["content-href"] = mp4;
  assert.deepEqual(target.getMediaItems()[0].candidates, [mp4]);
  attrs["content-href"] = "";
  attrs["post-type"] = "video";
  assert.equal(target.getMediaItems()[0].type, "video");
});
