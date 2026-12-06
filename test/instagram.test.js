import assert from "node:assert/strict";
import { test } from "node:test";

import { cleanTitle, pickTitle } from "../src/core/naming.js";
import { buildImageCandidates } from "../src/core/targeting.js";
import {
  clearInstagramInfoCache,
  extractAppIdFromScripts,
  extractInstagramMediaFromObject,
  extractInstagramMediaFromReactTree,
  extractInstagramMediaFromScripts,
  fetchInstagramMediaInfo,
  instagramImageCandidates,
  isAllowedInstagramMetadataUrl,
  isInstagramHost,
  isInstagramMediaUrl,
  isInstagramVideoUrl,
  normalizeInstagramMediaUrl,
  parseInstagramPostUrl,
  selectBestInstagramImageUrls,
  selectBestInstagramVideoUrls,
  shortcodeToMediaId,
} from "../src/plugins/instagram-media.js";
import {
  DEFAULT_INSTAGRAM_LIST_NAME,
  cleanInstagramTitle,
  getActiveDotIndex,
  instagram,
  isEligibleInstagramImage,
} from "../src/plugins/instagram.js";

const igImg = (
  name = "456789_123_n.jpg",
  host = "scontent-dfw5-1.cdninstagram.com",
  qs = "stp=dst-jpg_e35&oh=abc&oe=6789",
) => `https://${host}/v/t51.2885-15/${name}?${qs}`;

const igVid = (
  name = "AQP999.mp4",
  host = "scontent-dfw5-1.cdninstagram.com",
) => `https://${host}/o1/v/t16/f2/m86/${name}?efg=abc`;

test("isInstagramHost and isInstagramMediaUrl enforce strict HTTPS Instagram CDN allowlist", () => {
  assert.equal(isInstagramHost("www.instagram.com"), true);
  assert.equal(isInstagramHost("instagram.com"), true);
  assert.equal(isInstagramHost("m.instagram.com"), true);
  assert.equal(isInstagramHost("instagram.com.evil.com"), false);
  assert.equal(isInstagramHost("notinstagram.com"), false);

  assert.equal(isInstagramMediaUrl(igImg()), true);
  assert.equal(
    isInstagramMediaUrl(
      "https://instagram.faus1-1.fna.fbcdn.net/v/t51.2885-15/111_n.jpg",
    ),
    true,
  );
  assert.equal(
    isInstagramMediaUrl(
      "https://scontent-dfw5-2.xx.fbcdn.net/v/t51.2885-15/222_n.jpg",
    ),
    true,
  );
  assert.equal(
    isInstagramMediaUrl(
      "https://video-dfw5-2.xx.fbcdn.net/o1/v/t16/f2/m86/clip.mp4",
    ),
    true,
  );

  // Reject static assets, non-HTTPS, userinfo, and spoofed hosts.
  assert.equal(
    isInstagramMediaUrl("https://static.cdninstagram.com/rsrc.php/v3/icon.png"),
    false,
  );
  assert.equal(
    isInstagramMediaUrl("https://static.xx.fbcdn.net/rsrc.php/v3/icon.png"),
    false,
  );
  assert.equal(
    isInstagramMediaUrl("http://scontent.cdninstagram.com/v/1.jpg"),
    false,
  );
  assert.equal(
    isInstagramMediaUrl("https://user:pass@scontent.cdninstagram.com/v/1.jpg"),
    false,
  );
  assert.equal(
    isInstagramMediaUrl("https://scontent.cdninstagram.com.evil.com/v/1.jpg"),
    false,
  );
  assert.equal(
    isInstagramMediaUrl("https://127.0.0.1?.cdninstagram.com/v/1.jpg"),
    false,
  );
  assert.equal(isInstagramVideoUrl(igVid()), true);
  assert.equal(isInstagramVideoUrl(igImg()), false);
});

test("normalizeInstagramMediaUrl collapses rotating hosts and expiring query params", () => {
  const a = igImg(
    "456789_123_n.jpg",
    "scontent-dfw5-1.cdninstagram.com",
    "oh=111&oe=AAA",
  );
  const b = igImg(
    "456789_123_n.jpg",
    "instagram.faus1-1.fna.fbcdn.net",
    "stp=s640x640&oh=222&oe=BBB",
  );
  assert.equal(normalizeInstagramMediaUrl(a), "ig:media/456789_123_n");
  assert.equal(normalizeInstagramMediaUrl(b), "ig:media/456789_123_n");
});

test("instagramImageCandidates picks widest srcset copy first and filters disallowed URLs", () => {
  const small = igImg("photo_640.jpg");
  const large = igImg("photo_1080.jpg");
  const srcset = `${small} 640w, https://evil.com/spoof.jpg 4096w, ${large} 1080w`;
  assert.deepEqual(instagramImageCandidates(small, srcset), [large, small]);

  const candidates = buildImageCandidates(
    {
      currentSrc: small,
      getAttribute: (name) => (name === "srcset" ? srcset : null),
    },
    instagram,
  );
  assert.deepEqual(candidates, [large, small]);
});

test("parseInstagramPostUrl and shortcodeToMediaId parse posts, reels, stories, and highlights", () => {
  assert.equal(shortcodeToMediaId("B"), "1");
  assert.equal(shortcodeToMediaId("Cg=="), null);
  assert.equal(shortcodeToMediaId("A".repeat(39)), null);

  const post = parseInstagramPostUrl(
    "https://www.instagram.com/alice/p/B/?img_index=2",
  );
  assert.deepEqual(post, {
    kind: "p",
    handle: "alice",
    shortcode: "B",
    mediaId: "1",
    canonicalUrl: "https://www.instagram.com/p/B/",
  });

  const reel = parseInstagramPostUrl("https://www.instagram.com/reels/C/");
  assert.deepEqual(reel, {
    kind: "reel",
    handle: undefined,
    shortcode: "C",
    mediaId: "2",
    canonicalUrl: "https://www.instagram.com/reel/C/",
  });

  const story = parseInstagramPostUrl(
    "https://www.instagram.com/stories/alice/345678901234/",
  );
  assert.deepEqual(story, {
    kind: "story",
    handle: "alice",
    shortcode: undefined,
    mediaId: "345678901234",
    canonicalUrl: "https://www.instagram.com/stories/alice/345678901234/",
  });

  const storyNoId = parseInstagramPostUrl(
    "https://www.instagram.com/stories/alice/",
  );
  assert.deepEqual(storyNoId, {
    kind: "story",
    handle: "alice",
    shortcode: undefined,
    mediaId: undefined,
    canonicalUrl: "https://www.instagram.com/stories/alice/",
  });

  assert.equal(
    isAllowedInstagramMetadataUrl(
      "https://www.instagram.com/api/v1/media/123456/info/",
    ),
    true,
  );
  assert.equal(
    isAllowedInstagramMetadataUrl(
      "https://www.instagram.com/api/v1/users/123/info/",
    ),
    false,
  );
  assert.equal(
    isAllowedInstagramMetadataUrl("https://evil.com/api/v1/media/123456/info/"),
    false,
  );

  const highlight = parseInstagramPostUrl(
    "https://www.instagram.com/stories/highlights/18023929792378379/",
  );
  assert.deepEqual(highlight, {
    kind: "highlight",
    handle: undefined,
    shortcode: undefined,
    mediaId: "18023929792378379",
    canonicalUrl:
      "https://www.instagram.com/stories/highlights/18023929792378379/",
  });

  assert.equal(parseInstagramPostUrl("https://evil.com/p/B/"), null);
});

test("selectBestInstagramVideoUrls and selectBestInstagramImageUrls sort highest resolution first and stay Firefox-safe", () => {
  const makeCrossCompartmentArray = (items) =>
    new Proxy(items, {
      get(target, prop, receiver) {
        if (
          prop === "map" ||
          prop === "filter" ||
          prop === "forEach" ||
          prop === "sort" ||
          prop === "slice" ||
          prop === Symbol.iterator
        ) {
          throw new Error("Permission denied to access object");
        }
        return Reflect.get(target, prop, receiver);
      },
    });

  const lowVid = igVid("low.mp4");
  const highVid = igVid("high.mp4");
  assert.deepEqual(
    selectBestInstagramVideoUrls(
      makeCrossCompartmentArray([
        { width: 480, height: 854, url: lowVid },
        { width: 4000, height: 4000, url: "https://evil.com/bad.mp4" },
        { width: 1080, height: 1920, url: highVid },
      ]),
    ),
    [highVid, lowVid],
  );

  const smallImg = igImg("s.jpg");
  const bigImg = igImg("b.jpg");
  assert.deepEqual(
    selectBestInstagramImageUrls(
      makeCrossCompartmentArray([
        { width: 640, height: 640, url: smallImg },
        { width: 1440, height: 1800, url: bigImg },
      ]),
    ),
    [bigImg, smallImg],
  );
});

test("extractInstagramMediaFromReactTree walks Firefox wrappedJSObject fibers, hooks, and carousels safely", () => {
  const makeCrossCompartmentArray = (items) =>
    new Proxy(items, {
      get(target, prop, receiver) {
        if (
          prop === "map" ||
          prop === "filter" ||
          prop === "forEach" ||
          prop === "sort" ||
          prop === Symbol.iterator
        ) {
          throw new Error("Permission denied to access object");
        }
        return Reflect.get(target, prop, receiver);
      },
    });

  const slide0Img = igImg("slide0.jpg");
  const slide1Vid = igVid("slide1.mp4");

  const parentFiber = {
    memoizedProps: {
      media: {
        code: "ABC123",
        carousel_media: makeCrossCompartmentArray([
          {
            image_versions2: {
              candidates: makeCrossCompartmentArray([
                { width: 1080, height: 1080, url: slide0Img },
              ]),
            },
          },
          {
            video_versions: makeCrossCompartmentArray([
              { width: 1080, height: 1920, url: slide1Vid },
            ]),
          },
        ]),
      },
    },
    return: null,
  };

  // React 18 exposes both __reactProps$ and __reactFiber$ on wrappedJSObject.
  const xrayNode = {
    wrappedJSObject: {
      __reactProps$abc: { className: "video-wrap" },
      __reactFiber$abc: {
        memoizedProps: {},
        return: parentFiber,
      },
    },
  };

  assert.deepEqual(
    extractInstagramMediaFromReactTree(xrayNode, {
      shortcode: "ABC123",
      mediaIndex: 1,
      preferType: "video",
    }),
    [slide1Vid],
  );
  assert.deepEqual(
    extractInstagramMediaFromObject(parentFiber.memoizedProps, {
      shortcode: "ABC123",
      mediaIndex: 0,
      preferType: "image",
    }),
    [slide0Img],
  );
});

test("extractInstagramMediaFromScripts parses Relay JSON scripts and extractAppIdFromScripts finds app ID", () => {
  const reelUrl = igVid("reel77.mp4");
  const scripts = [
    {
      type: "text/javascript",
      textContent: 'window.__cfg = {"X-IG-App-ID":"1234567890"};',
    },
    {
      type: "application/json",
      textContent: JSON.stringify({
        require: [
          {
            xdt_api__v1__clips__home__connection_v2: {
              edges: [
                {
                  node: {
                    media: {
                      code: "REEL77",
                      video_versions: [
                        { width: 720, height: 1280, url: reelUrl },
                      ],
                    },
                  },
                },
              ],
            },
          },
        ],
      }),
    },
  ];

  assert.equal(extractAppIdFromScripts(scripts), "1234567890");
  assert.deepEqual(
    extractInstagramMediaFromScripts(scripts, {
      shortcode: "REEL77",
      preferType: "video",
    }),
    [reelUrl],
  );
});

test("fetchInstagramMediaInfo enforces same-origin instagram.com, sends app ID, and caches results", async () => {
  clearInstagramInfoCache();
  const calls = [];
  const mp4 = igVid("api_clip.mp4");
  const fakeFetch = async (url, options) => {
    calls.push({ url, options });
    return {
      ok: true,
      json: async () => ({
        items: [
          {
            pk: "987654321",
            video_versions: [{ width: 1080, height: 1920, url: mp4 }],
          },
        ],
      }),
    };
  };

  // Non-instagram origin is rejected without calling fetch.
  assert.deepEqual(
    await fetchInstagramMediaInfo("987654321", {
      fetchImpl: fakeFetch,
      origin: "https://evil.com",
    }),
    [],
  );
  assert.equal(calls.length, 0);

  // Valid same-origin call fetches once and serves subsequent calls from cache.
  assert.deepEqual(
    await fetchInstagramMediaInfo("987654321", {
      fetchImpl: fakeFetch,
      origin: "https://www.instagram.com",
      scripts: [{ textContent: '{"X-IG-App-ID":"936619743392459"}' }],
      preferType: "video",
    }),
    [mp4],
  );
  assert.equal(calls.length, 1);
  assert.equal(
    calls[0].url,
    "https://www.instagram.com/api/v1/media/987654321/info/",
  );
  assert.equal(calls[0].options.credentials, "same-origin");
  assert.equal(calls[0].options.headers["X-IG-App-ID"], "936619743392459");

  assert.deepEqual(
    await fetchInstagramMediaInfo("987654321", {
      fetchImpl: fakeFetch,
      origin: "https://www.instagram.com",
      preferType: "video",
    }),
    [mp4],
  );
  assert.equal(calls.length, 1);
  clearInstagramInfoCache();
});

test("cleanInstagramTitle, isEligibleInstagramImage, and getActiveDotIndex handle UI details cleanly", () => {
  assert.equal(
    cleanTitle(
      'Alice on Instagram: "Mountain sunrise" • Instagram',
      cleanInstagramTitle,
    ),
    "Mountain sunrise",
  );
  assert.equal(
    pickTitle(["Instagram", "Photo", "Real caption"], "Instagram", instagram),
    "Real caption",
  );

  // Avatar images (in header, profile picture alt, or tiny dimensions) are excluded.
  assert.equal(
    isEligibleInstagramImage({
      currentSrc: igImg("avatar.jpg"),
      alt: "alice's profile picture",
      naturalWidth: 150,
      naturalHeight: 150,
      closest: () => null,
    }),
    false,
  );
  assert.equal(
    isEligibleInstagramImage({
      currentSrc: igImg("tiny.jpg"),
      alt: "Thumb",
      naturalWidth: 64,
      naturalHeight: 64,
      closest: () => null,
    }),
    false,
  );
  assert.equal(
    isEligibleInstagramImage({
      currentSrc: igImg("post.jpg"),
      alt: "Sunset",
      naturalWidth: 1080,
      naturalHeight: 1350,
      closest: () => null,
    }),
    true,
  );

  assert.equal(
    getActiveDotIndex([
      { getAttribute: () => null, classList: { length: 1 } },
      { getAttribute: () => "step", classList: { length: 1 } },
      { getAttribute: () => null, classList: { length: 1 } },
    ]),
    1,
  );
  assert.equal(
    getActiveDotIndex([
      { getAttribute: () => null, classList: { length: 2 } },
      { getAttribute: () => null, classList: { length: 2 } },
      { getAttribute: () => null, classList: { length: 3 } },
    ]),
    2,
  );
});

test("instagram.findInlineTargets finds post action bars, excludes avatars, and resolves video fibers", async () => {
  const avatarImg = {
    currentSrc: igImg("avatar.jpg"),
    alt: "alice's profile picture",
    naturalWidth: 150,
    naturalHeight: 150,
    closest: (sel) => (sel === "header" ? {} : null),
  };
  const photoImg = {
    currentSrc: igImg("post_main.jpg"),
    alt: "Photo by Alice",
    naturalWidth: 1080,
    naturalHeight: 1350,
    getAttribute: (attr) =>
      attr === "srcset"
        ? `${igImg("post_640.jpg")} 640w, ${igImg("post_1080.jpg")} 1080w`
        : null,
    closest: () => null,
  };
  const actionSection = {
    querySelector: () => null,
    querySelectorAll: (sel) => (sel.includes("button") ? [{}, {}, {}] : []),
  };
  const likeIcon = {
    closest: (sel) => (sel === "section" ? actionSection : null),
    parentElement: actionSection,
  };
  const timeEl = {
    closest: (sel) =>
      sel === "a[href]" ? { getAttribute: () => "/alice/p/B/" } : null,
  };
  const article = {
    contains: (node) => node === actionSection,
    querySelector: (sel) => {
      if (sel.includes("Like")) return likeIcon;
      return null;
    },
    querySelectorAll: (sel) => {
      if (sel === "img") return [avatarImg, photoImg];
      if (sel === "time") return [timeEl];
      return [];
    },
  };

  const fakeDoc = {
    querySelectorAll: (sel) => (sel === "article" ? [article] : []),
  };

  const targets = instagram.findInlineTargets(fakeDoc);
  assert.equal(targets.length, 1);
  assert.equal(targets[0].container, actionSection);
  assert.deepEqual(targets[0].getImages(), [photoImg]);

  const items = targets[0].getMediaItems();
  assert.equal(items.length, 1);
  assert.equal(items[0].type, "image");
  assert.equal(items[0].key, "ig:media/post_main");
  assert.equal(items[0].candidates[0], igImg("post_1080.jpg"));
  assert.equal(items[0].sourceUrl, "https://www.instagram.com/p/B/");
});

test("instagram.observeNativeSave syncs Save clicks to list 'Instagram' and ignores Remove clicks", () => {
  const originalDocument = globalThis.document;
  let clickHandler = null;

  const photo = {
    currentSrc: igImg("saved_photo.jpg"),
    alt: "Cool art",
    naturalWidth: 1080,
    naturalHeight: 1080,
    closest: () => null,
  };
  const article = {
    querySelector: () => null,
    querySelectorAll: (sel) => (sel === "img" ? [photo] : []),
  };
  const saveBtn = {
    nodeType: 1,
    getAttribute: () => null,
    querySelector: (sel) =>
      sel === "svg"
        ? {
            getAttribute: (attr) => (attr === "aria-label" ? "Save" : null),
            querySelector: () => null,
          }
        : null,
    closest: (sel) => {
      if (sel === 'button, [role="button"]') return saveBtn;
      if (sel === "article") return article;
      return null;
    },
  };
  const removeBtn = {
    nodeType: 1,
    getAttribute: () => null,
    querySelector: (sel) =>
      sel === "svg"
        ? {
            getAttribute: (attr) => (attr === "aria-label" ? "Remove" : null),
            querySelector: () => null,
          }
        : null,
    closest: (sel) => {
      if (sel === 'button, [role="button"]') return removeBtn;
      if (sel === "article") return article;
      return null;
    },
  };

  globalThis.document = {
    addEventListener(type, fn) {
      if (type === "click") clickHandler = fn;
    },
    removeEventListener() {},
  };

  try {
    const events = [];
    const stop = instagram.observeNativeSave((payload) => events.push(payload));

    assert.equal(instagram.defaultListName, DEFAULT_INSTAGRAM_LIST_NAME);

    clickHandler({ button: 0, target: saveBtn });
    assert.equal(events.length, 1);
    assert.equal(events[0].listName, "Instagram");
    assert.deepEqual(events[0].images, [photo]);

    // Duplicate within dedupe window is ignored.
    clickHandler({ button: 0, target: saveBtn });
    assert.equal(events.length, 1);

    // Clicking Remove (unsaving) never triggers a Karakeep save.
    clickHandler({ button: 0, target: removeBtn });
    assert.equal(events.length, 1);

    // Plain-text form/settings "Save" button (without bookmark SVG) is ignored.
    const formSaveBtn = {
      nodeType: 1,
      getAttribute: (attr) => (attr === "aria-label" ? "Save" : null),
      querySelector: () => null,
      closest: (sel) => {
        if (sel === 'button, [role="button"]') return formSaveBtn;
        if (sel === "article") return article;
        return null;
      },
    };
    clickHandler({ button: 0, target: formSaveBtn });
    assert.equal(events.length, 1);

    stop();
  } finally {
    globalThis.document = originalDocument;
  }
});

test("extractInstagramMediaFromScripts rejects unrelated unkeyed videos and matches 2-segment stories by handle", () => {
  const wrongVid = igVid("wrong.mp4");
  const storyVid = igVid("alice_story.mp4");
  const scripts = [
    {
      type: "application/json",
      textContent: JSON.stringify({
        note: "mentions target code B only in text",
        unrelated: {
          video_versions: [{ width: 720, height: 1280, url: wrongVid }],
        },
      }),
    },
    {
      type: "application/json",
      textContent: JSON.stringify({
        xdt_api__v1__feed__reels_media: {
          reels_media: [
            {
              user: { username: "alice" },
              items: [
                {
                  video_versions: [
                    { width: 1080, height: 1920, url: storyVid },
                  ],
                },
              ],
            },
          ],
        },
      }),
    },
  ];

  assert.deepEqual(
    extractInstagramMediaFromScripts(scripts, {
      shortcode: "B",
      preferType: "video",
    }),
    [],
  );
  assert.deepEqual(
    extractInstagramMediaFromScripts(scripts, {
      handle: "alice",
      mediaIndex: 0,
      preferType: "video",
    }),
    [storyVid],
  );
});

test("fetchInstagramMediaInfo deduplicates concurrent in-flight requests", async () => {
  clearInstagramInfoCache();
  let fetchCount = 0;
  const mp4 = igVid("concurrent.mp4");
  const slowFetch = async () => {
    fetchCount += 1;
    await new Promise((resolve) => setTimeout(resolve, 10));
    return {
      ok: true,
      json: async () => ({
        items: [
          {
            pk: "55555",
            video_versions: [{ width: 720, height: 1280, url: mp4 }],
          },
        ],
      }),
    };
  };

  const [r1, r2] = await Promise.all([
    fetchInstagramMediaInfo("55555", {
      fetchImpl: slowFetch,
      origin: "https://www.instagram.com",
      preferType: "video",
    }),
    fetchInstagramMediaInfo("55555", {
      fetchImpl: slowFetch,
      origin: "https://www.instagram.com",
      preferType: "video",
    }),
  ]);
  assert.deepEqual(r1, [mp4]);
  assert.deepEqual(r2, [mp4]);
  assert.equal(fetchCount, 1);
  clearInstagramInfoCache();
});

test("instagram.findInlineTargets binds each Reel card on /reels/ to its own video", async () => {
  const originalLocation = globalThis.location;
  globalThis.location = {
    pathname: "/reels/REEL1/",
    href: "https://www.instagram.com/reels/REEL1/",
    search: "",
  };

  try {
    const makeReelCard = (videoUrl) => {
      const video = {
        currentSrc: videoUrl,
        src: videoUrl,
        querySelectorAll: () => [],
      };
      const actionBar = {
        querySelector: () => null,
        querySelectorAll: (sel) => (sel.includes("button") ? [{}, {}, {}] : []),
      };
      const icon = {
        closest: () => null,
        parentElement: actionBar,
      };
      const card = {
        querySelector: (sel) => (sel === "video" ? video : null),
        querySelectorAll: (sel) => (sel === "video" ? [video] : []),
      };
      actionBar.parentElement = card;
      return { card, actionBar, icon };
    };

    const r1 = makeReelCard(igVid("reel1.mp4"));
    const r2 = makeReelCard(igVid("reel2.mp4"));
    const main = {
      contains: () => true,
      querySelectorAll: (sel) =>
        sel.includes("Like") ? [r1.icon, r2.icon] : [],
    };
    const fakeDoc = {
      querySelector: (sel) => (sel.includes("main") ? main : null),
      querySelectorAll: () => [],
    };

    const targets = instagram.findInlineTargets(fakeDoc);
    assert.equal(targets.length, 2);
    assert.equal(targets[0].container, r1.actionBar);
    assert.equal(targets[1].container, r2.actionBar);
    assert.deepEqual(targets[0].getMediaItems()[0].candidates, [
      igVid("reel1.mp4"),
    ]);
    assert.deepEqual(targets[1].getMediaItems()[0].candidates, [
      igVid("reel2.mp4"),
    ]);
  } finally {
    globalThis.location = originalLocation;
  }
});
