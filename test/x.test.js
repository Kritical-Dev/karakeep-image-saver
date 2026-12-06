import assert from "node:assert/strict";
import { test } from "node:test";

import {
  areTargetImagesSaved,
  areTargetItemsSaved,
} from "../src/core/inline.js";
import { cleanTitle, pickTitle } from "../src/core/naming.js";
import { buildImageCandidates } from "../src/core/targeting.js";
import {
  DEFAULT_X_LIST_NAME,
  cleanXTitle,
  isTwimgMediaUrl,
  normalizeTwimgMediaUrl,
  parseTweetStatusUrl,
  parseTwimgMediaUrl,
  twimgImageCandidates,
  twimgUrlWithName,
  x,
} from "../src/plugins/x.js";

const media = (id, format = "jpg", name = "small") =>
  `https://pbs.twimg.com/media/${id}?format=${format}&name=${name}`;

test("isTwimgMediaUrl allows only https pbs.twimg.com/media URLs without userinfo", () => {
  assert.equal(isTwimgMediaUrl(media("AbCd1234")), true);
  assert.equal(
    isTwimgMediaUrl("https://pbs.twimg.com/media/AbCd1234.jpg:large"),
    true,
  );
  assert.equal(
    isTwimgMediaUrl("http://pbs.twimg.com/media/AbCd1234?format=jpg"),
    false,
  );
  assert.equal(
    isTwimgMediaUrl("https://pbs.twimg.com/profile_images/123/avatar.jpg"),
    false,
  );
  assert.equal(
    isTwimgMediaUrl("https://user:pass@pbs.twimg.com/media/AbCd1234.jpg"),
    false,
  );
  assert.equal(
    isTwimgMediaUrl("https://127.0.0.1?.pbs.twimg.com/media/AbCd1234.jpg"),
    false,
  );
  assert.equal(isTwimgMediaUrl("https://evil.com/media/AbCd1234.jpg"), false);
});

test("parseTwimgMediaUrl and normalizeTwimgMediaUrl handle query and legacy formats", () => {
  assert.deepEqual(parseTwimgMediaUrl(media("AbCd1234", "png", "900x900")), {
    id: "AbCd1234",
    format: "png",
    name: "900x900",
  });
  assert.deepEqual(
    parseTwimgMediaUrl("https://pbs.twimg.com/media/AbCd1234.jpg:large"),
    {
      id: "AbCd1234",
      format: "jpg",
      name: "large",
    },
  );
  assert.equal(
    normalizeTwimgMediaUrl(media("AbCd1234", "webp", "small")),
    "x:media/AbCd1234",
  );
  assert.equal(
    normalizeTwimgMediaUrl("https://pbs.twimg.com/media/AbCd1234.jpg:orig"),
    "x:media/AbCd1234",
  );
});

test("twimgImageCandidates upgrades small copies to orig first and falls back cleanly", () => {
  assert.deepEqual(twimgImageCandidates(media("AbCd1234", "jpg", "small")), [
    media("AbCd1234", "jpg", "orig"),
    media("AbCd1234", "jpg", "4096x4096"),
    media("AbCd1234", "jpg", "large"),
    media("AbCd1234", "jpg", "medium"),
    media("AbCd1234", "jpg", "small"),
  ]);

  assert.deepEqual(twimgImageCandidates(media("AbCd1234", "jpg", "large")), [
    media("AbCd1234", "jpg", "orig"),
    media("AbCd1234", "jpg", "4096x4096"),
    media("AbCd1234", "jpg", "large"),
  ]);

  assert.deepEqual(twimgImageCandidates(media("AbCd1234", "jpg", "orig")), [
    media("AbCd1234", "jpg", "orig"),
  ]);

  // WebP keeps native format first, then includes jpg fallbacks.
  const webpCandidates = twimgImageCandidates(
    media("AbCd1234", "webp", "medium"),
  );
  assert.equal(webpCandidates[0], media("AbCd1234", "webp", "orig"));
  assert.equal(webpCandidates.includes(media("AbCd1234", "jpg", "orig")), true);

  // Disallowed URLs return empty.
  assert.deepEqual(
    twimgImageCandidates("https://pbs.twimg.com/profile_images/1/a.jpg"),
    [],
  );
  assert.equal(
    twimgUrlWithName("https://example.com/a.jpg", "orig"),
    undefined,
  );
});

test("buildImageCandidates enforces X media URL allowlist", () => {
  const candidates = buildImageCandidates(
    { currentSrc: media("AbCd1234", "jpg", "small") },
    x,
  );
  assert.equal(candidates[0], media("AbCd1234", "jpg", "orig"));
  assert.equal(
    candidates.every((url) => url.startsWith("https://pbs.twimg.com/media/")),
    true,
  );
});

test("parseTweetStatusUrl extracts canonical permalink and rejects non-X hosts", () => {
  assert.deepEqual(
    parseTweetStatusUrl("https://x.com/karakeep_app/status/123456789/photo/2"),
    {
      handle: "karakeep_app",
      statusId: "123456789",
      canonicalUrl: "https://x.com/karakeep_app/status/123456789",
    },
  );
  assert.equal(parseTweetStatusUrl("https://x.com/home"), null);
  assert.equal(
    parseTweetStatusUrl("https://evil.com/alice/status/12345"),
    null,
  );
});

test("cleanXTitle strips X boilerplate and pickTitle skips X noise", () => {
  assert.equal(
    cleanTitle('Alice on X: "Nice sunset" / X', cleanXTitle),
    "Nice sunset",
  );
  assert.equal(cleanTitle("Explore / Twitter", cleanXTitle), "Explore");
  assert.equal(
    pickTitle(["Image", "X", "Explore / X", "A real tweet caption"], "X", x),
    "A real tweet caption",
  );
});

test("findInlineTargets finds tweet action bar and excludes quoted-tweet photos", () => {
  const ownImg = {
    currentSrc: media("OWN111"),
    closest: (sel) => {
      if (sel === "a[href*='/status/']") {
        return { getAttribute: () => "/alice/status/100/photo/1" };
      }
      return null;
    },
  };
  const quotedImg = {
    currentSrc: media("QUOTE222"),
    closest: (sel) => {
      if (sel === "a[href*='/status/']") {
        return { getAttribute: () => "/bob/status/200/photo/1" };
      }
      return null;
    },
  };
  const avatarImg = {
    currentSrc: "https://pbs.twimg.com/profile_images/1/a.jpg",
    closest: () => null,
  };

  const actionBar = {
    closest: () => null,
    querySelector: (sel) => (sel.includes("like") ? {} : null),
  };
  const timeEl = {
    closest: (sel) =>
      sel === "a[href*='/status/']"
        ? {
            closest: () => null,
            getAttribute: () => "/alice/status/100",
          }
        : null,
  };

  const article = {
    querySelectorAll: (sel) => {
      if (sel === "time") return [timeEl];
      if (sel === 'div[role="group"]') return [actionBar];
      if (sel === "img") return [avatarImg, ownImg, quotedImg];
      return [];
    },
  };

  const fakeDoc = {
    querySelectorAll: (sel) =>
      sel === 'article[data-testid="tweet"]' ? [article] : [],
  };

  const targets = x.findInlineTargets(fakeDoc);
  assert.equal(targets.length, 1);
  assert.equal(targets[0].container, actionBar);
  assert.deepEqual(targets[0].getImages(), [ownImg]);

  // Saved check reflects all target images.
  assert.equal(
    areTargetImagesSaved(
      targets[0].getImages(),
      x,
      (k) => k === "x:media/OWN111",
    ),
    true,
  );
  assert.equal(
    areTargetImagesSaved(targets[0].getImages(), x, () => false),
    false,
  );
  assert.equal(
    areTargetItemsSaved(
      [
        { type: "image", key: "x:media/1" },
        { type: "video", key: "x:video/2" },
      ],
      "karakeep",
      (k, mode) =>
        (k === "x:media/1" && mode === "karakeep") ||
        (k === "x:video/2" && mode === "local"),
    ),
    true,
  );
  assert.equal(
    areTargetItemsSaved(
      [{ type: "image", key: "x:media/1" }],
      "karakeep",
      (_k, mode) => mode === "local",
    ),
    false,
  );
});

test("x.observeNativeSave syncs tweet photos to list 'X' on Bookmark click and ignores removeBookmark", () => {
  const originalDocument = globalThis.document;
  let clickHandler = null;

  const photo1 = {
    currentSrc: media("IMG1"),
    closest: () => null,
  };
  const photo2 = {
    currentSrc: media("IMG2"),
    closest: () => null,
  };
  const article = {
    querySelectorAll: (sel) => {
      if (sel === "img") return [photo1, photo2];
      return [];
    },
  };
  const bookmarkBtn = {
    nodeType: 1,
    closest: (sel) => {
      if (sel === '[data-testid="bookmark"]') return bookmarkBtn;
      if (sel === 'article[data-testid="tweet"]') return article;
      return null;
    },
  };
  const removeBookmarkBtn = {
    nodeType: 1,
    closest: (sel) => {
      if (sel === 'article[data-testid="tweet"]') return article;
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
    const stop = x.observeNativeSave((payload) => events.push(payload));

    assert.equal(x.defaultListName, DEFAULT_X_LIST_NAME);

    // Clicking Bookmark syncs both tweet photos to list "X".
    clickHandler({ button: 0, target: bookmarkBtn });
    assert.equal(events.length, 1);
    assert.equal(events[0].listName, "X");
    assert.deepEqual(events[0].images, [photo1, photo2]);

    // Duplicate click within dedupe window is ignored.
    clickHandler({ button: 0, target: bookmarkBtn });
    assert.equal(events.length, 1);

    // Clicking removeBookmark does not trigger a save.
    clickHandler({ button: 0, target: removeBookmarkBtn });
    assert.equal(events.length, 1);

    stop();
  } finally {
    globalThis.document = originalDocument;
  }
});
