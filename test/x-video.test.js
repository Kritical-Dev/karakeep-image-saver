import assert from "node:assert/strict";
import { test } from "node:test";

import {
  buildSyndicationUrl,
  extractMp4UrlsFromObject,
  extractVideosFromReactTree,
  extractVideosFromSyndicationPayload,
  isTwimgVideoUrl,
  selectBestMp4Urls,
} from "../src/plugins/x-video.js";
import { isAllowedXMetadataUrl, x } from "../src/plugins/x.js";

test("isTwimgVideoUrl allows only https video.twimg.com without userinfo", () => {
  assert.equal(
    isTwimgVideoUrl(
      "https://video.twimg.com/ext_tw_video/123/pu/vid/720x1280/abc.mp4?tag=12",
    ),
    true,
  );
  assert.equal(
    isTwimgVideoUrl("http://video.twimg.com/ext_tw_video/123/abc.mp4"),
    false,
  );
  assert.equal(
    isTwimgVideoUrl("https://user:pass@video.twimg.com/ext_tw_video/abc.mp4"),
    false,
  );
  assert.equal(
    isTwimgVideoUrl("https://127.0.0.1?.video.twimg.com/abc.mp4"),
    false,
  );
  assert.equal(
    isAllowedXMetadataUrl(
      "https://cdn.syndication.twimg.com/tweet-result?id=123&token=abc",
    ),
    true,
  );
  assert.equal(
    isAllowedXMetadataUrl("https://evil.com/tweet-result?id=123"),
    false,
  );
});

test("selectBestMp4Urls filters non-mp4 and non-twimg URLs and sorts highest bitrate first", () => {
  const variants = [
    {
      content_type: "application/x-mpegURL",
      url: "https://video.twimg.com/ext_tw_video/1/pl/playlist.m3u8",
    },
    {
      bitrate: 832000,
      content_type: "video/mp4",
      url: "https://video.twimg.com/ext_tw_video/1/vid/480x270/low.mp4",
    },
    {
      bitrate: 9999999,
      content_type: "video/mp4",
      url: "https://evil.com/spoof.mp4",
    },
    {
      bitrate: 2176000,
      type: "video/mp4",
      src: "https://video.twimg.com/ext_tw_video/1/vid/1280x720/high.mp4",
    },
  ];

  assert.deepEqual(selectBestMp4Urls(variants), [
    "https://video.twimg.com/ext_tw_video/1/vid/1280x720/high.mp4",
    "https://video.twimg.com/ext_tw_video/1/vid/480x270/low.mp4",
  ]);
});

test("extractVideosFromReactTree walks Firefox wrappedJSObject fiber safely without mutating page", () => {
  const domNode = { nodeType: 1, tagName: "DIV" };
  const cyclic = { domNode };
  cyclic.self = cyclic;

  const parentFiber = {
    memoizedProps: {
      cyclic,
      source: {
        variants: [
          {
            bitrate: 832000,
            content_type: "video/mp4",
            url: "https://video.twimg.com/ext_tw_video/1001/480.mp4",
          },
          {
            bitrate: 2176000,
            content_type: "video/mp4",
            url: "https://video.twimg.com/ext_tw_video/1001/1080.mp4",
          },
        ],
      },
    },
    return: null,
  };
  const childFiber = {
    memoizedProps: { className: "player" },
    return: parentFiber,
  };
  // Simulate Firefox Xray wrapper exposing raw page node on `wrappedJSObject`.
  const xrayVideoEl = {
    wrappedJSObject: {
      __reactFiber$abc123: childFiber,
    },
  };

  assert.deepEqual(extractVideosFromReactTree(xrayVideoEl), [
    "https://video.twimg.com/ext_tw_video/1001/1080.mp4",
    "https://video.twimg.com/ext_tw_video/1001/480.mp4",
  ]);

  assert.deepEqual(
    extractMp4UrlsFromObject({
      source: "https://video.twimg.com/tweet_video/gif1.mp4",
      hlsSpoof: "https://video.twimg.com/ext_tw_video/1/pl/a.m3u8?ext=.mp4",
      bad: "https://evil.com/bad.mp4",
    }),
    ["https://video.twimg.com/tweet_video/gif1.mp4"],
  );
});

test("buildSyndicationUrl and extractVideosFromSyndicationPayload work for fallback", () => {
  const url = buildSyndicationUrl("1800000000000000000");
  assert.match(
    url,
    /^https:\/\/cdn\.syndication\.twimg\.com\/tweet-result\?id=1800000000000000000&lang=en&token=[a-z0-9]+$/,
  );
  assert.equal(buildSyndicationUrl("not-a-number"), null);

  const videos = extractVideosFromSyndicationPayload(
    {
      mediaDetails: [
        {
          media_key: "7_999",
          video_info: {
            variants: [
              {
                bitrate: 500000,
                content_type: "video/mp4",
                url: "https://video.twimg.com/ext_tw_video/999/500k.mp4",
              },
              {
                bitrate: 2000000,
                content_type: "video/mp4",
                url: "https://video.twimg.com/ext_tw_video/999/2m.mp4",
              },
            ],
          },
        },
      ],
    },
    "999",
  );
  assert.deepEqual(videos, [
    {
      mediaKey: "x:video/7_999",
      urls: [
        "https://video.twimg.com/ext_tw_video/999/2m.mp4",
        "https://video.twimg.com/ext_tw_video/999/500k.mp4",
      ],
    },
  ]);
});

test("x.findInlineTargets always includes video-only tweets and resolves fiber MP4 on click", async () => {
  const actionBar = {
    closest: () => null,
    querySelector: (sel) => (sel.includes("like") ? {} : null),
  };
  const timeEl = {
    closest: (sel) =>
      sel === "a[href*='/status/']"
        ? { closest: () => null, getAttribute: () => "/alice/status/55555" }
        : null,
  };
  const videoEl = {
    closest: () => null,
    querySelectorAll: () => [],
    __reactProps$xyz: {
      video_info: {
        variants: [
          {
            bitrate: 2176000,
            content_type: "video/mp4",
            url: "https://video.twimg.com/ext_tw_video/55555/hd.mp4",
          },
        ],
      },
    },
  };
  const article = {
    contains: () => true,
    querySelectorAll: (sel) => {
      if (sel === "time") return [timeEl];
      if (sel === 'div[role="group"]') return [actionBar];
      if (sel.includes("video")) return [videoEl];
      return [];
    },
  };
  const fakeDoc = {
    querySelectorAll: (sel) =>
      sel === 'article[data-testid="tweet"]' ? [article] : [],
  };

  // Video tweets are enabled by default (videos always default to local download).
  const targets = x.findInlineTargets(fakeDoc);
  assert.equal(targets.length, 1);
  const items = targets[0].getMediaItems();
  assert.equal(items.length, 1);
  assert.equal(items[0].type, "video");
  const resolved = await items[0].resolveCandidates();
  assert.deepEqual(resolved, [
    "https://video.twimg.com/ext_tw_video/55555/hd.mp4",
  ]);

  // Explicit opt-out still works when requested.
  assert.equal(x.findInlineTargets(fakeDoc, { allowVideos: false }).length, 0);
});

test("permalink-less X videos derive distinct keys from poster/URL instead of colliding", () => {
  const makeAdArticle = (posterUrl) => {
    const actionBar = {
      closest: () => null,
      querySelector: (sel) => (sel.includes("like") ? {} : null),
    };
    const videoEl = {
      closest: () => null,
      getAttribute: (attr) => (attr === "poster" ? posterUrl : null),
      querySelectorAll: () => [],
    };
    return {
      contains: () => true,
      querySelector: () => null,
      querySelectorAll: (sel) => {
        if (sel === 'div[role="group"]') return [actionBar];
        if (sel.includes("video")) return [videoEl];
        return [];
      },
    };
  };

  const a1 = makeAdArticle(
    "https://pbs.twimg.com/ext_tw_video_thumb/111/a.jpg",
  );
  const a2 = makeAdArticle(
    "https://pbs.twimg.com/ext_tw_video_thumb/222/b.jpg",
  );
  const fakeDoc = {
    querySelectorAll: (sel) =>
      sel === 'article[data-testid="tweet"]' ? [a1, a2] : [],
  };

  const targets = x.findInlineTargets(fakeDoc);
  assert.equal(targets.length, 2);
  const k1 = targets[0].getMediaItems()[0].key;
  const k2 = targets[1].getMediaItems()[0].key;
  assert.notEqual(k1, k2);
  assert.equal(k1.includes("player"), false);
});

test("multi-video X tweets emit one item per player and include statusId in captionless fallback titles", async () => {
  const actionBar = {
    closest: () => null,
    querySelector: (sel) => (sel.includes("like") ? {} : null),
  };
  const timeEl = {
    closest: (sel) =>
      sel === "a[href*='/status/']"
        ? { closest: () => null, getAttribute: () => "/alice/status/987654" }
        : null,
  };
  const makePlayer = (url) => ({
    closest: () => null,
    contains: () => false,
    querySelectorAll: () => [],
    __reactProps$p: {
      video_info: {
        variants: [{ bitrate: 1500000, content_type: "video/mp4", url }],
      },
    },
  });
  const p1 = makePlayer("https://video.twimg.com/ext_tw_video/1/first.mp4");
  const p2 = makePlayer("https://video.twimg.com/ext_tw_video/2/second.mp4");
  const article = {
    contains: () => true,
    querySelectorAll: (sel) => {
      if (sel === "time") return [timeEl];
      if (sel === 'div[role="group"]') return [actionBar];
      if (sel.includes("video")) return [p1, p2];
      return [];
    },
  };
  const fakeDoc = {
    querySelectorAll: (sel) =>
      sel === 'article[data-testid="tweet"]' ? [article] : [],
  };

  const targets = x.findInlineTargets(fakeDoc);
  assert.equal(targets.length, 1);
  const items = targets[0].getMediaItems();
  assert.equal(items.length, 2);
  assert.equal(items[0].key, "x:video/987654");
  assert.equal(items[1].key, "x:video/987654_1");
  assert.equal(items[0].title, "@alice 987654");
  assert.deepEqual(await items[0].resolveCandidates(), [
    "https://video.twimg.com/ext_tw_video/1/first.mp4",
  ]);
  assert.deepEqual(await items[1].resolveCandidates(), [
    "https://video.twimg.com/ext_tw_video/2/second.mp4",
  ]);
});

test("extractVideosFromReactTree never invokes page Array methods or iterators on Firefox wrappedJSObject arrays", () => {
  // Simulate Firefox Xray / compartment boundary: page-realm arrays reject
  // sandbox callbacks passed to `.map`/`.filter`/`.sort` and symbol iteration.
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

  const variants = makeCrossCompartmentArray([
    {
      bitrate: 832000,
      content_type: 'video/mp4; codecs="avc1.4D401E"',
      url: "https://video.twimg.com/ext_tw_video/42/480.mp4",
    },
    {
      bitrate: 2176000,
      content_type: "video/mp4",
      url: "https://video.twimg.com/ext_tw_video/42/1080.mp4",
    },
  ]);

  const parentFiber = {
    memoizedProps: {
      style: makeCrossCompartmentArray([{ display: "flex" }]),
      quoted_status_result: {
        variants: makeCrossCompartmentArray([
          {
            bitrate: 9999999,
            content_type: "video/mp4",
            url: "https://video.twimg.com/ext_tw_video/99/quoted.mp4",
          },
        ]),
      },
      source: { variants },
    },
    return: null,
  };

  // React 18 attaches BOTH __reactProps$ (often first) and __reactFiber$.
  const xrayNode = {
    wrappedJSObject: {
      __reactProps$abc: {
        className: "player",
        style: makeCrossCompartmentArray([{ width: "100%" }]),
      },
      __reactFiber$abc: {
        memoizedProps: { className: "player" },
        return: parentFiber,
      },
    },
  };

  assert.deepEqual(extractVideosFromReactTree(xrayNode), [
    "https://video.twimg.com/ext_tw_video/42/1080.mp4",
    "https://video.twimg.com/ext_tw_video/42/480.mp4",
  ]);
});

test("extractVideosFromReactTree inspects React hook memoizedState and x plugin checks nested <video> players", async () => {
  const actionBar = {
    closest: () => null,
    querySelector: (sel) => (sel.includes("like") ? {} : null),
  };
  const timeEl = {
    closest: (sel) =>
      sel === "a[href*='/status/']"
        ? { closest: () => null, getAttribute: () => "/alice/status/77777" }
        : null,
  };
  const innerVideo = {
    __reactProps$v: { controls: true },
    __reactFiber$v: {
      memoizedProps: {},
      memoizedState: {
        memoizedState: null,
        next: {
          memoizedState: {
            tracks: [
              {
                bitrate: 1920000,
                type: "video/mp4",
                src: "https://video.twimg.com/ext_tw_video/77777/hook.mp4",
              },
            ],
          },
          next: null,
        },
      },
      return: null,
    },
  };
  const outerVideoComponent = {
    closest: () => null,
    contains: (node) => node === innerVideo,
    querySelectorAll: (sel) => (sel.includes("video") ? [innerVideo] : []),
  };
  const article = {
    contains: () => true,
    querySelectorAll: (sel) => {
      if (sel === "time") return [timeEl];
      if (sel === 'div[role="group"]') return [actionBar];
      if (sel.includes("video")) return [outerVideoComponent];
      return [];
    },
  };
  const fakeDoc = {
    querySelectorAll: (sel) =>
      sel === 'article[data-testid="tweet"]' ? [article] : [],
  };

  const targets = x.findInlineTargets(fakeDoc);
  assert.equal(targets.length, 1);
  const items = targets[0].getMediaItems();
  assert.equal(items.length, 1);
  assert.deepEqual(await items[0].resolveCandidates(), [
    "https://video.twimg.com/ext_tw_video/77777/hook.mp4",
  ]);
});
