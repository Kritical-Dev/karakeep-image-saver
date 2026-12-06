import assert from "node:assert/strict";
import { test } from "node:test";

import {
  buildDownloadPath,
  gmDownloadOnce,
  inferExtensionFromUrl,
  performLocalSave,
} from "../src/core/download.js";
import { SaveError } from "../src/core/http.js";
import { SAVED_KEY } from "../src/core/saved.js";

function withGmStore(run) {
  const store = new Map();
  const prevGet = globalThis.GM_getValue;
  const prevSet = globalThis.GM_setValue;
  globalThis.GM_getValue = (k, fb) => (store.has(k) ? store.get(k) : fb);
  globalThis.GM_setValue = (k, v) => store.set(k, v);
  return Promise.resolve()
    .then(() => run(store))
    .finally(() => {
      if (prevGet === undefined) delete globalThis.GM_getValue;
      else globalThis.GM_getValue = prevGet;
      if (prevSet === undefined) delete globalThis.GM_setValue;
      else globalThis.GM_setValue = prevSet;
    });
}

test("inferExtensionFromUrl detects query format, path extension, and video mp4", () => {
  assert.equal(
    inferExtensionFromUrl(
      "https://pbs.twimg.com/media/AbCd?format=png&name=orig",
      "image",
    ),
    ".png",
  );
  assert.equal(
    inferExtensionFromUrl("https://i.pinimg.com/originals/a/b/c.webp", "image"),
    ".webp",
  );
  assert.equal(
    inferExtensionFromUrl(
      "https://video.twimg.com/ext_tw_video/1/pu/vid/avc1/720x1280/abc.mp4?tag=12",
      "video",
    ),
    ".mp4",
  );
  assert.equal(
    inferExtensionFromUrl("https://media.redgifs.com/Clip.webm", "video"),
    ".webm",
  );
  assert.equal(
    inferExtensionFromUrl("https://i.pinimg.com/originals/a/b/noext", "image"),
    ".jpg",
  );
});

test("buildDownloadPath combines sanitized subfolder and slugified filename", () => {
  assert.equal(
    buildDownloadPath({
      folder: "../media/x/",
      title: "Cool Sunset 2026!",
      url: "https://pbs.twimg.com/media/AbCd?format=png&name=orig",
      mediaType: "image",
    }),
    "media/x/cool-sunset-2026.png",
  );
  assert.equal(
    buildDownloadPath({
      folder: "x",
      title: "My Clip",
      url: "https://video.twimg.com/ext_tw_video/1/vid.mp4",
      mediaType: "video",
    }),
    "x/my-clip.mp4",
  );
  assert.equal(
    buildDownloadPath({
      folder: "",
      title: "!!!",
      url: "https://video.twimg.com/ext_tw_video/1/vid.mp4",
      mediaType: "video",
    }),
    "video.mp4",
  );
});

test("gmDownloadOnce fails closed when GM_download is unavailable", async () => {
  const prev = globalThis.GM_download;
  delete globalThis.GM_download;
  try {
    await assert.rejects(
      () =>
        gmDownloadOnce({
          url: "https://i.pinimg.com/originals/a/b/c.jpg",
          name: "pinterest/test.jpg",
          mediaType: "image",
        }),
      (err) => err instanceof SaveError && err.code === "grant_missing",
    );
  } finally {
    if (prev !== undefined) globalThis.GM_download = prev;
  }
});

test("performLocalSave falls back on retryable download failure and marks saved", async () => {
  await withGmStore(async (store) => {
    const tried = [];
    const result = await performLocalSave({
      candidates: [
        "https://pbs.twimg.com/media/AbCd?format=jpg&name=orig",
        "https://pbs.twimg.com/media/AbCd?format=jpg&name=large",
      ],
      imageKey: "x:media/AbCd",
      title: "Nice Photo",
      folder: "x",
      mediaType: "image",
      downloadFile: async ({ url, name }) => {
        tried.push({ url, name });
        if (url.includes("name=orig")) {
          throw new SaveError("network", "404", "", true);
        }
      },
    });

    assert.equal(result.ok, true);
    assert.equal(result.path, "x/nice-photo.jpg");
    assert.equal(tried.length, 2);
    assert.equal(
      store.get(SAVED_KEY)["x:media/AbCd"].localPath,
      "x/nice-photo.jpg",
    );
  });
});

test("buildDownloadPath preserves multi-photo suffixes even on >80-char captions", () => {
  const longCaption =
    "This is a very long tweet caption that easily exceeds eighty characters in length when slugified";
  const path1 = buildDownloadPath({
    folder: "x",
    title: `${longCaption} (1/3)`,
    url: "https://pbs.twimg.com/media/AbCd?format=jpg&name=orig",
    mediaType: "image",
  });
  const path2 = buildDownloadPath({
    folder: "x",
    title: `${longCaption} (2/3)`,
    url: "https://pbs.twimg.com/media/EfGh?format=jpg&name=orig",
    mediaType: "image",
  });

  assert.notEqual(path1, path2);
  assert.match(path1, /^x\/.+-1-of-3\.jpg$/);
  assert.match(path2, /^x\/.+-2-of-3\.jpg$/);
  assert.ok(path1.slice("x/".length, -".jpg".length).length <= 80);
});

test("buildDownloadPath renders folder templates, filename templates, and gallery subfolders without double indexing", () => {
  const pathWithIndex = buildDownloadPath({
    folder: "reddit/{collection}",
    filenameTemplate: "{author}-{date}-{title}-{index}",
    gallerySubfolder: "Mountain Set",
    title: "Mountain Set (1/3)",
    url: "https://i.redd.it/abc123.png",
    mediaType: "image",
    meta: {
      site: "reddit",
      collection: "EarthPorn",
      author: "alice",
      date: "2026-12-05",
      id: "abc123",
    },
    index: 1,
  });
  assert.equal(
    pathWithIndex,
    "reddit/EarthPorn/mountain-set/alice-2026-12-05-mountain-set-1.png",
  );

  // Without `{index}` in filenameTemplate, disambiguated title keeps files distinct,
  // while `{title}` in folder still groups all slides into one folder.
  const noIndex1 = buildDownloadPath({
    folder: "reddit/{title}",
    filenameTemplate: "{author}-{title}",
    title: "Mountain Set (1/3)",
    url: "https://i.redd.it/a.png",
    mediaType: "image",
    meta: { author: "alice" },
    index: 1,
  });
  const noIndex2 = buildDownloadPath({
    folder: "reddit/{title}",
    filenameTemplate: "{author}-{title}",
    title: "Mountain Set (2/3)",
    url: "https://i.redd.it/b.png",
    mediaType: "image",
    meta: { author: "alice" },
    index: 2,
  });
  assert.equal(noIndex1, "reddit/mountain-set/alice-mountain-set-1-3.png");
  assert.equal(noIndex2, "reddit/mountain-set/alice-mountain-set-2-3.png");
});

test("gmDownloadOnce watchdog rejects when GM_download never fires a callback", async () => {
  const prev = globalThis.GM_download;
  let aborted = false;
  globalThis.GM_download = () => ({
    abort() {
      aborted = true;
    },
  });
  try {
    await assert.rejects(
      () =>
        gmDownloadOnce({
          url: "https://video.twimg.com/ext_tw_video/1/vid.mp4",
          name: "x/clip.mp4",
          mediaType: "video",
          timeoutMs: 10,
        }),
      (err) => err instanceof SaveError && err.code === "network",
    );
    assert.equal(aborted, true);
  } finally {
    if (prev === undefined) delete globalThis.GM_download;
    else globalThis.GM_download = prev;
  }
});
