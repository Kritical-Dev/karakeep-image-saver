import assert from "node:assert/strict";
import { test } from "node:test";

import { SaveError } from "../src/core/http.js";
import { createSaveController } from "../src/core/save-controller.js";

function makePlugin(overrides = {}) {
  return {
    id: "reddit",
    label: "Reddit",
    defaultListName: "Reddit",
    defaultListIcon: "📌",
    isAllowedImageUrl: (url) => url.startsWith("https://i.redd.it/"),
    isAllowedMetadataUrl: (url) =>
      url.startsWith("https://api.redgifs.com/v2/"),
    isEligibleImage: () => true,
    getImageKey: (url) => `reddit:${url.split("/").pop()}`,
    getImageCandidates: (img) => [img.src],
    getTitleCandidates: (img) => [img.alt || "Title"],
    getSourcePageUrl: () => "https://www.reddit.com/r/EarthPorn/comments/abc/",
    getItemMeta: () => ({
      site: "reddit",
      collection: "EarthPorn",
      author: "alice",
      id: "abc",
    }),
    ...overrides,
  };
}

function makeControl() {
  const states = [];
  return {
    host: { isConnected: true },
    states,
    setState(state, label) {
      states.push({ state, label });
    },
  };
}

function makeOverlay() {
  const notices = [];
  const settingsCalls = [];
  const announced = [];
  return {
    notices,
    settingsCalls,
    announced,
    showNotice(msg) {
      notices.push(msg);
    },
    openSettings(msg, mode) {
      settingsCalls.push({ msg, mode });
    },
    announce(msg) {
      announced.push(msg);
    },
  };
}

test("fetchPluginMetadataJson enforces allowlist, strips unsafe headers, and preserves HTTP status", async () => {
  const seenRequests = [];
  const controller = createSaveController({
    plugin: makePlugin(),
    overlay: makeOverlay(),
    deps: {
      apiRequest: async (req) => {
        seenRequests.push(req);
        if (req.url.includes("401")) {
          return { status: 401, text: "unauthorized" };
        }
        return { status: 200, text: '{"ok":true}' };
      },
    },
  });

  await assert.rejects(
    () => controller.fetchPluginMetadataJson("https://evil.example/data"),
    (err) => err instanceof SaveError && err.code === "unsupported",
  );

  const data = await controller.fetchPluginMetadataJson(
    "https://api.redgifs.com/v2/gifs/abc",
    {
      headers: {
        Accept: "application/json",
        Authorization: "Bearer tok",
        "X-Blocked": "nope",
        "Bad-Header": "a\r\nb",
      },
    },
  );
  assert.deepEqual(data, { ok: true });
  assert.deepEqual(seenRequests[0].headers, {
    Accept: "application/json",
    Authorization: "Bearer tok",
  });

  await assert.rejects(
    () =>
      controller.fetchPluginMetadataJson("https://api.redgifs.com/v2/gifs/401"),
    (err) => err instanceof SaveError && err.status === 401,
  );
});

test("saveAllVisiblePosts preflights settings once when unconfigured and stops on rate_limited", async () => {
  const overlay = makeOverlay();
  const entries = [1, 2, 3].map((n) => ({
    busy: false,
    control: makeControl(),
    target: {
      getMediaItems: () => [
        {
          type: "image",
          key: `k:${n}`,
          candidates: [`https://i.redd.it/${n}.jpg`],
          title: `Post ${n}`,
          sourceUrl: `https://www.reddit.com/r/pics/comments/${n}/`,
        },
      ],
    },
  }));
  const inlineManager = {
    entries: new Set(entries),
    scan() {},
    syncAll() {},
  };

  // Case 1: unconfigured Karakeep -> opens Settings ONCE, 0 saves attempted.
  let saveCalls = 0;
  const unconfigured = createSaveController({
    plugin: makePlugin(),
    overlay,
    getInlineManager: () => inlineManager,
    deps: {
      getDestination: () => ({ mode: "karakeep", folder: "reddit" }),
      hasGmStorage: () => true,
      hasGmRequest: () => true,
      getConfig: () => null,
      isSavedForMode: () => false,
      performSave: async () => {
        saveCalls += 1;
        return { ok: true, bookmarkId: "b" };
      },
    },
  });
  await unconfigured.saveAllVisiblePosts();
  assert.equal(overlay.settingsCalls.length, 1);
  assert.equal(saveCalls, 0);

  // Case 2: rate_limited on post 2 -> post 3 is never attempted.
  const overlay2 = makeOverlay();
  const attemptedKeys = [];
  const rateLimited = createSaveController({
    plugin: makePlugin(),
    overlay: overlay2,
    getInlineManager: () => inlineManager,
    deps: {
      getDestination: () => ({ mode: "karakeep", folder: "reddit" }),
      hasGmStorage: () => true,
      hasGmRequest: () => true,
      getConfig: () => ({ server: "https://k.example", apiKey: "key" }),
      getDefaultList: () => ({ id: "l1", name: "Reddit" }),
      isExplicitInbox: () => false,
      isSavedForMode: () => false,
      performSave: async ({ imageKey }) => {
        attemptedKeys.push(imageKey);
        if (imageKey === "k:2") {
          return { ok: false, code: "rate_limited", message: "Too many saves" };
        }
        return { ok: true, bookmarkId: `bm_${imageKey}` };
      },
    },
  });
  await rateLimited.saveAllVisiblePosts();
  assert.deepEqual(attemptedKeys, ["k:1", "k:2"]);
  assert.match(overlay2.notices.at(-1), /rate limit/i);
});

test("collection routing skips unused default list creation and recovers on collection list 404", async () => {
  const createdOrFound = [];
  const attached = [];
  let cacheCleared = 0;
  let firstCall = true;
  const overlay = makeOverlay();
  const control = makeControl();

  const controller = createSaveController({
    plugin: makePlugin(),
    overlay,
    deps: {
      getDestination: () => ({
        mode: "karakeep",
        folder: "reddit/{collection}",
        karakeepListMode: "collection",
        autoTag: true,
      }),
      hasGmStorage: () => true,
      hasGmRequest: () => true,
      getConfig: () => ({ server: "https://k.example", apiKey: "key" }),
      getDefaultList: () => undefined,
      isExplicitInbox: () => false,
      isSavedForMode: () => false,
      clearListsCache: () => {
        cacheCleared += 1;
      },
      findOrCreateListByName: async (name, opts) => {
        createdOrFound.push({
          name,
          forceRefresh: Boolean(opts?.forceRefresh),
        });
        return {
          list: {
            id: opts?.forceRefresh ? "list_earth_fresh" : "list_earth_stale",
            name,
          },
          created: false,
        };
      },
      performSave: async ({ listId, tags }) => {
        assert.deepEqual(tags, ["reddit", "EarthPorn", "alice"]);
        if (firstCall) {
          firstCall = false;
          assert.equal(listId, "list_earth_stale");
          return {
            ok: true,
            bookmarkId: "bm_1",
            listNotFound: true,
            warning: "Saved, but that list no longer exists",
          };
        }
        return { ok: true, bookmarkId: "bm_1" };
      },
      addBookmarkToList: async (listId, bookmarkId) => {
        attached.push({ listId, bookmarkId });
      },
    },
  });

  const entry = {
    busy: false,
    control,
    target: {
      getMediaItems: () => [
        {
          type: "image",
          key: "k:earth",
          candidates: ["https://i.redd.it/earth.jpg"],
          title: "Alps",
          sourceUrl: "https://www.reddit.com/r/EarthPorn/comments/e/",
          meta: { site: "reddit", collection: "EarthPorn", author: "alice" },
        },
      ],
    },
  };

  const res = await controller.activateInline(entry);
  assert.equal(res.ok, true);
  // Site default "Reddit" was NEVER requested/created.
  assert.deepEqual(createdOrFound, [
    { name: "EarthPorn", forceRefresh: false },
    { name: "EarthPorn", forceRefresh: true },
  ]);
  assert.equal(cacheCleared, 1);
  assert.deepEqual(attached, [
    { listId: "list_earth_fresh", bookmarkId: "bm_1" },
  ]);
  assert.equal(control.states.at(-1).label, "Saved to EarthPorn");
});

test("activateInline displays actual rendered folder instead of raw template", async () => {
  const overlay = makeOverlay();
  const control = makeControl();
  const controller = createSaveController({
    plugin: makePlugin(),
    overlay,
    deps: {
      getDestination: () => ({
        mode: "local",
        folder: "reddit/{collection}",
        filenameTemplate: "{author}-{title}",
      }),
      hasGmDownload: () => true,
      isSavedForMode: () => false,
      performLocalSave: async () => ({
        ok: true,
        path: "reddit/EarthPorn/alice-alps.jpg",
      }),
    },
  });

  const entry = {
    busy: false,
    control,
    target: {
      getMediaItems: () => [
        {
          type: "image",
          key: "k:1",
          candidates: ["https://i.redd.it/alps.jpg"],
          title: "Alps",
          meta: { collection: "EarthPorn", author: "alice" },
        },
      ],
    },
  };

  const res = await controller.activateInline(entry);
  assert.equal(res.ok, true);
  assert.equal(
    control.states.at(-1).label,
    "Saved to Downloads/reddit/EarthPorn",
  );
});

test("handleNativeSave respects collection routing and includes author in auto-tags", async () => {
  const overlay = makeOverlay();
  const listLookups = [];
  const savedTags = [];

  const controller = createSaveController({
    plugin: makePlugin(),
    overlay,
    deps: {
      getDestination: () => ({
        mode: "karakeep",
        karakeepListMode: "collection",
        autoTag: true,
        syncNativeSave: true,
      }),
      getConfig: () => ({ server: "https://k.example", apiKey: "key" }),
      hasGmStorage: () => true,
      hasGmRequest: () => true,
      getKarakeepBookmarkId: () => undefined,
      findOrCreateListByName: async (name) => {
        listLookups.push(name);
        return { list: { id: "list_ep", name }, created: false };
      },
      performSave: async ({ tags }) => {
        savedTags.push(tags);
        return { ok: true, bookmarkId: "bm_native" };
      },
    },
  });

  await controller.handleNativeSave({
    listName: "Reddit",
    images: [{ src: "https://i.redd.it/mountain.jpg", alt: "Mountain" }],
  });

  assert.deepEqual(listLookups, ["EarthPorn"]);
  assert.deepEqual(savedTags, [["reddit", "EarthPorn", "alice"]]);
});

test("openEntryOriginal opens async video via pre-opened tab to avoid popup blocking", async () => {
  const opened = [];
  const replaced = [];
  let closed = false;
  const controller = createSaveController({
    plugin: makePlugin({
      isAllowedImageUrl: (u) => u.startsWith("https://media.redgifs.com/"),
    }),
    overlay: makeOverlay(),
    openWindow: (url, target, features) => {
      opened.push({ url, target, features });
      return {
        opener: {},
        closed: false,
        location: {
          replace(nextUrl) {
            replaced.push(nextUrl);
          },
        },
        close() {
          closed = true;
        },
      };
    },
  });

  await controller.openEntryOriginal({
    target: {
      getMediaItems: () => [
        {
          type: "video",
          key: "rg:1",
          candidates: [],
          resolveCandidates: async () => ["https://media.redgifs.com/Clip.mp4"],
        },
      ],
    },
  });

  assert.equal(opened.length, 1);
  assert.equal(opened[0].url, "");
  assert.deepEqual(replaced, ["https://media.redgifs.com/Clip.mp4"]);
  assert.equal(closed, false);
});
