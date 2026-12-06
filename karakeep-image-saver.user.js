// ==UserScript==
// @name         Karakeep: save images
// @namespace    karakeep.image-saver
// @version      0.12.1
// @license      AGPL-3.0-or-later
// @description  Save images from supported sites to Karakeep or local folders with one click.
// @homepageURL  https://github.com/Kritical-Dev/karakeep-image-saver
// @supportURL   https://github.com/Kritical-Dev/karakeep-image-saver/issues
// @updateURL    https://raw.githubusercontent.com/Kritical-Dev/karakeep-image-saver/main/karakeep-image-saver.user.js
// @downloadURL  https://raw.githubusercontent.com/Kritical-Dev/karakeep-image-saver/main/karakeep-image-saver.user.js
// @run-at       document-idle
// @noframes
// @match        https://*.pinterest.ca/*
// @match        https://*.pinterest.co.uk/*
// @match        https://*.pinterest.com.au/*
// @match        https://*.pinterest.com/*
// @match        https://*.pinterest.de/*
// @match        https://*.pinterest.fr/*
// @match        https://*.twitter.com/*
// @match        https://*.x.com/*
// @match        https://instagram.com/*
// @match        https://m.instagram.com/*
// @match        https://new.reddit.com/*
// @match        https://old.reddit.com/*
// @match        https://reddit.com/*
// @match        https://sh.reddit.com/*
// @match        https://twitter.com/*
// @match        https://www.instagram.com/*
// @match        https://www.reddit.com/*
// @match        https://x.com/*
// @include      /^https:\/\/(www\.)?pinterest\.[a-z]{2,3}(\.[a-z]{2})?\//
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_xmlhttpRequest
// @grant        GM_download
// @connect      *
// ==/UserScript==
//
// GENERATED FILE — edit src/ and run `node build.mjs`.
"use strict";

(() => {
  // src/core/naming.js
  var MAX_TITLE_LENGTH = 200;
  var NOISE_TITLES = /* @__PURE__ */ new Set([
    "image",
    "images",
    "photo",
    "photos",
    "picture",
    "pictures",
    "saved",
    "untitled"
  ]);
  var MEDIA_EXTENSIONS = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/gif": ".gif",
    "image/webp": ".webp",
    "video/mp4": ".mp4"
  };
  function cleanTitle(raw, pluginClean) {
    if (!raw) return "";
    let title = String(raw).replace(/\s+/g, " ").replace(/[\p{Cc}\p{Cf}]+/gu, "").trim();
    if (typeof pluginClean === "function") {
      title = String(pluginClean(title) ?? "").replace(/\s+/g, " ").trim();
    }
    title = title.replace(/^(?:image of|photo of|picture of)\s*:?\s*/i, "");
    return title.slice(0, MAX_TITLE_LENGTH).trim();
  }
  function pickTitle(candidates, fallbackPrefix, optionsOrNow) {
    const options = optionsOrNow instanceof Date ? { now: optionsOrNow } : optionsOrNow ?? {};
    const extraNoise = Array.isArray(options.noiseTitles) ? new Set(options.noiseTitles.map((entry) => String(entry).toLowerCase())) : null;
    for (const candidate of candidates) {
      const title = cleanTitle(candidate, options.cleanTitle);
      const lower = title.toLowerCase();
      if (title.length >= 3 && !NOISE_TITLES.has(lower) && !extraNoise?.has(lower)) {
        return title;
      }
    }
    return `${fallbackPrefix} image ${formatTimestamp(options.now || /* @__PURE__ */ new Date())}`;
  }
  function slugify(title, maxLength) {
    return String(title).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, maxLength || 80).replace(/-$/, "");
  }
  function extensionForContentType(contentType) {
    return MEDIA_EXTENSIONS[contentType] || ".jpg";
  }
  function disambiguateTitles(titles) {
    if (titles.length <= 1) return titles;
    const counts = /* @__PURE__ */ new Map();
    for (const title of titles) {
      counts.set(title, (counts.get(title) || 0) + 1);
    }
    const seen = /* @__PURE__ */ new Map();
    return titles.map((title) => {
      const total = counts.get(title) || 1;
      if (total <= 1) return title;
      const index = (seen.get(title) || 0) + 1;
      seen.set(title, index);
      return `${title} (${index}/${total})`;
    });
  }
  function buildFileName(title, contentType, fallbackBase = "image") {
    const raw = String(title ?? "");
    const indexMatch = /\s*\((\d+)\/(\d+)\)\s*$/.exec(raw);
    const suffix = indexMatch ? `-${indexMatch[1]}-of-${indexMatch[2]}` : "";
    const baseTitle = indexMatch ? raw.slice(0, indexMatch.index) : raw;
    const maxBase = Math.max(1, 80 - suffix.length);
    const baseSlug = slugify(baseTitle, maxBase) || fallbackBase;
    return `${baseSlug}${suffix}${extensionForContentType(contentType)}`;
  }
  function formatTimestamp(date) {
    const pad = (value) => String(value).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }
  function formatIsoDate(date = /* @__PURE__ */ new Date()) {
    const pad = (value) => String(value).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }
  function cleanTokenSegment(raw, maxLength = 64) {
    if (raw === void 0 || raw === null) return "";
    return String(raw).replace(/\s+/g, " ").replace(/[\p{Cc}\p{Cf}]+/gu, "").replace(/[<>:"|?*\\/]+/g, " ").replace(/\s+/g, " ").trim().replace(/^\.+|\.+$/g, "").slice(0, maxLength).trim();
  }
  function renderPathTemplate(template, context = {}, { allowSlashes = false, maxLength = 80 } = {}) {
    if (typeof template !== "string" || !template.trim()) return "";
    const collection = cleanTokenSegment(context.collection);
    const author = cleanTokenSegment(context.author);
    const values = {
      site: slugify(context.site || "", 32),
      collection,
      subreddit: collection,
      board: collection,
      author,
      username: author,
      date: cleanTokenSegment(context.date || formatIsoDate(), 20),
      id: cleanTokenSegment(context.id, 48),
      title: slugify(context.title || "", 60),
      index: typeof context.index === "number" && context.index > 0 ? String(context.index) : ""
    };
    const replaced = template.replace(/\{([a-z_]+)\}/gi, (_match, rawKey) => {
      const key = String(rawKey).toLowerCase();
      return Object.hasOwn(values, key) ? values[key] : "";
    });
    if (allowSlashes) {
      return replaced.replace(/\\/g, "/").split("/").map(
        (segment) => segment.replace(/[<>:"|?*\p{Cc}\p{Cf}]+/gu, "").replace(/\s+/g, " ").replace(/^[-_\s.]+|[-_\s.]+$/g, "").slice(0, 64)
      ).filter(
        (segment) => segment.length > 0 && segment !== "." && segment !== ".."
      ).join("/");
    }
    return replaced.replace(/[<>:"|?*\\/\p{Cc}\p{Cf}]+/gu, "-").replace(/\s+/g, "-").replace(/-{2,}/g, "-").replace(/_{2,}/g, "_").replace(/^[-_.]+|[-_.]+$/g, "").slice(0, maxLength).replace(/[-_.]+$/, "");
  }
  function buildAutoTags(meta) {
    if (!meta || typeof meta !== "object") return [];
    const raw = [meta.site, meta.collection, meta.author];
    const seen = /* @__PURE__ */ new Set();
    const tags = [];
    for (const entry of raw) {
      if (typeof entry !== "string") continue;
      const cleaned = entry.replace(/\s+/g, " ").replace(/[\p{Cc}\p{Cf}]+/gu, "").replace(/^[@#]+/, "").trim().slice(0, 40);
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      tags.push(cleaned);
      if (tags.length >= 6) break;
    }
    return tags;
  }

  // src/plugins/instagram-media.js
  var INSTAGRAM_HOST = /^(?:(?:www|m)\.)?instagram\.com$/i;
  var FBCDN_MEDIA_HOST = /^(?:scontent|video|instagram)(?:[.-][a-z0-9-]+)*\.fbcdn\.net$/i;
  var SHORTCODE_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  var SHORTCODE_PATTERN = /^[A-Za-z0-9_-]{1,39}$/;
  var POST_PATH = /^\/(?:([A-Za-z0-9._]+)\/)?(p|reel|reels|tv)\/([A-Za-z0-9_-]+)/;
  var STORY_PATH = /^\/stories\/([A-Za-z0-9._]+)(?:\/(\d+))?\/?$/;
  var HIGHLIGHT_PATH = /^\/stories\/highlights\/(\d+)/;
  var METADATA_INFO_PATH = /^\/api\/v1\/media\/\d+\/info\/$/;
  var DEFAULT_IG_APP_ID = "936619743392459";
  var INFO_API_TIMEOUT_MS = 15e3;
  var MAX_INFO_CACHE = 100;
  var MAX_FIBER_HOPS = 80;
  var MAX_WALK_DEPTH = 14;
  var MAX_VISITED_OBJECTS = 800;
  var MAX_ARRAY_LENGTH = 200;
  var MAX_HOOK_NODES = 24;
  var MAX_SCRIPTS_TO_SCAN = 120;
  var MAX_SCRIPT_CHARS = 2e6;
  var PRIORITY_KEYS = /* @__PURE__ */ new Set([
    "video_versions",
    "image_versions2",
    "carousel_media",
    "candidates",
    "video_url",
    "display_url",
    "media",
    "items",
    "node",
    "edges",
    "reels_media",
    "post",
    "item",
    "data",
    "props",
    "value"
  ]);
  var SKIP_KEYS = /* @__PURE__ */ new Set([
    "children",
    "_owner",
    "_store",
    "_debugOwner",
    "_debugSource",
    "stateNode",
    "return",
    "alternate",
    "sibling",
    "child",
    "ref",
    "baseQueue",
    "queue",
    "deps",
    "user",
    "owner",
    "caption",
    "comments",
    "likers"
  ]);
  var mediaInfoCache = /* @__PURE__ */ new Map();
  var inFlightInfoRequests = /* @__PURE__ */ new Map();
  function isInstagramHost(hostname) {
    return typeof hostname === "string" && INSTAGRAM_HOST.test(hostname);
  }
  function isAllowedInstagramMetadataUrl(rawUrl) {
    if (typeof rawUrl !== "string" || !rawUrl) return false;
    try {
      const url = new URL(rawUrl);
      return url.protocol === "https:" && !url.username && !url.password && isInstagramHost(url.hostname) && METADATA_INFO_PATH.test(url.pathname);
    } catch {
      return false;
    }
  }
  function isInstagramMediaUrl(rawUrl) {
    if (typeof rawUrl !== "string" || !rawUrl) return false;
    try {
      const url = new URL(rawUrl);
      if (url.protocol !== "https:") return false;
      if (url.username || url.password) return false;
      const host = url.hostname.toLowerCase();
      if (host === "static.cdninstagram.com" || host === "i.cdninstagram.com") {
        return false;
      }
      if (host.endsWith(".cdninstagram.com")) {
        return host.length > ".cdninstagram.com".length;
      }
      return FBCDN_MEDIA_HOST.test(host);
    } catch {
      return false;
    }
  }
  function normalizeInstagramMediaUrl(rawUrl) {
    if (!isInstagramMediaUrl(rawUrl)) return rawUrl;
    try {
      const url = new URL(rawUrl);
      const segments = url.pathname.split("/").filter(Boolean);
      const last = segments.at(-1) || "";
      const dot = last.lastIndexOf(".");
      const stem = dot > 0 ? last.slice(0, dot) : last;
      return stem ? `ig:media/${stem}` : rawUrl;
    } catch {
      return rawUrl;
    }
  }
  function parseInstagramSrcset(srcset) {
    if (!srcset) return [];
    return String(srcset).split(",").map((part) => part.trim()).filter(Boolean).map((part) => {
      const [url, descriptor] = part.split(/\s+/);
      const width = descriptor ? /^([\d.]+)w$/i.exec(descriptor) : null;
      const density = descriptor ? /^([\d.]+)x$/i.exec(descriptor) : null;
      return {
        url,
        width: width ? Number(width[1]) : void 0,
        density: density ? Number(density[1]) : void 0
      };
    }).filter((entry) => Boolean(entry.url));
  }
  function instagramImageCandidates(imageUrl, srcset) {
    const entries = [];
    const seen = /* @__PURE__ */ new Set();
    const add = (url, rank) => {
      if (!isInstagramMediaUrl(url) || seen.has(url)) return;
      seen.add(url);
      entries.push({ url, rank: rank ?? 0 });
    };
    for (const candidate of parseInstagramSrcset(srcset)) {
      add(candidate.url, candidate.width ?? candidate.density ?? 0);
    }
    add(imageUrl, 0);
    return entries.sort((a, b) => b.rank - a.rank).map((entry) => entry.url);
  }
  function parseInstagramPostUrl(rawUrl) {
    if (typeof rawUrl !== "string" || !rawUrl) return null;
    try {
      const url = new URL(rawUrl, "https://www.instagram.com");
      if (!isInstagramHost(url.hostname)) return null;
      const highlight = HIGHLIGHT_PATH.exec(url.pathname);
      if (highlight) {
        return {
          kind: "highlight",
          handle: void 0,
          shortcode: void 0,
          mediaId: highlight[1],
          canonicalUrl: `https://www.instagram.com/stories/highlights/${highlight[1]}/`
        };
      }
      const story = STORY_PATH.exec(url.pathname);
      if (story && story[1].toLowerCase() !== "highlights") {
        const mediaId = story[2] || void 0;
        return {
          kind: "story",
          handle: story[1],
          shortcode: void 0,
          mediaId,
          canonicalUrl: mediaId ? `https://www.instagram.com/stories/${story[1]}/${mediaId}/` : `https://www.instagram.com/stories/${story[1]}/`
        };
      }
      const post = POST_PATH.exec(url.pathname);
      if (post) {
        const handle = post[1] || void 0;
        const type = post[2] === "reels" ? "reel" : post[2];
        const shortcode = post[3];
        return {
          kind: type,
          handle,
          shortcode,
          mediaId: shortcodeToMediaId(shortcode) || void 0,
          canonicalUrl: `https://www.instagram.com/${type}/${shortcode}/`
        };
      }
      return null;
    } catch {
      return null;
    }
  }
  function shortcodeToMediaId(shortcode) {
    if (typeof shortcode !== "string" || !shortcode || shortcode.length > 11 || !SHORTCODE_PATTERN.test(shortcode)) {
      return null;
    }
    let id = 0n;
    for (let i = 0; i < shortcode.length; i += 1) {
      const idx = SHORTCODE_ALPHABET.indexOf(shortcode[i]);
      if (idx === -1) return null;
      id = id * 64n + BigInt(idx);
    }
    return id > 0n ? id.toString() : null;
  }
  function safeIsArray(value) {
    try {
      return Array.isArray(value);
    } catch {
      return false;
    }
  }
  function safeArrayLength(arr) {
    try {
      const len = Number(arr.length);
      if (!Number.isFinite(len) || len <= 0) return 0;
      return Math.min(Math.floor(len), MAX_ARRAY_LENGTH);
    } catch {
      return 0;
    }
  }
  function isDomOrWindowObject(value) {
    try {
      if (!value || typeof value !== "object") return false;
      if (typeof value.nodeType === "number") return true;
      if (value.window === value) return true;
      return false;
    } catch {
      return true;
    }
  }
  function isReactElement(value) {
    try {
      return Boolean(
        value && typeof value === "object" && value.$$typeof != null
      );
    } catch {
      return true;
    }
  }
  function selectBestVersionUrls(versions) {
    if (!safeIsArray(versions)) return [];
    const len = safeArrayLength(versions);
    const records = [];
    for (let i = 0; i < len; i += 1) {
      try {
        const entry = versions[i];
        if (!entry || typeof entry !== "object") continue;
        const url = typeof entry.url === "string" ? entry.url : "";
        if (!isInstagramMediaUrl(url)) continue;
        const width = Number(entry.width) || 0;
        const height = Number(entry.height) || 0;
        const area = width > 0 && height > 0 ? width * height : width || height;
        records.push({ url, area, order: i });
      } catch {
      }
    }
    records.sort((a, b) => b.area - a.area || a.order - b.order);
    const seen = /* @__PURE__ */ new Set();
    const urls = [];
    for (const record of records) {
      if (seen.has(record.url)) continue;
      seen.add(record.url);
      urls.push(record.url);
    }
    return urls;
  }
  function extractMediaFromInstagramNode(node, mediaIndex) {
    if (!node || typeof node !== "object") return null;
    try {
      const carousel = node.carousel_media;
      if (safeIsArray(carousel)) {
        const len = safeArrayLength(carousel);
        if (len > 0) {
          const idx = typeof mediaIndex === "number" && mediaIndex >= 0 && mediaIndex < len ? mediaIndex : 0;
          const slide = carousel[idx];
          const extracted = extractSingleMediaItem(slide);
          if (extracted) return extracted;
        }
      }
    } catch {
    }
    return extractSingleMediaItem(node);
  }
  function extractSingleMediaItem(item) {
    if (!item || typeof item !== "object") return null;
    try {
      const videoUrls = selectBestVersionUrls(item.video_versions);
      if (videoUrls.length > 0) {
        return { type: "video", urls: videoUrls };
      }
    } catch {
    }
    try {
      const directVideo = item.video_url;
      if (typeof directVideo === "string" && isInstagramMediaUrl(directVideo)) {
        return { type: "video", urls: [directVideo] };
      }
    } catch {
    }
    try {
      const imageUrls = selectBestVersionUrls(item.image_versions2?.candidates);
      if (imageUrls.length > 0) {
        return { type: "image", urls: imageUrls };
      }
    } catch {
    }
    try {
      const displayUrl = item.display_url;
      if (typeof displayUrl === "string" && isInstagramMediaUrl(displayUrl)) {
        return { type: "image", urls: [displayUrl] };
      }
    } catch {
    }
    return null;
  }
  function normalizeInstagramMediaRecord(node) {
    if (!node || typeof node !== "object") return null;
    const carousel = [];
    try {
      const rawCarousel = node.carousel_media;
      if (safeIsArray(rawCarousel)) {
        const len = safeArrayLength(rawCarousel);
        for (let i = 0; i < len; i += 1) {
          const extracted = extractSingleMediaItem(rawCarousel[i]);
          if (extracted) carousel.push(extracted);
        }
      }
    } catch {
    }
    const single = extractSingleMediaItem(node);
    if (carousel.length === 0 && !single) return null;
    return { single, carousel };
  }
  function pickFromNormalizedRecord(record, mediaIndex) {
    if (!record) return null;
    if (record.carousel.length > 0) {
      const idx = typeof mediaIndex === "number" && mediaIndex >= 0 && mediaIndex < record.carousel.length ? mediaIndex : 0;
      return record.carousel[idx] || record.single;
    }
    return record.single;
  }
  function matchesTargetIdentity(node, { shortcode, mediaId, handle }) {
    if (!shortcode && !mediaId && !handle) return true;
    try {
      const code = typeof node.code === "string" ? node.code : "";
      if (shortcode && code && code === shortcode) return true;
      const pk = typeof node.pk === "string" || typeof node.pk === "number" ? String(node.pk) : "";
      const id = typeof node.id === "string" || typeof node.id === "number" ? String(node.id).split("_")[0] : "";
      if (mediaId && (pk === mediaId || id === mediaId)) return true;
      const username = typeof node.user?.username === "string" ? node.user.username.toLowerCase() : "";
      if (handle && !shortcode && !mediaId && username === handle.toLowerCase()) {
        return true;
      }
    } catch {
      return false;
    }
    return false;
  }
  function hasAnyIdentity(node) {
    try {
      return Boolean(
        typeof node.code === "string" || typeof node.pk === "string" || typeof node.pk === "number" || typeof node.id === "string" || typeof node.id === "number"
      );
    } catch {
      return false;
    }
  }
  function extractInstagramMediaFromObject(root, {
    shortcode,
    mediaId,
    handle,
    mediaIndex = 0,
    preferType,
    allowUnkeyedFallback = true
  } = {}) {
    if (!root || typeof root !== "object") return [];
    const visited = /* @__PURE__ */ new WeakSet();
    let count = 0;
    let fallbackUrls = [];
    function walk(node, depth) {
      if (!node || typeof node !== "object" || depth > MAX_WALK_DEPTH || count >= MAX_VISITED_OBJECTS) {
        return null;
      }
      if (isDomOrWindowObject(node)) return null;
      if (depth > 0 && isReactElement(node)) return null;
      try {
        if (visited.has(node)) return null;
        visited.add(node);
      } catch {
        return null;
      }
      count += 1;
      if (safeIsArray(node)) {
        const len = safeArrayLength(node);
        for (let i = 0; i < len && count < MAX_VISITED_OBJECTS; i += 1) {
          let item;
          try {
            item = node[i];
          } catch {
            continue;
          }
          if (item && typeof item === "object") {
            const hit = walk(item, depth + 1);
            if (hit) return hit;
          }
        }
        return null;
      }
      if (handle && !shortcode && !mediaId) {
        try {
          const username = typeof node.user?.username === "string" ? node.user.username.toLowerCase() : "";
          if (username === handle.toLowerCase() && safeIsArray(node.items)) {
            const len = safeArrayLength(node.items);
            const idx = mediaIndex >= 0 && mediaIndex < len ? mediaIndex : 0;
            const storyItem = extractSingleMediaItem(node.items[idx]);
            if (storyItem && (!preferType || storyItem.type === preferType)) {
              return storyItem.urls;
            }
          }
        } catch {
        }
      }
      const extracted = extractMediaFromInstagramNode(node, mediaIndex);
      if (extracted && (!preferType || extracted.type === preferType)) {
        const identityMatch = matchesTargetIdentity(node, {
          shortcode,
          mediaId,
          handle
        });
        if (identityMatch) {
          return extracted.urls;
        }
        if (allowUnkeyedFallback && !hasAnyIdentity(node) && fallbackUrls.length === 0) {
          fallbackUrls = extracted.urls;
        }
      }
      let keys;
      try {
        keys = Object.keys(node);
      } catch {
        return null;
      }
      const checkKey = (key) => {
        if (SKIP_KEYS.has(key) || count >= MAX_VISITED_OBJECTS) return null;
        let value;
        try {
          value = node[key];
        } catch {
          return null;
        }
        if (value && typeof value === "object") {
          return walk(value, depth + 1);
        }
        return null;
      };
      for (const key of keys) {
        if (PRIORITY_KEYS.has(key)) {
          const hit = checkKey(key);
          if (hit) return hit;
        }
      }
      for (const key of keys) {
        if (!PRIORITY_KEYS.has(key)) {
          const hit = checkKey(key);
          if (hit) return hit;
        }
      }
      return null;
    }
    return walk(root, 0) || fallbackUrls;
  }
  function extractFromMemoizedState(state, options) {
    let cursor = state;
    for (let i = 0; i < MAX_HOOK_NODES && cursor && typeof cursor === "object"; i += 1) {
      let hasHookShape = false;
      let value;
      let next;
      try {
        hasHookShape = "memoizedState" in cursor || "next" in cursor;
        value = hasHookShape ? cursor.memoizedState : cursor;
        next = hasHookShape ? cursor.next : null;
      } catch {
        break;
      }
      if (value && typeof value === "object") {
        const urls = extractInstagramMediaFromObject(value, options);
        if (urls.length > 0) return urls;
      }
      if (!hasHookShape) break;
      cursor = next;
    }
    return [];
  }
  function extractInstagramMediaFromReactTree(element, options = {}) {
    if (!element || typeof element !== "object") return [];
    try {
      const raw = element.wrappedJSObject || element;
      const keys = Object.keys(raw);
      const propsKey = keys.find((key) => key.startsWith("__reactProps$"));
      if (propsKey) {
        try {
          const fromProps = extractInstagramMediaFromObject(
            raw[propsKey],
            options
          );
          if (fromProps.length > 0) return fromProps;
        } catch {
        }
      }
      const fiberKey = keys.find(
        (key) => key.startsWith("__reactFiber$") || key.startsWith("__reactInternalInstance$")
      );
      if (!fiberKey) return [];
      let cursor;
      try {
        cursor = raw[fiberKey];
      } catch {
        return [];
      }
      for (let hop = 0; hop < MAX_FIBER_HOPS && cursor; hop += 1) {
        let memoizedProps;
        let pendingProps;
        let memoizedState;
        try {
          memoizedProps = cursor.memoizedProps;
          pendingProps = cursor.pendingProps;
          memoizedState = cursor.memoizedState;
        } catch {
          break;
        }
        const fromMemoized = extractInstagramMediaFromObject(
          memoizedProps,
          options
        );
        if (fromMemoized.length > 0) return fromMemoized;
        if (pendingProps && pendingProps !== memoizedProps) {
          const fromPending = extractInstagramMediaFromObject(
            pendingProps,
            options
          );
          if (fromPending.length > 0) return fromPending;
        }
        if (memoizedState && typeof memoizedState === "object") {
          const fromState = extractFromMemoizedState(memoizedState, options);
          if (fromState.length > 0) return fromState;
        }
        try {
          cursor = cursor.return;
        } catch {
          break;
        }
      }
    } catch {
      return [];
    }
    return [];
  }
  function extractInstagramMediaFromScripts(scripts, { shortcode, mediaId, handle, mediaIndex = 0, preferType } = {}) {
    if (!scripts || !shortcode && !mediaId && !handle) return [];
    const list = Array.from(scripts).slice(0, MAX_SCRIPTS_TO_SCAN);
    for (const script of list) {
      try {
        const type = (script?.getAttribute?.("type") || script?.type || "").trim().toLowerCase();
        if (type && type !== "application/json") continue;
        const raw = script?.textContent || script?.text || "";
        if (!raw || raw.length > MAX_SCRIPT_CHARS) continue;
        const matchesHint = shortcode && raw.includes(`"${shortcode}"`) || mediaId && raw.includes(mediaId) || handle && !shortcode && !mediaId && raw.includes(`"${handle}"`);
        if (!matchesHint) continue;
        if (!raw.includes("video_versions") && !raw.includes("image_versions2") && !raw.includes("video_url") && !raw.includes("carousel_media")) {
          continue;
        }
        const parsed = JSON.parse(raw);
        const urls = extractInstagramMediaFromObject(parsed, {
          shortcode,
          mediaId,
          handle,
          mediaIndex,
          preferType,
          allowUnkeyedFallback: false
        });
        if (urls.length > 0) return urls;
      } catch {
      }
    }
    return [];
  }
  function extractAppIdFromScripts(scripts) {
    if (!scripts) return DEFAULT_IG_APP_ID;
    const list = Array.from(scripts).slice(0, MAX_SCRIPTS_TO_SCAN);
    for (const script of list) {
      const raw = script?.textContent || script?.text || "";
      if (!raw || raw.length > MAX_SCRIPT_CHARS) continue;
      const match = /"X-IG-App-ID"\s*:\s*"(\d+)"/.exec(raw);
      if (match) return match[1];
    }
    return DEFAULT_IG_APP_ID;
  }
  async function fetchInstagramMediaInfo(mediaId, {
    mediaIndex = 0,
    preferType,
    fetchImpl = typeof fetch === "function" ? fetch : null,
    origin = typeof location !== "undefined" ? location.origin : "",
    scripts = typeof document !== "undefined" ? document.scripts : []
  } = {}) {
    if (typeof mediaId !== "string" || !/^\d+$/.test(mediaId)) return [];
    if (!fetchImpl) return [];
    let requestUrl;
    try {
      const parsedOrigin = new URL(origin);
      requestUrl = `${parsedOrigin.origin}/api/v1/media/${encodeURIComponent(mediaId)}/info/`;
    } catch {
      return [];
    }
    if (!isAllowedInstagramMetadataUrl(requestUrl)) return [];
    let record = mediaInfoCache.get(mediaId);
    if (!record) {
      let pending = inFlightInfoRequests.get(mediaId);
      if (!pending) {
        const appId = extractAppIdFromScripts(scripts);
        pending = (async () => {
          const controller = typeof AbortController === "function" ? new AbortController() : null;
          const timer = controller && typeof setTimeout === "function" ? setTimeout(() => controller.abort(), INFO_API_TIMEOUT_MS) : void 0;
          try {
            const response = await fetchImpl(requestUrl, {
              method: "GET",
              credentials: "same-origin",
              headers: {
                Accept: "application/json",
                "X-IG-App-ID": appId,
                "X-Requested-With": "XMLHttpRequest"
              },
              signal: controller?.signal
            });
            if (!response?.ok) return null;
            const payload = await response.json();
            const rawItem = Array.isArray(payload?.items) ? payload.items[0] : null;
            const normalized = normalizeInstagramMediaRecord(rawItem);
            if (!normalized) return null;
            mediaInfoCache.delete(mediaId);
            mediaInfoCache.set(mediaId, normalized);
            if (mediaInfoCache.size > MAX_INFO_CACHE) {
              const oldestKey = mediaInfoCache.keys().next().value;
              mediaInfoCache.delete(oldestKey);
            }
            return normalized;
          } catch {
            return null;
          } finally {
            if (timer !== void 0 && typeof clearTimeout === "function") {
              clearTimeout(timer);
            }
            inFlightInfoRequests.delete(mediaId);
          }
        })();
        inFlightInfoRequests.set(mediaId, pending);
      }
      record = await pending;
    }
    const extracted = pickFromNormalizedRecord(record, mediaIndex);
    if (!extracted) return [];
    if (preferType && extracted.type !== preferType) return [];
    return extracted.urls;
  }

  // src/plugins/instagram.js
  var DEFAULT_INSTAGRAM_LIST_NAME = "Instagram";
  var DEFAULT_INSTAGRAM_LIST_ICON = "\u{1F4F7}";
  var NATIVE_SAVE_DEDUPE_MS = 3e3;
  var MIN_MEDIA_DIMENSION = 150;
  var LIKE_PATH_SELECTOR = 'path[d^="M16.792 3.904"]';
  var COMMENT_PATH_SELECTOR = 'path[d="M20.656 17.008a9.993 9.993 0 1 0-3.59 3.615L22 22Z"]';
  var SAVE_OUTLINE_POLYGON = 'polygon[points="20 21 12 13.44 4 21 4 3 20 3 20 21"]';
  var ACTION_ICON_SELECTOR = [
    'svg[aria-label="Like"]',
    'svg[aria-label="Unlike"]',
    'svg[aria-label="Comment"]',
    'svg[aria-label="Share"]',
    'svg[aria-label="Share Post"]',
    'svg[aria-label="Save"]',
    'svg[aria-label="Remove"]',
    LIKE_PATH_SELECTOR,
    COMMENT_PATH_SELECTOR,
    SAVE_OUTLINE_POLYGON
  ].join(", ");
  var STORY_CONTROL_SELECTOR = [
    'svg[aria-label="Menu"]',
    'svg[aria-label="More options"]',
    'svg[aria-label="Pause"]',
    'svg[aria-label="Play"]',
    'svg[aria-label="Audio is muted"]',
    'svg[aria-label="Toggle audio"]',
    "svg circle"
  ].join(", ");
  var POST_LINK_SELECTOR = 'a[href*="/p/"], a[href*="/reel/"], a[href*="/reels/"], a[href*="/tv/"]';
  var AVATAR_ALT_PATTERN = /\b(?:profile picture|avatar)\s*$/i;
  var SAVE_LABEL_PATTERN = /^save(?:\s+post)?$/i;
  var REMOVE_SAVE_LABEL_PATTERN = /^(?:remove|unsave)\b/i;
  function textOf(element) {
    return element?.textContent?.trim() || void 0;
  }
  function cleanInstagramTitle(raw) {
    if (!raw) return "";
    return String(raw).replace(/\s*[•|·-]\s*Instagram\s*$/i, "").replace(/^.+?\s+on\s+Instagram\s*:\s*/i, "").replace(/^[""](.+)[""]$/, "$1").trim();
  }
  function isEligibleInstagramImage(img) {
    if (!img || typeof img !== "object") return false;
    const src = img.currentSrc || img.src || "";
    if (!isInstagramMediaUrl(src)) return false;
    if (img.closest?.("header") || img.closest?.("nav")) return false;
    const alt = (img.alt || img.getAttribute?.("alt") || "").trim();
    if (alt && AVATAR_ALT_PATTERN.test(alt)) return false;
    const rect = typeof img.getBoundingClientRect === "function" ? img.getBoundingClientRect() : null;
    const width = Math.max(rect?.width || 0, img.naturalWidth || 0);
    const height = Math.max(rect?.height || 0, img.naturalHeight || 0);
    if ((width > 0 || height > 0) && width < MIN_MEDIA_DIMENSION && height < MIN_MEDIA_DIMENSION) {
      return false;
    }
    return true;
  }
  function getButtonCount(container) {
    if (!container || typeof container.querySelectorAll !== "function") return 0;
    return container.querySelectorAll('button, [role="button"]').length;
  }
  function unwrapGridActionRow(section, icon) {
    try {
      if (typeof getComputedStyle === "function" && getComputedStyle(section).display === "grid") {
        for (const child of section.children || []) {
          if (child.contains?.(icon) && getButtonCount(child) >= 2) {
            return child;
          }
        }
      }
    } catch {
    }
    return section;
  }
  function findCompactActionContainer(icon, scope, maxSteps = 8) {
    if (!icon) return null;
    const section = icon.closest?.("section");
    if (section && section !== scope && scope.contains?.(section) && !section.querySelector?.("video") && getButtonCount(section) >= 2) {
      return unwrapGridActionRow(section, icon);
    }
    let cursor = icon.parentElement;
    for (let step = 0; step < maxSteps && cursor && cursor !== scope; step += 1) {
      if (cursor.querySelector?.("video")) break;
      if (getButtonCount(cursor) >= 2) {
        return cursor;
      }
      cursor = cursor.parentElement;
    }
    return null;
  }
  function findEnclosingReelItem(actionBar, main) {
    let cursor = actionBar?.parentElement;
    for (let step = 0; step < 8 && cursor && cursor !== main; step += 1) {
      if (cursor.querySelector?.("video")) {
        return cursor;
      }
      cursor = cursor.parentElement;
    }
    return null;
  }
  function findPostActionBar(scope) {
    if (!scope || typeof scope.querySelector !== "function") return null;
    const icon = scope.querySelector(ACTION_ICON_SELECTOR);
    if (!icon) return null;
    return findCompactActionContainer(icon, scope, 8);
  }
  function findStoryActionBar(section) {
    if (!section || typeof section.querySelector !== "function") return null;
    const icon = section.querySelector(STORY_CONTROL_SELECTOR);
    if (!icon) return null;
    return findCompactActionContainer(icon, section, 6);
  }
  function sampleActionIconColor(actionBar) {
    try {
      const ref = actionBar.querySelector("svg") || actionBar.querySelector("button");
      if (ref && typeof getComputedStyle === "function") {
        return getComputedStyle(ref).color || void 0;
      }
    } catch {
    }
    return void 0;
  }
  function findScopePermalink(scope, { allowLocationFallback = false } = {}) {
    if (scope && typeof scope.querySelectorAll === "function") {
      for (const time of scope.querySelectorAll("time")) {
        const link = time.closest?.("a[href]");
        if (!link) continue;
        const parsed = parseInstagramPostUrl(
          link.getAttribute?.("href") || link.href
        );
        if (parsed) return parsed;
      }
      for (const link of scope.querySelectorAll(POST_LINK_SELECTOR)) {
        const parsed = parseInstagramPostUrl(
          link.getAttribute?.("href") || link.href
        );
        if (parsed) return parsed;
      }
    }
    if (allowLocationFallback && typeof location !== "undefined") {
      return parseInstagramPostUrl(location.href);
    }
    return null;
  }
  function findScopeHandle(scope, permalink) {
    if (permalink?.handle) return permalink.handle;
    if (!scope || typeof scope.querySelectorAll !== "function") return void 0;
    const header = scope.querySelector?.("header");
    const links = header?.querySelectorAll?.("a[href]") || [];
    for (const link of links) {
      const href = (link.getAttribute?.("href") || "").trim();
      const match = /^\/([A-Za-z0-9._]+)\/?$/.exec(href);
      if (!match) continue;
      const candidate = match[1].toLowerCase();
      if (candidate === "explore" || candidate === "reels" || candidate === "stories" || candidate === "direct") {
        continue;
      }
      return match[1];
    }
    return void 0;
  }
  function getScopeTitle(scope, imgAlt, permalink) {
    const handle = findScopeHandle(scope, permalink);
    const idPart = permalink?.shortcode || permalink?.mediaId || "";
    const fallbackHandleTitle = handle && idPart ? `@${handle} ${idPart}` : handle ? `@${handle}` : idPart;
    const pageTitle = typeof document !== "undefined" ? document.title : "";
    return pickTitle(
      [
        imgAlt,
        textOf(scope?.querySelector?.("h1")),
        fallbackHandleTitle || void 0,
        pageTitle
      ],
      "Instagram",
      { cleanTitle: cleanInstagramTitle, noiseTitles: instagram.noiseTitles }
    );
  }
  function getActiveDotIndex(dots) {
    const nodes = Array.from(dots || []);
    if (nodes.length < 2) return -1;
    for (let i = 0; i < nodes.length; i += 1) {
      const ariaCurrent = nodes[i]?.getAttribute?.("aria-current") || nodes[i]?.ariaCurrent || "";
      if (ariaCurrent === "step" || ariaCurrent === "true") {
        return i;
      }
    }
    const counts = nodes.map((node) => node?.classList?.length ?? 0);
    const minCount = Math.min(...counts);
    const activeIndices = [];
    for (let i = 0; i < counts.length; i += 1) {
      if (counts[i] === minCount + 1) activeIndices.push(i);
    }
    return activeIndices.length === 1 ? activeIndices[0] : -1;
  }
  function findMediaSlides(scope) {
    if (!scope || typeof scope.querySelectorAll !== "function") return [];
    const slides = [];
    for (const li of scope.querySelectorAll("ul li")) {
      const hasVideo = Boolean(li.querySelector?.("video"));
      const hasImage = Array.from(li.querySelectorAll?.("img") || []).some(
        isEligibleInstagramImage
      );
      if (hasVideo || hasImage) {
        slides.push(li);
      }
    }
    return slides;
  }
  function pickVisibleSlide(slides, scope) {
    if (slides.length === 0) return null;
    if (slides.length === 1) {
      return { node: slides[0], visibleIndex: 0, hasLayout: false };
    }
    const scopeRect = typeof scope?.getBoundingClientRect === "function" ? scope.getBoundingClientRect() : null;
    if (!scopeRect || scopeRect.width <= 0) {
      return { node: slides[0], visibleIndex: 0, hasLayout: false };
    }
    let bestSlide = slides[0];
    let bestIndex = 0;
    let bestOverlap = -1;
    let hasLayout = false;
    for (let i = 0; i < slides.length; i += 1) {
      const rect = typeof slides[i].getBoundingClientRect === "function" ? slides[i].getBoundingClientRect() : null;
      if (!rect || rect.width <= 0 || rect.height <= 0) continue;
      hasLayout = true;
      const overlap = Math.min(rect.right, scopeRect.right) - Math.max(rect.left, scopeRect.left);
      if (overlap > bestOverlap) {
        bestOverlap = overlap;
        bestSlide = slides[i];
        bestIndex = i;
      }
    }
    return { node: bestSlide, visibleIndex: bestIndex, hasLayout };
  }
  function detectActiveSlide(scope, { useUrlIndex = false } = {}) {
    const slides = findMediaSlides(scope);
    if (slides.length === 0) {
      return { slideNode: scope, mediaIndex: 0, isCarousel: false };
    }
    let mediaIndex = -1;
    if (useUrlIndex && typeof location !== "undefined" && location.search) {
      const rawIdx = new URLSearchParams(location.search).get("img_index");
      const parsedIdx = Number.parseInt(rawIdx || "", 10);
      if (Number.isFinite(parsedIdx) && parsedIdx >= 1) {
        mediaIndex = parsedIdx - 1;
      }
    }
    if (mediaIndex < 0 && typeof scope.querySelector === "function") {
      const currentDot = scope.querySelector(
        '[aria-current="step"], [aria-current="true"]'
      );
      if (currentDot?.parentElement?.children) {
        mediaIndex = getActiveDotIndex(currentDot.parentElement.children);
      }
    }
    const visible = pickVisibleSlide(slides, scope);
    if (mediaIndex < 0) {
      mediaIndex = visible?.visibleIndex ?? 0;
    }
    const slideNode = visible?.hasLayout ? visible.node : slides[mediaIndex] || slides[0];
    return {
      slideNode,
      mediaIndex,
      isCarousel: slides.length > 1 || mediaIndex > 0
    };
  }
  function findPrimaryImage(scope) {
    if (!scope || typeof scope.querySelectorAll !== "function") return null;
    let best = null;
    let bestArea = -1;
    for (const img of scope.querySelectorAll("img")) {
      if (!isEligibleInstagramImage(img)) continue;
      const rect = typeof img.getBoundingClientRect === "function" ? img.getBoundingClientRect() : null;
      const area = Math.max(rect?.width || 0, img.naturalWidth || 0) * Math.max(rect?.height || 0, img.naturalHeight || 0);
      if (area > bestArea) {
        bestArea = area;
        best = img;
      }
    }
    return best;
  }
  function collectDirectVideoUrls(scope) {
    if (!scope || typeof scope.querySelectorAll !== "function") return [];
    const urls = [];
    const seen = /* @__PURE__ */ new Set();
    const add = (url) => {
      if (isInstagramMediaUrl(url) && !seen.has(url)) {
        seen.add(url);
        urls.push(url);
      }
    };
    for (const video of scope.querySelectorAll("video")) {
      add(video.currentSrc);
      add(video.src);
      add(video.getAttribute?.("src"));
      for (const source of video.querySelectorAll?.("source") || []) {
        add(source.src);
        add(source.getAttribute?.("src"));
      }
    }
    return urls;
  }
  function deriveFallbackVideoId(video, directUrls) {
    const candidates = [
      ...directUrls,
      video?.getAttribute?.("poster"),
      video?.poster
    ];
    for (const raw of candidates) {
      if (typeof raw !== "string" || !raw) continue;
      try {
        const segments = new URL(raw).pathname.split("/").filter(Boolean);
        const last = segments.at(-1);
        if (last) return `url:${last}`;
      } catch {
      }
    }
    return null;
  }
  function extractIsoDateFromScope(scope) {
    const raw = scope?.querySelector?.("time[datetime]")?.getAttribute?.("datetime") || "";
    return /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10) : void 0;
  }
  function buildSlideMediaItem(scope, slideNode, mediaIndex, { isCarousel, permalink, sourceUrl, allowVideos, meta }) {
    const video = slideNode.querySelector?.("video");
    if (video && allowVideos) {
      const directUrls = collectDirectVideoUrls(slideNode);
      const baseId = permalink?.shortcode || permalink?.mediaId || deriveFallbackVideoId(video, directUrls) || (permalink?.kind === "story" && permalink.handle ? `story:${permalink.handle}` : null);
      if (!baseId) return null;
      const key = isCarousel || mediaIndex > 0 ? `ig:video/${baseId}_${mediaIndex}` : `ig:video/${baseId}`;
      const title = getScopeTitle(scope, void 0, permalink);
      return {
        type: "video",
        key,
        candidates: directUrls,
        resolveCandidates: async () => {
          const freshDirect = collectDirectVideoUrls(slideNode);
          if (freshDirect.length > 0) return freshDirect;
          const lookup = {
            shortcode: permalink?.shortcode,
            mediaId: permalink?.mediaId,
            handle: permalink?.kind === "story" ? permalink.handle : void 0,
            mediaIndex,
            preferType: "video"
          };
          for (const node of [video, slideNode, scope]) {
            if (!node) continue;
            const fromReact = extractInstagramMediaFromReactTree(node, lookup);
            if (fromReact.length > 0) return fromReact;
          }
          if (typeof document !== "undefined" && document.scripts) {
            const fromScripts = extractInstagramMediaFromScripts(
              document.scripts,
              lookup
            );
            if (fromScripts.length > 0) return fromScripts;
          }
          if (permalink?.mediaId) {
            const fromApi = await fetchInstagramMediaInfo(permalink.mediaId, {
              mediaIndex,
              preferType: "video"
            });
            if (fromApi.length > 0) return fromApi;
          }
          return [];
        },
        title,
        sourceUrl,
        meta
      };
    }
    const img = findPrimaryImage(slideNode);
    if (!img) return null;
    const src = img.currentSrc || img.src || "";
    const candidates = instagramImageCandidates(
      src,
      img.getAttribute?.("srcset") || img.srcset
    );
    if (candidates.length === 0) return null;
    return {
      type: "image",
      key: normalizeInstagramMediaUrl(src),
      candidates,
      title: getScopeTitle(scope, img.alt, permalink),
      sourceUrl,
      meta
    };
  }
  function collectScopeMediaItems(scope, { allowVideos = true, allowLocationFallback = false, allSlides = false } = {}) {
    const permalink = findScopePermalink(scope, { allowLocationFallback });
    const sourceUrl = permalink?.canonicalUrl || (typeof location !== "undefined" ? location.href : "");
    const handle = findScopeHandle(scope, permalink);
    const meta = {
      site: "instagram",
      collection: handle,
      author: handle,
      id: permalink?.shortcode || permalink?.mediaId,
      date: extractIsoDateFromScope(scope)
    };
    if (allSlides) {
      const slides = findMediaSlides(scope);
      if (slides.length > 1) {
        const seen = /* @__PURE__ */ new Set();
        const items = [];
        for (let i = 0; i < slides.length; i += 1) {
          const item = buildSlideMediaItem(scope, slides[i], i, {
            isCarousel: true,
            permalink,
            sourceUrl,
            allowVideos,
            meta
          });
          if (!item || seen.has(item.key)) continue;
          seen.add(item.key);
          items.push(item);
        }
        if (items.length > 0) return items;
      }
    }
    const { slideNode, mediaIndex, isCarousel } = detectActiveSlide(scope, {
      useUrlIndex: allowLocationFallback
    });
    const single = buildSlideMediaItem(scope, slideNode, mediaIndex, {
      isCarousel,
      permalink,
      sourceUrl,
      allowVideos,
      meta
    });
    return single ? [single] : [];
  }
  function collectScopeImages(scope, { allowLocationFallback = false } = {}) {
    const { slideNode } = detectActiveSlide(scope, {
      useUrlIndex: allowLocationFallback
    });
    const img = findPrimaryImage(slideNode);
    return img ? [img] : [];
  }
  function isNativeSaveClick(target) {
    const button = target.closest?.('button, [role="button"]');
    if (!button) return null;
    if ((button.getAttribute?.("type") || "").toLowerCase() === "submit") {
      return null;
    }
    const svg = button.querySelector?.("svg");
    if (!svg) return null;
    const aria = (button.getAttribute?.("aria-label") || "").trim();
    if (REMOVE_SAVE_LABEL_PATTERN.test(aria)) return null;
    if (SAVE_LABEL_PATTERN.test(aria)) return button;
    const svgAria = (svg.getAttribute?.("aria-label") || "").trim();
    if (REMOVE_SAVE_LABEL_PATTERN.test(svgAria)) return null;
    if (SAVE_LABEL_PATTERN.test(svgAria)) return button;
    const polygon = svg.querySelector?.(SAVE_OUTLINE_POLYGON);
    if (polygon) {
      const fill = (polygon.getAttribute?.("fill") || "").toLowerCase();
      if (!fill || fill === "none") return button;
    }
    return null;
  }
  var instagram = {
    id: "instagram",
    label: "Instagram",
    description: "Add a save button to Instagram posts, reels, and stories (photos to Karakeep or local folder; videos/reels always save locally).",
    defaultListName: DEFAULT_INSTAGRAM_LIST_NAME,
    defaultListIcon: DEFAULT_INSTAGRAM_LIST_ICON,
    nativeSaveSyncLabel: `Also save post photos to Karakeep list "Instagram" when clicking Instagram's Save button`,
    pageMatches: [
      "https://www.instagram.com/*",
      "https://instagram.com/*",
      "https://m.instagram.com/*"
    ],
    imageHosts: ["https://*.cdninstagram.com/*", "https://*.fbcdn.net/*"],
    matchesHost(hostname) {
      return isInstagramHost(hostname);
    },
    isAllowedImageUrl(mediaUrl) {
      return isInstagramMediaUrl(mediaUrl);
    },
    isAllowedMetadataUrl(url) {
      return isAllowedInstagramMetadataUrl(url);
    },
    isEligibleImage(img) {
      return isEligibleInstagramImage(img);
    },
    findInlineTargets(root, options = {}) {
      const targets = [];
      const seenContainers = /* @__PURE__ */ new Set();
      const pathname = typeof location !== "undefined" ? location.pathname || "" : "";
      const addTarget = (scope, actionBar, { allowLocationFallback = false, colorOverride, variant = "ghost" } = {}) => {
        if (!actionBar || seenContainers.has(actionBar)) return;
        const items = collectScopeMediaItems(scope, {
          ...options,
          allowLocationFallback
        });
        if (items.length === 0) return;
        seenContainers.add(actionBar);
        targets.push({
          container: actionBar,
          getImages: () => collectScopeImages(scope, { allowLocationFallback }),
          getMediaItems: (opts) => collectScopeMediaItems(scope, {
            ...opts ?? options,
            allowLocationFallback
          }),
          color: colorOverride || sampleActionIconColor(actionBar),
          variant
        });
      };
      if (pathname.startsWith("/stories/")) {
        for (const section of root.querySelectorAll("section")) {
          try {
            if (!section.querySelector?.("video, img")) continue;
            const actionBar = findStoryActionBar(section);
            addTarget(section, actionBar, {
              allowLocationFallback: true,
              colorOverride: "#ffffff"
            });
          } catch (error) {
            console.warn("[karakeep] skipped Instagram story during scan", error);
          }
        }
      }
      for (const dialog of root.querySelectorAll('div[role="dialog"]')) {
        try {
          const scope = dialog.querySelector("article") || dialog;
          const actionBar = findPostActionBar(scope);
          addTarget(scope, actionBar, { allowLocationFallback: true });
        } catch (error) {
          console.warn("[karakeep] skipped Instagram dialog during scan", error);
        }
      }
      for (const article of root.querySelectorAll("article")) {
        try {
          const actionBar = findPostActionBar(article);
          const allowLocationFallback = Boolean(
            parseInstagramPostUrl(
              typeof location !== "undefined" ? location.href : ""
            )
          );
          addTarget(article, actionBar, { allowLocationFallback });
        } catch (error) {
          console.warn("[karakeep] skipped Instagram article during scan", error);
        }
      }
      if (pathname.startsWith("/reels/")) {
        const main = root.querySelector?.('main[role="main"], main');
        if (main && typeof main.querySelectorAll === "function") {
          for (const icon of main.querySelectorAll(ACTION_ICON_SELECTOR)) {
            try {
              const actionBar = findCompactActionContainer(icon, main, 8);
              if (!actionBar || seenContainers.has(actionBar)) continue;
              const reelScope = findEnclosingReelItem(actionBar, main) || main;
              addTarget(reelScope, actionBar, { allowLocationFallback: true });
            } catch (error) {
              console.warn(
                "[karakeep] skipped Instagram reel during scan",
                error
              );
            }
          }
        }
      }
      if (/^\/(?:[^/]+\/)?(?:p|reel|tv)\//.test(pathname) && targets.length === 0) {
        const main = root.querySelector?.('main[role="main"], main');
        if (main) {
          try {
            const actionBar = findPostActionBar(main);
            addTarget(main, actionBar, { allowLocationFallback: true });
          } catch (error) {
            console.warn("[karakeep] skipped Instagram main during scan", error);
          }
        }
      }
      return targets;
    },
    getTitleCandidates(img) {
      const scope = img.closest?.("article") || img.closest?.('div[role="dialog"]') || img.closest?.('main[role="main"]');
      const permalink = findScopePermalink(scope, {
        allowLocationFallback: true
      });
      const handle = findScopeHandle(scope, permalink);
      const idPart = permalink?.shortcode || permalink?.mediaId || "";
      const fallbackHandleTitle = handle && idPart ? `@${handle} ${idPart}` : handle ? `@${handle}` : idPart;
      return [
        img.alt,
        textOf(scope?.querySelector?.("h1")),
        fallbackHandleTitle || void 0,
        typeof document !== "undefined" ? document.title : void 0
      ];
    },
    getSourcePageUrl(img) {
      const scope = img.closest?.("article") || img.closest?.('div[role="dialog"]') || img.closest?.('main[role="main"]');
      const permalink = findScopePermalink(scope, {
        allowLocationFallback: true
      });
      if (permalink?.canonicalUrl) return permalink.canonicalUrl;
      return typeof location !== "undefined" ? location.href : "";
    },
    getImageCandidates(img) {
      return instagramImageCandidates(
        img.currentSrc || img.src || "",
        img.getAttribute?.("srcset") || img.srcset
      );
    },
    getImageKey(imageUrl) {
      return normalizeInstagramMediaUrl(imageUrl);
    },
    noiseTitles: [
      "instagram",
      "photo",
      "image",
      "video",
      "reel",
      "reels",
      "story",
      "stories",
      "post"
    ],
    cleanTitle(raw) {
      return cleanInstagramTitle(raw);
    },
    observeNativeSave(onNativeSave) {
      const recentSaves = /* @__PURE__ */ new Map();
      const onClick = (event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
          return;
        }
        const target = event.target;
        if (!target || target.nodeType !== 1) return;
        if (target.closest?.("[data-karakeep-inline]")) return;
        const saveBtn = isNativeSaveClick(target);
        if (!saveBtn) return;
        const scope = saveBtn.closest("article") || saveBtn.closest('div[role="dialog"]') || saveBtn.closest('main[role="main"]');
        if (!scope) return;
        const allowLocationFallback = Boolean(
          parseInstagramPostUrl(
            typeof location !== "undefined" ? location.href : ""
          )
        );
        const images = collectScopeImages(scope, { allowLocationFallback });
        if (images.length === 0) return;
        const dedupeKey = images.map(
          (img) => normalizeInstagramMediaUrl(img.currentSrc || img.src || "")
        ).filter(Boolean).sort().join("|");
        if (!dedupeKey) return;
        const now = Date.now();
        const prev = recentSaves.get(dedupeKey);
        if (prev && now - prev < NATIVE_SAVE_DEDUPE_MS) return;
        recentSaves.set(dedupeKey, now);
        if (recentSaves.size > 40) {
          for (const [key, ts] of recentSaves) {
            if (now - ts >= NATIVE_SAVE_DEDUPE_MS) recentSaves.delete(key);
          }
        }
        onNativeSave({
          images,
          listName: DEFAULT_INSTAGRAM_LIST_NAME,
          icon: DEFAULT_INSTAGRAM_LIST_ICON
        });
      };
      document.addEventListener("click", onClick, true);
      return () => {
        document.removeEventListener("click", onClick, true);
      };
    }
  };

  // src/core/targeting.js
  var MIN_IMAGE_SIZE = 120;
  function containsPoint(element, x2, y) {
    const rect = element.getBoundingClientRect();
    return x2 >= rect.left && x2 <= rect.right && y >= rect.top && y <= rect.bottom;
  }
  function isImageElement(element) {
    if (!element) return false;
    if (typeof HTMLImageElement !== "undefined") {
      return element instanceof HTMLImageElement;
    }
    return element.tagName === "IMG";
  }
  function isDomElement(element) {
    if (!element) return false;
    if (typeof Element !== "undefined") {
      return element instanceof Element;
    }
    return typeof element.closest === "function";
  }
  function findImageAt(x2, y, ownHost, elementsFromPoint = (px, py) => document.elementsFromPoint(px, py)) {
    const elements = elementsFromPoint(x2, y);
    for (const element of elements) {
      if (element === ownHost) continue;
      if (isImageElement(element)) return element;
    }
    for (const element of elements.slice(0, 8)) {
      if (!isDomElement(element) || element === ownHost) continue;
      const scope = element.closest("a, picture, figure, [role='link']");
      if (!scope) continue;
      for (const img of scope.querySelectorAll("img")) {
        if (containsPoint(img, x2, y)) return img;
      }
    }
    return null;
  }
  function isLargeEnough(img, rect) {
    const width = Math.max(rect.width, img.naturalWidth || 0);
    const height = Math.max(rect.height, img.naturalHeight || 0);
    return width >= MIN_IMAGE_SIZE && height >= MIN_IMAGE_SIZE;
  }
  function isHttpsUrl(rawUrl) {
    if (typeof rawUrl !== "string" || !rawUrl) return false;
    try {
      return new URL(rawUrl).protocol === "https:";
    } catch {
      return false;
    }
  }
  function buildImageCandidates(img, plugin) {
    const isAllowed = (url) => {
      if (!isHttpsUrl(url)) return false;
      if (typeof plugin.isAllowedImageUrl === "function") {
        return Boolean(plugin.isAllowedImageUrl(url));
      }
      return true;
    };
    const current = img.currentSrc || img.src;
    const raw = plugin.getImageCandidates?.(img) ?? [];
    const candidates = [];
    const seen = /* @__PURE__ */ new Set();
    for (const url of [...raw, current]) {
      if (!isAllowed(url) || seen.has(url)) continue;
      seen.add(url);
      candidates.push(url);
    }
    return candidates;
  }

  // src/plugins/pinterest.js
  var PIN_CONTAINER = '[data-test-id="pin"], [data-test-id="pinWrapper"], [data-grid-item]';
  var PIN_LINK = 'a[href*="/pin/"]';
  var PIN_ACTION_BAR = '[data-test-id="pin-action-bar"], [data-test-id="pinrep-action-bar"]';
  var PIN_ACTION_BUTTON = [
    '[data-test-id="more-options-button"]',
    '[data-test-id="pinrep-share-button"]',
    '[data-test-id="visual-search-button"]',
    'button[aria-label="More options"]',
    'button[aria-label*="Share"]',
    '[data-test-id="PinBetterSaveButton"]',
    '[data-test-id="save-button"]'
  ].join(", ");
  var CLOSEUP_CONTAINER = '[data-test-id="closeup-body"], [data-test-id="closeup-brick-grid"], [data-test-id="pin-closeup-card"]';
  var CLOSEUP_ACTION_BAR = '[data-test-id="closeup-action-bar"]';
  var NATIVE_SAVE_BUTTON = [
    '[data-test-id="PinBetterSaveButton"]',
    '[data-test-id="save-button"]',
    '[data-test-id="pin-save-button"]',
    '[data-test-id="closeup-save-button"]',
    '[data-test-id="board-dropdown-save-button"]'
  ].join(", ");
  var BOARD_DROPDOWN_TRIGGER = [
    '[data-test-id="PinBetterSaveDropdown"]',
    '[data-test-id="board-dropdown-select-button"]',
    '[data-test-id="best-board-picker-button"]',
    '[data-test-id="board-picker-button"]',
    '[aria-label*="Select a board"]'
  ].join(", ");
  var BOARD_NAME_SOURCE = [
    '[data-test-id="board-selection-item-selected"]',
    BOARD_DROPDOWN_TRIGGER,
    '[data-test-id="board-dropdown-save-button"]',
    '[aria-label^="Save to "]'
  ].join(", ");
  var BOARD_ROW_SUBCONTROL = /^board-row-(?:save-button-container|save-button|save|title|subtitle|icon|image|thumbnail|lock|secret)$/i;
  var BOARD_PICKER_LISTITEM = [
    '[data-test-id="board-picker-row"]',
    '[data-test-id="boardWithoutSection"]',
    '[data-test-id="boardWithSection"]',
    '[data-test-id="board-picker-flyout"] [role="listitem"]',
    '[data-test-id="board-picker"] [role="listitem"]',
    '[data-test-id="board-picker"] [role="option"]',
    '[data-test-id="board-dropdown-popover"] [role="listitem"]',
    '[data-test-id="board-dropdown-popover"] [role="option"]'
  ].join(", ");
  var CREATE_BOARD_TRIGGER = '[data-test-id="create-board"], [data-test-id="create-board-button"]';
  var CREATE_BOARD_SUBMIT = '[data-test-id="create-board-submit-button"], [data-test-id="board-form-submit-button"]';
  var NON_BOARD_LABELS = /* @__PURE__ */ new Set([
    "save",
    "saved",
    "saving",
    "saving...",
    "saving\u2026",
    "save-button-container",
    "save button container",
    "create board",
    "quick save",
    "select a board",
    "choose a board",
    "search",
    "more options",
    "share"
  ]);
  var PENDING_PICKER_TTL_MS = 12e4;
  var NATIVE_SAVE_DEDUPE_MS2 = 3e3;
  var TOAST_WAIT_MS = 1500;
  var DEFAULT_PINTEREST_LIST_NAME = "Pinterest";
  var PINTEREST_HOST = /(^|\.)pinterest\.(?:com|co\.[a-z]{2}|com\.[a-z]{2}|[a-z]{2,3})$/i;
  function isPinimgUrl(rawUrl) {
    if (typeof rawUrl !== "string" || !rawUrl) return false;
    try {
      const url = new URL(rawUrl);
      if (url.protocol !== "https:") return false;
      if (url.username || url.password) return false;
      const host = url.hostname.toLowerCase();
      return host === "pinimg.com" || host.endsWith(".pinimg.com");
    } catch {
      return false;
    }
  }
  var PINIMG_SIZE_SEGMENT = /^(?:\d+x\d*|originals)(?:_[A-Za-z0-9]+)?$/i;
  var PINIMG_UPGRADE_SIZES = ["1200x", "736x", "474x"];
  function textOf2(element) {
    return element?.textContent?.trim() || void 0;
  }
  function cleanPinterestTitle(raw) {
    if (!raw) return "";
    return String(raw).replace(/\s*\|\s*pinterest\s*$/i, "").replace(/^this (?:pin )?(?:may )?contains?(?: an image of)?\s*:?\s*/i, "");
  }
  function normalizePinimgUrl(imageUrl) {
    try {
      const url = new URL(imageUrl);
      const segments = url.pathname.split("/").filter(Boolean);
      if (segments.length > 1 && PINIMG_SIZE_SEGMENT.test(segments[0])) {
        segments.shift();
      }
      return segments.length > 0 ? segments.join("/") : imageUrl;
    } catch {
      return imageUrl;
    }
  }
  function pinimgUrlWithSize(imageUrl, size) {
    try {
      const url = new URL(imageUrl);
      const segments = url.pathname.split("/").filter(Boolean);
      if (segments.length < 2) return void 0;
      if (!PINIMG_SIZE_SEGMENT.test(segments[0])) return void 0;
      segments[0] = size;
      const resized = new URL(url.toString());
      resized.pathname = `/${segments.join("/")}`;
      return resized.toString();
    } catch {
      return void 0;
    }
  }
  function originalPinimgUrl(imageUrl) {
    return pinimgUrlWithSize(imageUrl, "originals");
  }
  function pinimgSizeRank(imageUrl) {
    try {
      const url = new URL(imageUrl);
      const segments = url.pathname.split("/").filter(Boolean);
      if (segments.length < 2) return void 0;
      if (/^originals$/i.test(segments[0])) {
        return Number.POSITIVE_INFINITY;
      }
      const match = /^(\d+)x(\d*)(?:_[A-Za-z0-9]+)?$/i.exec(segments[0]);
      if (!match) return void 0;
      return Math.max(Number(match[1]), Number(match[2] || 0));
    } catch {
      return void 0;
    }
  }
  function parseSrcset(srcset) {
    if (!srcset) return [];
    return String(srcset).split(",").map((part) => part.trim()).filter(Boolean).map((part) => {
      const [url, descriptor] = part.split(/\s+/);
      const width = descriptor ? /^([\d.]+)w$/i.exec(descriptor) : null;
      const density = descriptor ? /^([\d.]+)x$/i.exec(descriptor) : null;
      return {
        url,
        width: width ? Number(width[1]) : void 0,
        density: density ? Number(density[1]) : void 0
      };
    }).filter((entry) => Boolean(entry.url));
  }
  function pinimgImageCandidates(imageUrl, srcset) {
    if (!isPinimgUrl(imageUrl)) return [];
    const currentRank = pinimgSizeRank(imageUrl) ?? 0;
    const entries = [];
    const seen = /* @__PURE__ */ new Set();
    const add = (url, rank) => {
      if (!isPinimgUrl(url) || seen.has(url)) return;
      seen.add(url);
      entries.push({ url, rank: rank ?? 0 });
    };
    add(originalPinimgUrl(imageUrl), Number.POSITIVE_INFINITY);
    for (const size of PINIMG_UPGRADE_SIZES) {
      const rank = Number.parseInt(size, 10);
      if (rank <= currentRank) continue;
      add(pinimgUrlWithSize(imageUrl, size), rank);
    }
    for (const candidate of parseSrcset(srcset)) {
      if (!isPinimgUrl(candidate.url)) continue;
      const rank = pinimgSizeRank(candidate.url);
      add(candidate.url, rank ?? candidate.width ?? candidate.density ?? 0);
    }
    add(imageUrl, currentRank);
    return entries.sort((a, b) => b.rank - a.rank).map((entry) => entry.url);
  }
  function findPinActionContainer(scope) {
    const bar = scope.querySelector(PIN_ACTION_BAR);
    if (bar) return bar;
    const btn = scope.querySelector(PIN_ACTION_BUTTON);
    if (!btn) return null;
    const parent = btn.parentElement;
    if (parent && parent.parentElement && parent.children?.length === 1) {
      return parent.parentElement;
    }
    return parent || null;
  }
  function cleanBoardName(raw) {
    if (typeof raw !== "string") return "";
    const cleaned = raw.replace(/\s+/g, " ").trim().replace(
      /^(?:saved to|save to|select a board(?: (?:you want )?to save to)?\s*:?|board\s*:)\s*/i,
      ""
    ).replace(/\s+(?:saved?|saving\.{0,3}|saving…)$/i, "").trim();
    if (!cleaned) return "";
    if (NON_BOARD_LABELS.has(cleaned.toLowerCase())) return "";
    return cleaned;
  }
  function mapBoardToListName(raw) {
    const boardName = cleanBoardName(raw);
    if (!boardName) return "";
    if (boardName.toLowerCase() === "profile") {
      return DEFAULT_PINTEREST_LIST_NAME;
    }
    return boardName;
  }
  function extractSavedToastBoardName(text) {
    if (typeof text !== "string" || !text) return "";
    const match = /\bsaved to\s+([^\n·•|]+)/i.exec(text);
    if (!match) return "";
    return cleanBoardName(match[1]);
  }
  function isRealBoardRowTestId(testId) {
    return typeof testId === "string" && /^board-row-.+$/i.test(testId) && !BOARD_ROW_SUBCONTROL.test(testId);
  }
  function findBoardPickerRow(target) {
    if (!target || typeof target !== "object") return null;
    for (let node = target; node; node = node.parentElement) {
      const testId = node.getAttribute?.("data-test-id") || "";
      if (isRealBoardRowTestId(testId)) {
        return node;
      }
    }
    return typeof target.closest === "function" ? target.closest(BOARD_PICKER_LISTITEM) : null;
  }
  function readTextExcludingSaveButtons(node) {
    if (!node) return "";
    if (node.nodeType === 3) return node.nodeValue || "";
    if (node.nodeType !== 1) return "";
    const testId = node.getAttribute?.("data-test-id") || "";
    if (BOARD_ROW_SUBCONTROL.test(testId) && /save/i.test(testId)) {
      return "";
    }
    const tag = node.tagName?.toUpperCase();
    if (tag === "BUTTON") {
      const label = (node.textContent || "").trim();
      if (/^(?:saved?|saving\.{0,3}|saving…)$/i.test(label)) return "";
    }
    const parts = [];
    for (const child of node.childNodes || []) {
      const piece = readTextExcludingSaveButtons(child).trim();
      if (piece) parts.push(piece);
    }
    return parts.join(" ");
  }
  function findBoardNameInScope(scope) {
    if (!scope || typeof scope.querySelectorAll !== "function") return "";
    for (const el2 of scope.querySelectorAll(BOARD_NAME_SOURCE)) {
      const fromText = cleanBoardName(el2.textContent || "");
      if (fromText) return fromText;
      const fromAria = cleanBoardName(el2.getAttribute?.("aria-label") || "");
      if (fromAria) return fromAria;
      const fromTitle = cleanBoardName(el2.getAttribute?.("title") || "");
      if (fromTitle) return fromTitle;
    }
    return "";
  }
  function extractBoardNameFromRow(row) {
    if (!row) return "";
    const testId = row.getAttribute?.("data-test-id") || "";
    if (isRealBoardRowTestId(testId)) {
      const fromTestId = cleanBoardName(testId.slice("board-row-".length));
      if (fromTestId) return fromTestId;
    }
    if (typeof row.querySelector === "function") {
      const innerBoardRow = row.querySelector?.('[data-test-id^="board-row-"]');
      const innerTestId = innerBoardRow?.getAttribute?.("data-test-id") || "";
      if (isRealBoardRowTestId(innerTestId)) {
        const fromInnerTestId = cleanBoardName(
          innerTestId.slice("board-row-".length)
        );
        if (fromInnerTestId) return fromInnerTestId;
      }
      const titleEl = row.querySelector(
        '[data-test-id="board-row-title"], [data-test-id="board-title"], [title]'
      );
      if (titleEl) {
        const fromTitleAttr = cleanBoardName(
          titleEl.getAttribute?.("title") || ""
        );
        if (fromTitleAttr) return fromTitleAttr;
        const fromTitleText = cleanBoardName(titleEl.textContent || "");
        if (fromTitleText) return fromTitleText;
      }
    }
    const fromFilteredText = cleanBoardName(readTextExcludingSaveButtons(row));
    if (fromFilteredText) return fromFilteredText;
    const fromAria = cleanBoardName(row.getAttribute?.("aria-label") || "");
    if (fromAria) return fromAria;
    return "";
  }
  function isAlreadySavedButton(btn) {
    const text = (btn.textContent || "").trim();
    if (/^saved\b/i.test(text)) return true;
    const aria = (btn.getAttribute?.("aria-label") || "").trim();
    if (/^saved\b/i.test(aria)) return true;
    return false;
  }
  function findNativeSaveButton(target) {
    if (!target || typeof target.closest !== "function") return null;
    const direct = target.closest(NATIVE_SAVE_BUTTON);
    if (direct) return direct;
    const button = target.closest("button");
    if (!button) return null;
    if (!button.closest(`${PIN_CONTAINER}, ${CLOSEUP_CONTAINER}`)) return null;
    const text = (button.textContent || "").trim();
    const aria = (button.getAttribute?.("aria-label") || "").trim();
    if (/^save$/i.test(text) || /^save$/i.test(aria)) return button;
    return null;
  }
  function findPrimaryPinImage(scope) {
    let best = null;
    let bestArea = -1;
    for (const img of scope.querySelectorAll("img")) {
      const src = img.currentSrc || img.src || "";
      if (!isPinimgUrl(src)) continue;
      const rect = typeof img.getBoundingClientRect === "function" ? img.getBoundingClientRect() : { width: 236, height: 236 };
      if (!isLargeEnough(img, rect)) continue;
      const area = Math.max(rect.width, img.naturalWidth || 0) * Math.max(rect.height, img.naturalHeight || 0);
      if (area > bestArea) {
        bestArea = area;
        best = img;
      }
    }
    return best;
  }
  var pinterest = {
    id: "pinterest",
    label: "Pinterest",
    description: "Inject a save button beside Pinterest's pin action buttons on hover and closeup views.",
    defaultListName: DEFAULT_PINTEREST_LIST_NAME,
    defaultListIcon: "\u{1F4CC}",
    nativeSaveSyncLabel: "Also save to a matching Karakeep list when clicking Pinterest's Save button",
    pageMatches: [
      "https://*.pinterest.com/*",
      "https://*.pinterest.co.uk/*",
      "https://*.pinterest.de/*",
      "https://*.pinterest.fr/*",
      "https://*.pinterest.ca/*",
      "https://*.pinterest.com.au/*"
    ],
    // Covers the remaining country domains without enumerating every TLD.
    pageIncludePatterns: [
      /^https:\/\/(www\.)?pinterest\.[a-z]{2,3}(\.[a-z]{2})?\//
    ],
    imageHosts: ["https://*.pinimg.com/*"],
    matchesHost(hostname) {
      return PINTEREST_HOST.test(hostname);
    },
    isAllowedImageUrl(imageUrl) {
      return isPinimgUrl(imageUrl);
    },
    isEligibleImage(img) {
      return isPinimgUrl(img.currentSrc || img.src || "");
    },
    findInlineTargets(root) {
      const targets = [];
      const seenContainers = /* @__PURE__ */ new Set();
      for (const bar of root.querySelectorAll(CLOSEUP_ACTION_BAR)) {
        try {
          if (seenContainers.has(bar)) continue;
          const closeupScope = bar.closest(CLOSEUP_CONTAINER) || root;
          const img = findPrimaryPinImage(closeupScope);
          if (!img) continue;
          seenContainers.add(bar);
          targets.push({
            container: bar,
            getImages: () => {
              const currentImg = findPrimaryPinImage(closeupScope);
              return currentImg ? [currentImg] : [];
            },
            variant: "pill"
          });
        } catch (error) {
          console.warn("[karakeep] skipped Pinterest closeup bar", error);
        }
      }
      for (const card of root.querySelectorAll(PIN_CONTAINER)) {
        try {
          const container = findPinActionContainer(card);
          if (!container || seenContainers.has(container)) continue;
          const img = findPrimaryPinImage(card);
          if (!img) continue;
          seenContainers.add(container);
          targets.push({
            container,
            getImages: () => {
              const currentImg = findPrimaryPinImage(card);
              return currentImg ? [currentImg] : [];
            },
            variant: "pill"
          });
        } catch (error) {
          console.warn("[karakeep] skipped Pinterest card during scan", error);
        }
      }
      return targets;
    },
    getTitleCandidates(img) {
      const container = img.closest(PIN_CONTAINER);
      const pinLink = img.closest(PIN_LINK) || container?.querySelector(PIN_LINK);
      const isPinPage = location.pathname.startsWith("/pin/");
      return [
        // Alt text is attached to the image itself, so it's the most reliable
        // name Pinterest gives us.
        img.alt,
        // The pin's own title, scoped to its card. A document-wide lookup would
        // pick up another pin's title in the grid.
        textOf2(container?.querySelector('[data-test-id="pinTitle"]')),
        isPinPage ? textOf2(document.querySelector('[data-test-id="pinTitle"]')) : void 0,
        pinLink?.getAttribute("aria-label"),
        pinLink?.getAttribute("title"),
        isPinPage ? textOf2(document.querySelector("h1")) : void 0,
        document.title
      ];
    },
    getSourcePageUrl(img) {
      const container = img.closest(PIN_CONTAINER);
      const link = img.closest(PIN_LINK) || container?.querySelector(PIN_LINK);
      if (link instanceof HTMLAnchorElement && link.href) return link.href;
      return location.href;
    },
    getImageCandidates(img) {
      return pinimgImageCandidates(
        img.currentSrc || img.src,
        img.getAttribute("srcset")
      );
    },
    getImageKey(imageUrl) {
      return normalizePinimgUrl(imageUrl);
    },
    getItemMeta(img) {
      const scope = img?.closest?.(PIN_CONTAINER) || img?.closest?.(CLOSEUP_CONTAINER) || null;
      const board = mapBoardToListName(
        findBoardNameInScope(scope) || (typeof location !== "undefined" && location.pathname.startsWith("/pin/") && typeof document !== "undefined" ? findBoardNameInScope(document) : "")
      );
      const pinHref = img?.closest?.(PIN_LINK)?.getAttribute?.("href") || scope?.querySelector?.(PIN_LINK)?.getAttribute?.("href") || (typeof location !== "undefined" ? location.pathname : "");
      const pinMatch = /\/pin\/(\d+)/.exec(pinHref || "");
      return {
        site: "pinterest",
        collection: board && board !== DEFAULT_PINTEREST_LIST_NAME ? board : void 0,
        id: pinMatch ? pinMatch[1] : void 0
      };
    },
    noiseTitles: ["pin", "pinterest"],
    cleanTitle(raw) {
      return cleanPinterestTitle(raw);
    },
    observeNativeSave(onNativeSave) {
      let pendingPicker = null;
      const recentSaves = /* @__PURE__ */ new Map();
      const activeObservers = /* @__PURE__ */ new Set();
      const emitSave = (img, rawBoardName) => {
        const listName = mapBoardToListName(rawBoardName);
        if (!img || !listName) return;
        const src = img.currentSrc || img.src || "";
        if (!isPinimgUrl(src)) return;
        const dedupeKey = `${normalizePinimgUrl(src)}\0${listName.toLowerCase()}`;
        const now = Date.now();
        const prev = recentSaves.get(dedupeKey);
        if (prev && now - prev < NATIVE_SAVE_DEDUPE_MS2) return;
        recentSaves.set(dedupeKey, now);
        if (recentSaves.size > 40) {
          for (const [key, ts] of recentSaves) {
            if (now - ts >= NATIVE_SAVE_DEDUPE_MS2) recentSaves.delete(key);
          }
        }
        onNativeSave({ img, listName });
      };
      const resolvePendingImage = (scope) => {
        if (scope) {
          const direct = findPrimaryPinImage(scope);
          if (direct) return direct;
        }
        if (pendingPicker && Date.now() - pendingPicker.at < PENDING_PICKER_TTL_MS && isPinimgUrl(
          pendingPicker.img?.currentSrc || pendingPicker.img?.src || ""
        )) {
          return pendingPicker.img;
        }
        const closeup = document.querySelector(CLOSEUP_CONTAINER) || (location.pathname.startsWith("/pin/") ? document : null);
        return closeup ? findPrimaryPinImage(closeup) : null;
      };
      const watchForSavedToast = (img, scope) => {
        if (typeof MutationObserver !== "function" || !document.body) return;
        let done = false;
        const cleanup = () => {
          if (done) return;
          done = true;
          window.clearTimeout(timer);
          observer.disconnect();
          activeObservers.delete(cleanup);
        };
        const existingToasts = new Set(
          Array.from(
            document.querySelectorAll(
              '[role="alert"], [role="status"], [data-test-id*="toast"]'
            )
          ).map((node) => (node.textContent || "").trim())
        );
        const checkText = () => {
          const scopeBoard = extractSavedToastBoardName(scope?.textContent || "");
          if (scopeBoard) {
            cleanup();
            emitSave(img, scopeBoard);
            return;
          }
          for (const node of document.querySelectorAll(
            '[role="alert"], [role="status"], [data-test-id*="toast"]'
          )) {
            const text = (node.textContent || "").trim();
            if (!text || existingToasts.has(text)) continue;
            const toastBoard = extractSavedToastBoardName(text);
            if (toastBoard) {
              cleanup();
              emitSave(img, toastBoard);
              return;
            }
          }
        };
        const observer = new MutationObserver(checkText);
        observer.observe(document.body, {
          childList: true,
          subtree: true,
          characterData: true
        });
        const timer = window.setTimeout(() => {
          cleanup();
          emitSave(img, DEFAULT_PINTEREST_LIST_NAME);
        }, TOAST_WAIT_MS);
        activeObservers.add(cleanup);
      };
      const onClick = (event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
          return;
        }
        const target = event.target;
        if (!target || target.nodeType !== 1) return;
        if (target.closest?.("[data-karakeep-inline]")) return;
        const dropdownBtn = target.closest?.(BOARD_DROPDOWN_TRIGGER);
        if (dropdownBtn) {
          const scope2 = dropdownBtn.closest(PIN_CONTAINER) || dropdownBtn.closest(CLOSEUP_CONTAINER) || (location.pathname.startsWith("/pin/") ? document : null);
          const img2 = scope2 ? findPrimaryPinImage(scope2) : null;
          if (img2) {
            pendingPicker = { img: img2, at: Date.now() };
          }
          if (!findNativeSaveButton(target)) return;
        }
        const boardRow = findBoardPickerRow(target);
        if (boardRow && !target.closest?.(CREATE_BOARD_TRIGGER)) {
          const boardName2 = extractBoardNameFromRow(boardRow);
          const img2 = resolvePendingImage(boardRow.closest?.(PIN_CONTAINER));
          if (img2 && boardName2) {
            pendingPicker = null;
            emitSave(img2, boardName2);
            return;
          }
        }
        const createSubmit = target.closest?.(CREATE_BOARD_SUBMIT);
        if (createSubmit) {
          const dialog = createSubmit.closest('[role="dialog"], form');
          const input = dialog?.querySelector(
            'input[name="boardName"], input#boardEditName, input[type="text"], input:not([type])'
          );
          const boardName2 = cleanBoardName(input?.value || "");
          const img2 = resolvePendingImage(null);
          if (img2 && boardName2) {
            pendingPicker = null;
            emitSave(img2, boardName2);
            return;
          }
        }
        const saveBtn = findNativeSaveButton(target);
        if (!saveBtn || isAlreadySavedButton(saveBtn)) return;
        const scope = saveBtn.closest(PIN_CONTAINER) || saveBtn.closest(CLOSEUP_CONTAINER) || (location.pathname.startsWith("/pin/") ? document : null);
        const img = scope ? findPrimaryPinImage(scope) : null;
        if (!img) return;
        const boardName = findBoardNameInScope(scope) || (scope !== document && location.pathname.startsWith("/pin/") ? findBoardNameInScope(document) : "");
        if (boardName) {
          emitSave(img, boardName);
        } else {
          watchForSavedToast(img, scope);
        }
      };
      document.addEventListener("click", onClick, true);
      return () => {
        document.removeEventListener("click", onClick, true);
        for (const cleanup of activeObservers) cleanup();
        activeObservers.clear();
      };
    }
  };

  // src/plugins/reddit-media.js
  var REDDIT_HOST = /^(?:(?:www|old|new|sh|np|m)\.)?reddit\.com$/i;
  var REDGIFS_MEDIA_HOST = /^(?:media|files|thumbs\d*)\.redgifs\.com$/i;
  var ALLOWED_MEDIA_HOSTS = /* @__PURE__ */ new Set([
    "i.redd.it",
    "preview.redd.it",
    "v.redd.it",
    "packaged-media.redd.it"
  ]);
  var COMMENTS_PATH = /^\/(?:r\/([A-Za-z0-9_]+)\/|u(?:ser)?\/([A-Za-z0-9_-]+)\/)?comments\/([a-z0-9]+)/i;
  var METADATA_JSON_PATH = /^\/comments\/[a-z0-9]+\/\.json$/i;
  var REDGIFS_GIF_API_PATH = /^\/v2\/gifs\/[a-z0-9]+$/i;
  var REDGIFS_ID_PATTERN = /^[a-z0-9]+$/i;
  var SIMPLE_MEDIA_FILENAME = /^\/([A-Za-z0-9_-]+\.(?:jpe?g|png|gif|webp))$/i;
  var POST_API_TIMEOUT_MS = 15e3;
  var MAX_POST_CACHE = 100;
  var REDGIFS_TOKEN_TTL_MS = 20 * 6e4;
  var REDGIFS_MEDIA_TTL_MS = 10 * 6e4;
  var postMediaCache = /* @__PURE__ */ new Map();
  var inFlightPostRequests = /* @__PURE__ */ new Map();
  var redgifsMediaCache = /* @__PURE__ */ new Map();
  var cachedRedgifsToken = null;
  var inFlightRedgifsToken = null;
  function isRedditHost(hostname) {
    return typeof hostname === "string" && REDDIT_HOST.test(hostname);
  }
  function isRedgifsVideoUrl(rawUrl) {
    if (typeof rawUrl !== "string" || !rawUrl) return false;
    try {
      const url = new URL(rawUrl);
      if (url.protocol !== "https:") return false;
      if (url.username || url.password) return false;
      if (!REDGIFS_MEDIA_HOST.test(url.hostname)) return false;
      const pathname = url.pathname.toLowerCase();
      return pathname.endsWith(".mp4") || pathname.endsWith(".webm");
    } catch {
      return false;
    }
  }
  function isRedditMediaUrl(rawUrl) {
    if (typeof rawUrl !== "string" || !rawUrl) return false;
    if (isRedgifsVideoUrl(rawUrl)) return true;
    try {
      const url = new URL(rawUrl);
      if (url.protocol !== "https:") return false;
      if (url.username || url.password) return false;
      return ALLOWED_MEDIA_HOSTS.has(url.hostname.toLowerCase());
    } catch {
      return false;
    }
  }
  function isRedditVideoUrl(rawUrl) {
    if (isRedgifsVideoUrl(rawUrl)) return true;
    if (!isRedditMediaUrl(rawUrl)) return false;
    try {
      const url = new URL(rawUrl);
      const host = url.hostname.toLowerCase();
      const pathname = url.pathname.toLowerCase();
      if (pathname.endsWith(".m3u8") || pathname.endsWith(".mpd")) return false;
      if (host === "v.redd.it" || host === "packaged-media.redd.it") {
        return pathname.endsWith(".mp4") || pathname.includes("/m2-res_");
      }
      const format = (url.searchParams.get("format") || "").toLowerCase();
      return pathname.endsWith(".mp4") || format === "mp4";
    } catch {
      return false;
    }
  }
  function isAllowedRedditMetadataUrl(rawUrl) {
    if (typeof rawUrl !== "string" || !rawUrl) return false;
    try {
      const url = new URL(rawUrl);
      if (url.protocol !== "https:" || url.username || url.password) {
        return false;
      }
      const host = url.hostname.toLowerCase();
      if (isRedditHost(host)) {
        return METADATA_JSON_PATH.test(url.pathname);
      }
      if (host === "api.redgifs.com") {
        return url.pathname === "/v2/auth/temporary" || REDGIFS_GIF_API_PATH.test(url.pathname);
      }
      return false;
    } catch {
      return false;
    }
  }
  function extractRedgifsId(raw) {
    if (typeof raw !== "string" || !raw) return null;
    const match = /https?:\/\/(?:[a-z0-9-]+\.)?redgifs\.com\/(?:watch|ifr)\/([a-z0-9]+)/i.exec(
      raw
    );
    if (!match) return null;
    const id = match[1].toLowerCase();
    return REDGIFS_ID_PATTERN.test(id) ? id : null;
  }
  function extractRedgifsMp4Urls(payload) {
    const urlsObj = payload?.gif?.urls;
    if (!urlsObj || typeof urlsObj !== "object") return [];
    const urls = [];
    const seen = /* @__PURE__ */ new Set();
    for (const key of ["hd", "sd"]) {
      const candidate = urlsObj[key];
      if (typeof candidate === "string" && isRedgifsVideoUrl(candidate) && !seen.has(candidate)) {
        seen.add(candidate);
        urls.push(candidate);
      }
    }
    return urls;
  }
  async function getRedgifsGuestToken(fetchJson, { forceRefresh = false } = {}) {
    const now = Date.now();
    if (!forceRefresh && cachedRedgifsToken && now < cachedRedgifsToken.expiresAt) {
      return cachedRedgifsToken.value;
    }
    if (!forceRefresh && inFlightRedgifsToken) {
      return inFlightRedgifsToken;
    }
    const pending = (async () => {
      const data = await fetchJson("https://api.redgifs.com/v2/auth/temporary", {
        headers: { Accept: "application/json" }
      });
      const token = typeof data?.token === "string" ? data.token.trim() : "";
      if (!token) {
        throw new Error("Missing RedGIFs temporary token");
      }
      cachedRedgifsToken = {
        value: token,
        expiresAt: Date.now() + REDGIFS_TOKEN_TTL_MS
      };
      return token;
    })();
    inFlightRedgifsToken = pending;
    try {
      return await pending;
    } finally {
      if (inFlightRedgifsToken === pending) {
        inFlightRedgifsToken = null;
      }
    }
  }
  async function fetchRedgifsMp4Urls(rawId, fetchJson) {
    if (typeof rawId !== "string" || typeof fetchJson !== "function") return [];
    const id = rawId.trim().toLowerCase();
    if (!REDGIFS_ID_PATTERN.test(id)) return [];
    const cached = redgifsMediaCache.get(id);
    if (cached && Date.now() < cached.expiresAt) {
      return cached.urls;
    }
    const gifUrl = `https://api.redgifs.com/v2/gifs/${encodeURIComponent(id)}`;
    const queryWithToken = async (token) => fetchJson(gifUrl, {
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`
      }
    });
    let payload;
    try {
      const token = await getRedgifsGuestToken(fetchJson);
      payload = await queryWithToken(token);
    } catch (error) {
      if (error?.status === 401 || error?.status === 403) {
        const freshToken = await getRedgifsGuestToken(fetchJson, {
          forceRefresh: true
        });
        payload = await queryWithToken(freshToken);
      } else {
        throw error;
      }
    }
    const urls = extractRedgifsMp4Urls(payload);
    if (urls.length > 0) {
      redgifsMediaCache.delete(id);
      redgifsMediaCache.set(id, {
        urls,
        expiresAt: Date.now() + REDGIFS_MEDIA_TTL_MS
      });
      if (redgifsMediaCache.size > MAX_POST_CACHE) {
        const oldest = redgifsMediaCache.keys().next().value;
        redgifsMediaCache.delete(oldest);
      }
    }
    return urls;
  }
  function normalizeRedditMediaUrl(rawUrl) {
    if (!isRedditMediaUrl(rawUrl)) return rawUrl;
    try {
      const url = new URL(rawUrl);
      const host = url.hostname.toLowerCase();
      const segments = url.pathname.split("/").filter(Boolean);
      if (host === "v.redd.it" && segments[0]) {
        return `reddit:video/${segments[0]}`;
      }
      const last = segments.at(-1) || "";
      const dot = last.lastIndexOf(".");
      const rawStem = dot > 0 ? last.slice(0, dot) : last;
      if (!rawStem) return rawUrl;
      const v0Match = /-v0-([A-Za-z0-9]+)$/i.exec(rawStem);
      const stem = v0Match ? v0Match[1] : rawStem;
      return isRedditVideoUrl(rawUrl) ? `reddit:video/${stem}` : `reddit:media/${stem}`;
    } catch {
      return rawUrl;
    }
  }
  function upgradePreviewToIReddIt(rawUrl) {
    if (!isRedditMediaUrl(rawUrl)) return void 0;
    try {
      const url = new URL(rawUrl);
      if (url.hostname.toLowerCase() !== "preview.redd.it") return void 0;
      if ((url.searchParams.get("format") || "").toLowerCase() === "mp4") {
        return void 0;
      }
      const match = SIMPLE_MEDIA_FILENAME.exec(url.pathname);
      if (!match) return void 0;
      const filename = match[1];
      const v0Match = /-v0-([A-Za-z0-9]+\.(?:jpe?g|png|gif|webp))$/i.exec(
        filename
      );
      const targetName = v0Match ? v0Match[1] : filename;
      return `https://i.redd.it/${targetName}`;
    } catch {
      return void 0;
    }
  }
  function parseRedditSrcset(srcset) {
    if (!srcset) return [];
    return String(srcset).split(",").map((part) => part.trim()).filter(Boolean).map((part) => {
      const [url, descriptor] = part.split(/\s+/);
      const width = descriptor ? /^([\d.]+)w$/i.exec(descriptor) : null;
      const density = descriptor ? /^([\d.]+)x$/i.exec(descriptor) : null;
      return {
        url,
        width: width ? Number(width[1]) : void 0,
        density: density ? Number(density[1]) : void 0
      };
    }).filter((entry) => Boolean(entry.url));
  }
  function redditImageCandidates(imageUrl, srcset, extraUrls = []) {
    const entries = [];
    const seen = /* @__PURE__ */ new Set();
    const add = (url, rank) => {
      if (!isRedditMediaUrl(url) || isRedditVideoUrl(url) || seen.has(url)) {
        return;
      }
      seen.add(url);
      entries.push({ url, rank: rank ?? 0 });
    };
    for (const extra of extraUrls) {
      if (!isRedditMediaUrl(extra)) continue;
      const host = new URL(extra).hostname.toLowerCase();
      add(extra, host === "i.redd.it" ? Number.POSITIVE_INFINITY : 1e4);
      const upgraded = upgradePreviewToIReddIt(extra);
      if (upgraded) add(upgraded, Number.POSITIVE_INFINITY);
    }
    const upgradedFromMain = upgradePreviewToIReddIt(imageUrl);
    if (upgradedFromMain) {
      add(upgradedFromMain, Number.POSITIVE_INFINITY);
    }
    for (const candidate of parseRedditSrcset(srcset)) {
      const upgraded = upgradePreviewToIReddIt(candidate.url);
      if (upgraded) add(upgraded, Number.POSITIVE_INFINITY);
      add(candidate.url, candidate.width ?? candidate.density ?? 0);
    }
    if (isRedditMediaUrl(imageUrl)) {
      const host = new URL(imageUrl).hostname.toLowerCase();
      add(imageUrl, host === "i.redd.it" ? Number.POSITIVE_INFINITY : 0);
    }
    return entries.sort((a, b) => b.rank - a.rank).map((entry) => entry.url);
  }
  function parseRedditPostUrl(rawUrl) {
    if (typeof rawUrl !== "string" || !rawUrl) return null;
    try {
      const url = new URL(rawUrl, "https://www.reddit.com");
      if (!isRedditHost(url.hostname)) return null;
      const match = COMMENTS_PATH.exec(url.pathname);
      if (!match) return null;
      const subreddit = match[1] || void 0;
      const user = match[2] || void 0;
      const postId = match[3].toLowerCase();
      const canonicalUrl = subreddit ? `https://www.reddit.com/r/${subreddit}/comments/${postId}/` : user ? `https://www.reddit.com/user/${user}/comments/${postId}/` : `https://www.reddit.com/comments/${postId}/`;
      return {
        postId,
        subreddit,
        user,
        canonicalUrl
      };
    } catch {
      return null;
    }
  }
  function extractPackagedMp4Urls(rawJson) {
    if (typeof rawJson !== "string" || !rawJson) return [];
    let parsed;
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      return [];
    }
    const permutations = parsed?.playbackMp4s?.permutations;
    if (!Array.isArray(permutations)) return [];
    const records = [];
    for (let i = 0; i < permutations.length; i += 1) {
      const source = permutations[i]?.source;
      const url = typeof source?.url === "string" ? source.url : "";
      if (!isRedditVideoUrl(url)) continue;
      const width = Number(source?.dimensions?.width) || 0;
      const height = Number(source?.dimensions?.height) || 0;
      records.push({ url, area: width * height, order: i });
    }
    records.sort((a, b) => b.area - a.area || a.order - b.order);
    const seen = /* @__PURE__ */ new Set();
    const urls = [];
    for (const rec of records) {
      if (seen.has(rec.url)) continue;
      seen.add(rec.url);
      urls.push(rec.url);
    }
    return urls;
  }
  function extractMediaFromRedditPostJson(postData) {
    if (!postData || typeof postData !== "object") return null;
    const source = Array.isArray(postData.crosspost_parent_list) && postData.crosspost_parent_list[0] && typeof postData.crosspost_parent_list[0] === "object" ? postData.crosspost_parent_list[0] : postData;
    const videoUrls = [];
    const addVideo = (raw) => {
      if (typeof raw !== "string" || !raw) return;
      const unescaped = raw.replace(/&amp;/g, "&");
      if (isRedditVideoUrl(unescaped) && !videoUrls.includes(unescaped)) {
        videoUrls.push(unescaped);
      }
    };
    const redditVideo = source.secure_media?.reddit_video || source.media?.reddit_video;
    addVideo(redditVideo?.fallback_url);
    addVideo(source.preview?.reddit_video_preview?.fallback_url);
    if (videoUrls.length > 0) {
      return { type: "video", urls: videoUrls };
    }
    const oembedHtml = source.secure_media?.oembed?.html || source.media?.oembed?.html || "";
    const oembedProvider = source.secure_media?.oembed?.provider_name || source.media?.oembed?.provider_name || "";
    const domainLower = String(source.domain || "").toLowerCase();
    if (domainLower === "redgifs.com" || domainLower.endsWith(".redgifs.com") || oembedProvider === "RedGIFs") {
      const redgifsId = extractRedgifsId(oembedHtml) || extractRedgifsId(source.url_overridden_by_dest || source.url || "");
      if (redgifsId) {
        return { type: "redgifs", redgifsId };
      }
    }
    if (source.is_gallery && source.media_metadata && Array.isArray(source.gallery_data?.items)) {
      const items = [];
      for (const entry of source.gallery_data.items) {
        const meta = source.media_metadata?.[entry?.media_id]?.s;
        const rawUrl = meta?.u || meta?.gif || "";
        if (!rawUrl) continue;
        const unescaped = String(rawUrl).replace(/&amp;/g, "&");
        const candidates = redditImageCandidates(unescaped);
        if (candidates.length > 0) {
          items.push({
            mediaId: String(entry.media_id),
            candidates
          });
        }
      }
      if (items.length > 0) {
        return { type: "gallery", items };
      }
    }
    const directUrl = typeof source.url_overridden_by_dest === "string" ? source.url_overridden_by_dest : typeof source.url === "string" ? source.url : "";
    if (directUrl) {
      const unescaped = directUrl.replace(/&amp;/g, "&");
      if (isRedditVideoUrl(unescaped)) {
        return { type: "video", urls: [unescaped] };
      }
      const imageCandidates = redditImageCandidates(unescaped);
      if (imageCandidates.length > 0) {
        return { type: "image", urls: imageCandidates };
      }
    }
    return null;
  }
  async function fetchRedditPostMedia(postId, {
    fetchImpl = typeof fetch === "function" ? fetch : null,
    origin = typeof location !== "undefined" ? location.origin : ""
  } = {}) {
    if (typeof postId !== "string" || !fetchImpl) return null;
    const cleanId = postId.trim().replace(/^t3_/i, "").toLowerCase();
    if (!/^[a-z0-9]+$/.test(cleanId)) return null;
    let requestUrl;
    try {
      const parsedOrigin = new URL(origin);
      requestUrl = `${parsedOrigin.origin}/comments/${encodeURIComponent(cleanId)}/.json?raw_json=1`;
    } catch {
      return null;
    }
    if (!isAllowedRedditMetadataUrl(requestUrl)) return null;
    if (postMediaCache.has(cleanId)) {
      return postMediaCache.get(cleanId);
    }
    let pending = inFlightPostRequests.get(cleanId);
    if (!pending) {
      pending = (async () => {
        const controller = typeof AbortController === "function" ? new AbortController() : null;
        const timer = controller && typeof setTimeout === "function" ? setTimeout(() => controller.abort(), POST_API_TIMEOUT_MS) : void 0;
        try {
          const response = await fetchImpl(requestUrl, {
            method: "GET",
            credentials: "same-origin",
            headers: { Accept: "application/json" },
            signal: controller?.signal
          });
          const contentType = response?.headers?.get?.("content-type") || "";
          if (!response?.ok || contentType && !contentType.includes("json")) {
            return null;
          }
          const json = await response.json();
          const postData = json?.[0]?.data?.children?.[0]?.data;
          const normalized = extractMediaFromRedditPostJson(postData);
          if (!normalized) return null;
          postMediaCache.delete(cleanId);
          postMediaCache.set(cleanId, normalized);
          if (postMediaCache.size > MAX_POST_CACHE) {
            const oldest = postMediaCache.keys().next().value;
            postMediaCache.delete(oldest);
          }
          return normalized;
        } catch {
          return null;
        } finally {
          if (timer !== void 0 && typeof clearTimeout === "function") {
            clearTimeout(timer);
          }
          inFlightPostRequests.delete(cleanId);
        }
      })();
      inFlightPostRequests.set(cleanId, pending);
    }
    return pending;
  }

  // src/plugins/reddit.js
  var DEFAULT_REDDIT_LIST_NAME = "Reddit";
  var DEFAULT_REDDIT_LIST_ICON = "\u{1F916}";
  var NATIVE_SAVE_DEDUPE_MS3 = 3e3;
  var MIN_MEDIA_DIMENSION2 = 150;
  var SHREDDIT_PLAYER_SELECTOR = "shreddit-player-2, shreddit-player-static-hlsjs, shreddit-player";
  var SHREDDIT_ACTION_ROW_SELECTOR = [
    '[data-testid="action-row"]',
    ".shreddit-post-action-row",
    '[slot="action-row"]',
    "shreddit-post-share-button",
    'a[data-post-click-location="comments-button"]',
    'button[data-post-click-location="comments-button"]',
    '[name="comments-action-button"]',
    'span[data-post-click-location="vote"]',
    "award-button"
  ].join(", ");
  var AVATAR_ALT_PATTERN2 = /\b(?:avatar|icon|snoovatar)\s*$/i;
  var SAVE_MENU_LABEL = /^save(?:\s+post)?$/i;
  var UNSAVE_MENU_LABEL = /^(?:unsave|remove\s+from\s+saved)\b/i;
  function textOf3(element) {
    return element?.textContent?.trim() || void 0;
  }
  function cleanRedditTitle(raw) {
    if (!raw) return "";
    return String(raw).replace(/\s*[-|•]\s*Reddit\s*$/i, "").replace(/\s*:\s*r\/[A-Za-z0-9_]+\s*$/i, "").trim();
  }
  function getImgUrl(img) {
    if (!img || typeof img !== "object") return "";
    return (img.currentSrc || img.src || img.getAttribute?.("data-lazy-src") || "").trim();
  }
  function getImgSrcset(img) {
    if (!img || typeof img !== "object") return "";
    return img.getAttribute?.("srcset") || img.srcset || img.getAttribute?.("data-lazy-srcset") || "";
  }
  function isEligibleRedditImage(img) {
    if (!img || typeof img !== "object") return false;
    const src = getImgUrl(img);
    if (!isRedditMediaUrl(src) || isRedditVideoUrl(src)) return false;
    const id = (img.id || img.getAttribute?.("id") || "").toLowerCase();
    if (id.includes("background") || id.includes("blur")) return false;
    const cls = typeof img.className === "string" ? img.className : "";
    if (/\b(?:post-background-image-filter|blur)\b/i.test(cls)) return false;
    const alt = (img.alt || img.getAttribute?.("alt") || "").trim();
    if (alt && AVATAR_ALT_PATTERN2.test(alt)) return false;
    const rect = typeof img.getBoundingClientRect === "function" ? img.getBoundingClientRect() : null;
    const width = Math.max(rect?.width || 0, img.naturalWidth || 0);
    const height = Math.max(rect?.height || 0, img.naturalHeight || 0);
    if ((width > 0 || height > 0) && width < MIN_MEDIA_DIMENSION2 && height < MIN_MEDIA_DIMENSION2) {
      return false;
    }
    return true;
  }
  function getShredditPostInfo(post) {
    const rawPermalink = post.getAttribute?.("permalink") || post.querySelector?.('a[slot="full-post-link"], a[href*="/comments/"]')?.getAttribute?.("href") || "";
    const parsedPermalink = parseRedditPostUrl(rawPermalink);
    const rawId = (post.getAttribute?.("id") || "").replace(/^t3_/i, "");
    const postId = parsedPermalink?.postId || (/^[a-z0-9]+$/i.test(rawId) ? rawId.toLowerCase() : void 0);
    const subreddit = (post.getAttribute?.("subreddit-prefixed-name") || "").replace(
      /^r\//i,
      ""
    ) || parsedPermalink?.subreddit || textOf3(post.querySelector?.('a[data-testid="subreddit-name"]'))?.replace(
      /^r\//i,
      ""
    ) || void 0;
    const title = (post.getAttribute?.("post-title") || "").trim() || textOf3(
      post.querySelector?.(
        'a[slot="title"], h1[slot="title"], [id^="post-title-"]'
      )
    ) || "";
    const rawAuthor = (post.getAttribute?.("author") || "").trim() || textOf3(post.querySelector?.('a[href*="/user/"]')) || "";
    const author = rawAuthor.replace(/^u\//i, "") || void 0;
    const rawDate = post.querySelector?.("time[datetime]")?.getAttribute?.("datetime") || "";
    const date = /^\d{4}-\d{2}-\d{2}/.test(rawDate) ? rawDate.slice(0, 10) : void 0;
    const contentHref = (post.getAttribute?.("content-href") || "").trim();
    const sourceUrl = parsedPermalink?.canonicalUrl || (postId ? subreddit ? `https://www.reddit.com/r/${subreddit}/comments/${postId}/` : `https://www.reddit.com/comments/${postId}/` : typeof location !== "undefined" ? location.href : "");
    return { postId, subreddit, author, date, title, contentHref, sourceUrl };
  }
  function getOldRedditPostInfo(thing) {
    const rawPermalink = thing.getAttribute?.("data-permalink") || thing.querySelector?.("a.comments")?.getAttribute?.("href") || "";
    const parsedPermalink = parseRedditPostUrl(rawPermalink);
    const rawId = (thing.getAttribute?.("data-fullname") || "").replace(
      /^t3_/i,
      ""
    );
    const postId = parsedPermalink?.postId || (/^[a-z0-9]+$/i.test(rawId) ? rawId.toLowerCase() : void 0);
    const subreddit = (thing.getAttribute?.("data-subreddit") || "").trim() || parsedPermalink?.subreddit || void 0;
    const author = (thing.getAttribute?.("data-author") || "").trim() || void 0;
    const rawDate = thing.querySelector?.("time[datetime]")?.getAttribute?.("datetime") || "";
    const date = /^\d{4}-\d{2}-\d{2}/.test(rawDate) ? rawDate.slice(0, 10) : void 0;
    const title = textOf3(thing.querySelector?.("a.title")) || "";
    const contentHref = (thing.getAttribute?.("data-url") || "").trim();
    const sourceUrl = parsedPermalink?.canonicalUrl || (postId ? subreddit ? `https://www.reddit.com/r/${subreddit}/comments/${postId}/` : `https://www.reddit.com/comments/${postId}/` : typeof location !== "undefined" ? location.href : "");
    return { postId, subreddit, author, date, title, contentHref, sourceUrl };
  }
  function buildRedditMeta(info) {
    return {
      site: "reddit",
      collection: info.subreddit,
      author: info.author,
      id: info.postId,
      date: info.date
    };
  }
  function formatPostTitle(rawTitle, { subreddit, postId }, imgAlt) {
    const fallback = subreddit && postId ? `r/${subreddit} ${postId}` : postId || (subreddit ? `r/${subreddit}` : void 0);
    const pageTitle = typeof document !== "undefined" ? document.title : "";
    return pickTitle([rawTitle, imgAlt, fallback, pageTitle], "Reddit", {
      cleanTitle: cleanRedditTitle,
      noiseTitles: reddit.noiseTitles
    });
  }
  function findActionRowInRoot(searchRoot) {
    if (!searchRoot || typeof searchRoot.querySelector !== "function") {
      return null;
    }
    const match = searchRoot.querySelector(SHREDDIT_ACTION_ROW_SELECTOR);
    if (!match) return null;
    if (match.getAttribute?.("data-testid") === "action-row" || match.getAttribute?.("slot") === "action-row" || typeof match.className === "string" && match.className.includes("action-row")) {
      return match;
    }
    const parent = match.parentElement;
    if (parent && parent.parentElement && parent.children?.length === 1) {
      return parent.parentElement;
    }
    return parent || null;
  }
  function findShredditActionBar(post) {
    const fromShadow = findActionRowInRoot(post.shadowRoot);
    if (fromShadow) return { container: fromShadow, variant: "ghost" };
    const fromLight = findActionRowInRoot(post);
    if (fromLight) return { container: fromLight, variant: "ghost" };
    const creditBar = post.querySelector?.('[slot="credit-bar"]');
    if (creditBar) return { container: creditBar, variant: "ghost" };
    return { container: post, variant: "pill" };
  }
  function sampleActionIconColor2(actionBar) {
    try {
      const ref = actionBar.querySelector?.("button svg") || actionBar.querySelector?.("button") || actionBar.querySelector?.("a");
      if (ref && typeof getComputedStyle === "function") {
        return getComputedStyle(ref).color || void 0;
      }
    } catch {
    }
    return void 0;
  }
  function collectPlayerDirectVideoUrls(player, post) {
    const urls = [];
    const seen = /* @__PURE__ */ new Set();
    const add = (url) => {
      if (isRedditVideoUrl(url) && !seen.has(url)) {
        seen.add(url);
        urls.push(url);
      }
    };
    for (const url of extractPackagedMp4Urls(
      player?.getAttribute?.("packaged-media-json") || ""
    )) {
      add(url);
    }
    add(player?.getAttribute?.("src"));
    const roots = [player || post, player?.shadowRoot].filter(Boolean);
    for (const scope of roots) {
      for (const video of scope.querySelectorAll?.("video") || []) {
        add(video.currentSrc);
        add(video.src);
        add(video.getAttribute?.("src"));
        for (const source of video.querySelectorAll?.("source") || []) {
          add(source.src);
          add(source.getAttribute?.("src"));
        }
      }
    }
    return urls;
  }
  function collectShredditGalleryImages(post) {
    const carousel = post.querySelector?.("gallery-carousel");
    if (!carousel) return [];
    const images = [];
    const seen = /* @__PURE__ */ new Set();
    const slides = carousel.querySelectorAll?.("ul li") || [];
    for (const li of slides) {
      const img = li.querySelector?.("figure img") || Array.from(li.querySelectorAll?.("img") || []).find(
        isEligibleRedditImage
      );
      if (!img || !isEligibleRedditImage(img)) continue;
      const key = normalizeRedditMediaUrl(getImgUrl(img));
      if (!key || seen.has(key)) continue;
      seen.add(key);
      images.push(img);
    }
    return images;
  }
  function findPrimaryShredditImage(post) {
    const lightboxImg = post.querySelector?.(
      "shreddit-media-lightbox-listener .lightboxed-content img"
    );
    if (lightboxImg && isEligibleRedditImage(lightboxImg)) {
      return lightboxImg;
    }
    const lightboxFallback = post.querySelector?.(
      "shreddit-media-lightbox-listener img"
    );
    if (lightboxFallback && isEligibleRedditImage(lightboxFallback)) {
      return lightboxFallback;
    }
    let best = null;
    let bestArea = -1;
    for (const img of post.querySelectorAll?.("img") || []) {
      if (!isEligibleRedditImage(img)) continue;
      const rect = typeof img.getBoundingClientRect === "function" ? img.getBoundingClientRect() : null;
      const area = Math.max(rect?.width || 0, img.naturalWidth || 0) * Math.max(rect?.height || 0, img.naturalHeight || 0);
      if (area > bestArea) {
        bestArea = area;
        best = img;
      }
    }
    return best;
  }
  function findRedgifsIdInPost(scope, contentHref) {
    const fromHref = extractRedgifsId(contentHref);
    if (fromHref) return fromHref;
    const embed = scope?.querySelector?.(
      'shreddit-embed[providername="RedGIFs"], shreddit-embed[html*="redgifs.com"]'
    );
    if (embed) {
      const fromEmbed = extractRedgifsId(embed.getAttribute?.("html") || "");
      if (fromEmbed) return fromEmbed;
    }
    const iframe = scope?.querySelector?.('iframe[src*="redgifs.com"]');
    if (iframe) {
      const fromIframe = extractRedgifsId(
        iframe.getAttribute?.("src") || iframe.src || ""
      );
      if (fromIframe) return fromIframe;
    }
    const link = scope?.querySelector?.('a[href*="redgifs.com"]');
    if (link) {
      const fromLink = extractRedgifsId(
        link.getAttribute?.("href") || link.href || ""
      );
      if (fromLink) return fromLink;
    }
    return null;
  }
  function buildRedgifsVideoItem(redgifsId, info, meta) {
    const title = formatPostTitle(info.title, info);
    return {
      type: "video",
      key: `reddit:redgifs/${redgifsId}`,
      candidates: [],
      resolveCandidates: async (fetchJson) => fetchRedgifsMp4Urls(redgifsId, fetchJson),
      title,
      sourceUrl: info.sourceUrl,
      meta
    };
  }
  function collectShredditMediaItems(post, { allowVideos = true } = {}) {
    const info = getShredditPostInfo(post);
    const meta = buildRedditMeta(info);
    const redgifsId = findRedgifsIdInPost(post, info.contentHref);
    if (redgifsId) {
      if (!allowVideos) return [];
      return [buildRedgifsVideoItem(redgifsId, info, meta)];
    }
    const player = post.querySelector?.(SHREDDIT_PLAYER_SELECTOR);
    const rawVideo = !player ? post.querySelector?.("video") : null;
    if (player || rawVideo) {
      if (!allowVideos) return [];
      const directUrls = collectPlayerDirectVideoUrls(player, post);
      const keyId = info.postId || (directUrls[0] ? normalizeRedditMediaUrl(directUrls[0]) : "");
      if (!keyId) return [];
      const key = keyId.startsWith("reddit:") ? keyId : `reddit:video/${keyId}`;
      const title = formatPostTitle(info.title, info);
      return [
        {
          type: "video",
          key,
          candidates: directUrls,
          resolveCandidates: async (fetchJson) => {
            const fresh = collectPlayerDirectVideoUrls(player, post);
            if (fresh.length > 0) return fresh;
            if (info.postId) {
              const fetched = await fetchRedditPostMedia(info.postId);
              if (fetched?.type === "video" && fetched.urls.length > 0) {
                return fetched.urls;
              }
              if (fetched?.type === "redgifs" && fetched.redgifsId) {
                return fetchRedgifsMp4Urls(fetched.redgifsId, fetchJson);
              }
            }
            return [];
          },
          title,
          sourceUrl: info.sourceUrl,
          meta
        }
      ];
    }
    const galleryImgs = collectShredditGalleryImages(post);
    if (galleryImgs.length > 0) {
      return galleryImgs.map((img) => {
        const src = getImgUrl(img);
        const candidates2 = redditImageCandidates(src, getImgSrcset(img));
        if (candidates2.length === 0) return null;
        return {
          type: "image",
          key: normalizeRedditMediaUrl(src),
          candidates: candidates2,
          title: formatPostTitle(info.title, info, img.alt),
          sourceUrl: info.sourceUrl,
          meta
        };
      }).filter(Boolean);
    }
    const primaryImg = findPrimaryShredditImage(post);
    const extraUrls = isRedditMediaUrl(info.contentHref) ? [info.contentHref] : [];
    const mainUrl = primaryImg ? getImgUrl(primaryImg) : info.contentHref;
    if (!mainUrl || !isRedditMediaUrl(mainUrl)) return [];
    if (isRedditVideoUrl(mainUrl)) {
      if (!allowVideos) return [];
      return [
        {
          type: "video",
          key: info.postId ? `reddit:video/${info.postId}` : normalizeRedditMediaUrl(mainUrl),
          candidates: [mainUrl],
          title: formatPostTitle(info.title, info),
          sourceUrl: info.sourceUrl,
          meta
        }
      ];
    }
    const candidates = redditImageCandidates(
      mainUrl,
      primaryImg ? getImgSrcset(primaryImg) : "",
      extraUrls
    );
    if (candidates.length === 0) return [];
    return [
      {
        type: "image",
        key: normalizeRedditMediaUrl(candidates[0] || mainUrl),
        candidates,
        title: formatPostTitle(info.title, info, primaryImg?.alt),
        sourceUrl: info.sourceUrl,
        meta
      }
    ];
  }
  function collectShredditImages(post) {
    const gallery = collectShredditGalleryImages(post);
    if (gallery.length > 0) return gallery;
    const single = findPrimaryShredditImage(post);
    return single ? [single] : [];
  }
  function collectOldRedditMediaItems(thing, { allowVideos = true } = {}) {
    const info = getOldRedditPostInfo(thing);
    const meta = buildRedditMeta(info);
    const domain = (thing.getAttribute?.("data-domain") || "").toLowerCase();
    const redgifsId = findRedgifsIdInPost(thing, info.contentHref);
    if (redgifsId) {
      if (!allowVideos) return [];
      return [buildRedgifsVideoItem(redgifsId, info, meta)];
    }
    if (domain === "v.redd.it" || info.contentHref && info.contentHref.includes("v.redd.it")) {
      if (!allowVideos || !info.postId) return [];
      const directUrls = collectPlayerDirectVideoUrls(null, thing);
      return [
        {
          type: "video",
          key: `reddit:video/${info.postId}`,
          candidates: directUrls,
          resolveCandidates: async (fetchJson) => {
            const fresh = collectPlayerDirectVideoUrls(null, thing);
            if (fresh.length > 0) return fresh;
            const fetched = await fetchRedditPostMedia(info.postId);
            if (fetched?.type === "video") return fetched.urls;
            if (fetched?.type === "redgifs" && fetched.redgifsId) {
              return fetchRedgifsMp4Urls(fetched.redgifsId, fetchJson);
            }
            return [];
          },
          title: formatPostTitle(info.title, info),
          sourceUrl: info.sourceUrl,
          meta
        }
      ];
    }
    if (isRedditMediaUrl(info.contentHref) && !isRedditVideoUrl(info.contentHref)) {
      const candidates = redditImageCandidates(info.contentHref);
      if (candidates.length > 0) {
        return [
          {
            type: "image",
            key: normalizeRedditMediaUrl(info.contentHref),
            candidates,
            title: formatPostTitle(info.title, info),
            sourceUrl: info.sourceUrl,
            meta
          }
        ];
      }
    }
    const imgs = Array.from(
      thing.querySelectorAll?.(".expando img") || []
    ).filter(isEligibleRedditImage);
    if (imgs.length > 0) {
      const seen = /* @__PURE__ */ new Set();
      const items = [];
      for (const img of imgs) {
        const src = getImgUrl(img);
        const key = normalizeRedditMediaUrl(src);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        const candidates = redditImageCandidates(src, getImgSrcset(img));
        if (candidates.length === 0) continue;
        items.push({
          type: "image",
          key,
          candidates,
          title: formatPostTitle(info.title, info, img.alt),
          sourceUrl: info.sourceUrl,
          meta
        });
      }
      return items;
    }
    return [];
  }
  function findNativeSavePost(event) {
    const path = typeof event.composedPath === "function" ? event.composedPath() : [event.target];
    if (path.some(
      (node) => node?.nodeType === 1 && node.hasAttribute?.("data-karakeep-inline")
    )) {
      return null;
    }
    const rawTarget = path[0];
    if (rawTarget?.nodeType === 1) {
      const oldSaveLink = rawTarget.closest?.(".link-save-button a");
      if (oldSaveLink) {
        const label = (oldSaveLink.textContent || "").trim();
        if (SAVE_MENU_LABEL.test(label) && !UNSAVE_MENU_LABEL.test(label)) {
          const thing = oldSaveLink.closest?.(".thing.link");
          if (thing) return { kind: "old", node: thing };
        }
        return null;
      }
    }
    let matchedSaveControl = false;
    let shredditPost = null;
    for (const node of path) {
      if (!node || node.nodeType !== 1) continue;
      const tag = (node.tagName || "").toLowerCase();
      if (tag === "shreddit-post") {
        shredditPost = node;
        break;
      }
      if (matchedSaveControl) continue;
      const role = (node.getAttribute?.("role") || "").toLowerCase();
      const isInteractive = tag === "button" || tag === "li" || role === "menuitem" || role === "button" || node.hasAttribute?.("data-testid");
      if (!isInteractive) continue;
      const testId = (node.getAttribute?.("data-testid") || "").toLowerCase();
      const aria = (node.getAttribute?.("aria-label") || "").trim();
      const text = (node.textContent || "").trim();
      if (testId.includes("unsave") || UNSAVE_MENU_LABEL.test(aria) || UNSAVE_MENU_LABEL.test(text)) {
        return null;
      }
      if (testId === "save-post-button" || SAVE_MENU_LABEL.test(aria) || role === "menuitem" && SAVE_MENU_LABEL.test(text)) {
        matchedSaveControl = true;
      }
    }
    if (matchedSaveControl && shredditPost) {
      return { kind: "shreddit", node: shredditPost };
    }
    return null;
  }
  var reddit = {
    id: "reddit",
    label: "Reddit",
    description: "Add a save button to Reddit posts (photos and galleries to Karakeep or local folder; videos always save locally).",
    defaultListName: DEFAULT_REDDIT_LIST_NAME,
    defaultListIcon: DEFAULT_REDDIT_LIST_ICON,
    nativeSaveSyncLabel: `Also save post photos to Karakeep list "Reddit" when clicking Reddit's Save button`,
    pageMatches: [
      "https://www.reddit.com/*",
      "https://old.reddit.com/*",
      "https://new.reddit.com/*",
      "https://sh.reddit.com/*",
      "https://reddit.com/*"
    ],
    imageHosts: [
      "https://i.redd.it/*",
      "https://preview.redd.it/*",
      "https://v.redd.it/*",
      "https://packaged-media.redd.it/*",
      "https://*.redgifs.com/*"
    ],
    matchesHost(hostname) {
      return isRedditHost(hostname);
    },
    isAllowedImageUrl(mediaUrl) {
      return isRedditMediaUrl(mediaUrl);
    },
    isAllowedMetadataUrl(url) {
      return isAllowedRedditMetadataUrl(url);
    },
    isEligibleImage(img) {
      return isEligibleRedditImage(img);
    },
    findInlineTargets(root, options = {}) {
      const targets = [];
      const seenContainers = /* @__PURE__ */ new Set();
      for (const post of root.querySelectorAll("shreddit-post")) {
        try {
          const items = collectShredditMediaItems(post, options);
          if (items.length === 0) continue;
          const { container, variant } = findShredditActionBar(post);
          if (!container || seenContainers.has(container)) continue;
          seenContainers.add(container);
          targets.push({
            container,
            getImages: () => collectShredditImages(post),
            getMediaItems: (opts) => collectShredditMediaItems(post, opts ?? options),
            color: sampleActionIconColor2(container),
            variant
          });
        } catch (error) {
          console.warn(
            "[karakeep] skipped Reddit shreddit-post during scan",
            error
          );
        }
      }
      for (const thing of root.querySelectorAll(
        '.thing.link[data-fullname^="t3_"]'
      )) {
        try {
          const actionBar = thing.querySelector("ul.flat-list.buttons");
          if (!actionBar || seenContainers.has(actionBar)) continue;
          const items = collectOldRedditMediaItems(thing, options);
          if (items.length === 0) continue;
          seenContainers.add(actionBar);
          targets.push({
            container: actionBar,
            getImages: () => Array.from(thing.querySelectorAll?.(".expando img") || []).filter(
              isEligibleRedditImage
            ),
            getMediaItems: (opts) => collectOldRedditMediaItems(thing, opts ?? options),
            color: sampleActionIconColor2(actionBar),
            variant: "ghost"
          });
        } catch (error) {
          console.warn("[karakeep] skipped Old Reddit post during scan", error);
        }
      }
      return targets;
    },
    getTitleCandidates(img) {
      const shredditPost = img.closest?.("shreddit-post");
      if (shredditPost) {
        const info = getShredditPostInfo(shredditPost);
        return [
          info.title,
          img.alt,
          info.subreddit && info.postId ? `r/${info.subreddit} ${info.postId}` : info.postId,
          typeof document !== "undefined" ? document.title : void 0
        ];
      }
      const oldThing = img.closest?.(".thing.link");
      if (oldThing) {
        const info = getOldRedditPostInfo(oldThing);
        return [
          info.title,
          img.alt,
          info.subreddit && info.postId ? `r/${info.subreddit} ${info.postId}` : info.postId,
          typeof document !== "undefined" ? document.title : void 0
        ];
      }
      return [
        img.alt,
        typeof document !== "undefined" ? document.title : void 0
      ];
    },
    getSourcePageUrl(img) {
      const shredditPost = img.closest?.("shreddit-post");
      if (shredditPost) return getShredditPostInfo(shredditPost).sourceUrl;
      const oldThing = img.closest?.(".thing.link");
      if (oldThing) return getOldRedditPostInfo(oldThing).sourceUrl;
      return typeof location !== "undefined" ? location.href : "";
    },
    getImageCandidates(img) {
      const shredditPost = img.closest?.("shreddit-post");
      const extra = [];
      if (shredditPost) {
        const href = (shredditPost.getAttribute?.("content-href") || "").trim();
        if (isRedditMediaUrl(href) && !shredditPost.querySelector?.("gallery-carousel")) {
          extra.push(href);
        }
      }
      return redditImageCandidates(getImgUrl(img), getImgSrcset(img), extra);
    },
    getImageKey(imageUrl) {
      return normalizeRedditMediaUrl(imageUrl);
    },
    noiseTitles: ["reddit", "post image", "image", "photo", "video"],
    cleanTitle(raw) {
      return cleanRedditTitle(raw);
    },
    observeNativeSave(onNativeSave) {
      const recentSaves = /* @__PURE__ */ new Map();
      const onClick = (event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
          return;
        }
        const match = findNativeSavePost(event);
        if (!match) return;
        const images = match.kind === "shreddit" ? collectShredditImages(match.node).filter(
          (img) => Boolean(img.currentSrc || img.src)
        ) : Array.from(
          match.node.querySelectorAll?.(".expando img") || []
        ).filter(
          (img) => Boolean(img.currentSrc || img.src) && isEligibleRedditImage(img)
        );
        if (images.length === 0) return;
        const dedupeKey = images.map((img) => normalizeRedditMediaUrl(img.currentSrc || img.src || "")).filter(Boolean).sort().join("|");
        if (!dedupeKey) return;
        const now = Date.now();
        const prev = recentSaves.get(dedupeKey);
        if (prev && now - prev < NATIVE_SAVE_DEDUPE_MS3) return;
        recentSaves.set(dedupeKey, now);
        if (recentSaves.size > 40) {
          for (const [key, ts] of recentSaves) {
            if (now - ts >= NATIVE_SAVE_DEDUPE_MS3) recentSaves.delete(key);
          }
        }
        onNativeSave({
          images,
          listName: DEFAULT_REDDIT_LIST_NAME,
          icon: DEFAULT_REDDIT_LIST_ICON
        });
      };
      document.addEventListener("click", onClick, true);
      return () => {
        document.removeEventListener("click", onClick, true);
      };
    }
  };

  // src/plugins/x-video.js
  var MAX_FIBER_HOPS2 = 80;
  var MAX_WALK_DEPTH2 = 14;
  var MAX_VISITED_OBJECTS2 = 800;
  var MAX_ARRAY_LENGTH2 = 200;
  var MAX_HOOK_NODES2 = 24;
  var PRIORITY_KEYS2 = /* @__PURE__ */ new Set([
    "variants",
    "video_info",
    "videoInfo",
    "source",
    "sources",
    "media",
    "media_entities",
    "mediaDetails",
    "extended_entities",
    "entities",
    "legacy",
    "tweet",
    "result",
    "tweet_results",
    "video",
    "player",
    "tracks",
    "playback",
    "item",
    "data",
    "value"
  ]);
  var SKIP_KEYS2 = /* @__PURE__ */ new Set([
    "children",
    "_owner",
    "_store",
    "_debugOwner",
    "_debugSource",
    "stateNode",
    "return",
    "alternate",
    "sibling",
    "child",
    "ref",
    "baseQueue",
    "queue",
    "deps",
    "quoted_status_result",
    "quoted_tweet",
    "quotedStatus"
  ]);
  function isTwimgVideoUrl(rawUrl) {
    if (typeof rawUrl !== "string" || !rawUrl) return false;
    try {
      const url = new URL(rawUrl);
      if (url.protocol !== "https:") return false;
      if (url.username || url.password) return false;
      return url.hostname.toLowerCase() === "video.twimg.com";
    } catch {
      return false;
    }
  }
  function isTwimgMp4Url(rawUrl) {
    if (!isTwimgVideoUrl(rawUrl)) return false;
    try {
      return new URL(rawUrl).pathname.toLowerCase().endsWith(".mp4");
    } catch {
      return false;
    }
  }
  function safeIsArray2(value) {
    try {
      return Array.isArray(value);
    } catch {
      return false;
    }
  }
  function safeArrayLength2(arr) {
    try {
      const len = Number(arr.length);
      if (!Number.isFinite(len) || len <= 0) return 0;
      return Math.min(Math.floor(len), MAX_ARRAY_LENGTH2);
    } catch {
      return 0;
    }
  }
  function extractMp4VariantRecords(variants) {
    if (!safeIsArray2(variants)) return [];
    const len = safeArrayLength2(variants);
    const records = [];
    for (let i = 0; i < len; i += 1) {
      let variant;
      try {
        variant = variants[i];
        if (!variant || typeof variant !== "object") continue;
        const rawMime = variant.content_type || variant.type || "";
        const rawUrl = variant.url || variant.src || "";
        const mime = typeof rawMime === "string" ? rawMime.trim().toLowerCase() : "";
        const url = typeof rawUrl === "string" ? rawUrl : "";
        const isMp4 = mime ? mime.startsWith("video/mp4") && isTwimgVideoUrl(url) : isTwimgMp4Url(url);
        if (!isMp4) continue;
        records.push({ url, bitrate: Number(variant.bitrate) || 0 });
      } catch {
      }
    }
    return records;
  }
  function rankMp4VariantRecords(records) {
    if (records.length === 0) return [];
    const sorted = [...records].sort((a, b) => b.bitrate - a.bitrate);
    const seen = /* @__PURE__ */ new Set();
    const urls = [];
    for (const variant of sorted) {
      if (seen.has(variant.url)) continue;
      seen.add(variant.url);
      urls.push(variant.url);
    }
    return urls;
  }
  function selectBestMp4Urls(variants) {
    return rankMp4VariantRecords(extractMp4VariantRecords(variants));
  }
  function isDomOrWindowObject2(value) {
    try {
      if (!value || typeof value !== "object") return false;
      if (typeof value.nodeType === "number") return true;
      if (value.window === value) return true;
      return false;
    } catch {
      return true;
    }
  }
  function isReactElement2(value) {
    try {
      return Boolean(
        value && typeof value === "object" && value.$$typeof != null
      );
    } catch {
      return true;
    }
  }
  function extractMp4UrlsFromObject(root) {
    if (!root || typeof root !== "object") return [];
    const visited = /* @__PURE__ */ new WeakSet();
    const foundVariants = [];
    const directUrls = [];
    let count = 0;
    function inspectKey(node, key, depth) {
      if (SKIP_KEYS2.has(key) || count >= MAX_VISITED_OBJECTS2) return;
      let value;
      try {
        value = node[key];
      } catch {
        return;
      }
      if (typeof value === "string") {
        if (isTwimgMp4Url(value)) {
          directUrls.push(value);
        }
      } else if (value && typeof value === "object") {
        walk(value, depth + 1);
      }
    }
    function walk(node, depth) {
      if (!node || typeof node !== "object" || depth > MAX_WALK_DEPTH2 || count >= MAX_VISITED_OBJECTS2) {
        return;
      }
      if (isDomOrWindowObject2(node)) return;
      if (depth > 0 && isReactElement2(node)) return;
      try {
        if (visited.has(node)) return;
        visited.add(node);
      } catch {
        return;
      }
      count += 1;
      if (safeIsArray2(node)) {
        const records = extractMp4VariantRecords(node);
        if (records.length > 0) {
          for (const rec of records) foundVariants.push(rec);
          return;
        }
        const len = safeArrayLength2(node);
        for (let i = 0; i < len && count < MAX_VISITED_OBJECTS2; i += 1) {
          let item;
          try {
            item = node[i];
          } catch {
            continue;
          }
          if (typeof item === "string" && isTwimgMp4Url(item)) {
            directUrls.push(item);
          } else if (item && typeof item === "object") {
            walk(item, depth + 1);
          }
        }
        return;
      }
      let keys;
      try {
        keys = Object.keys(node);
      } catch {
        return;
      }
      for (const key of keys) {
        if (PRIORITY_KEYS2.has(key)) inspectKey(node, key, depth);
      }
      for (const key of keys) {
        if (!PRIORITY_KEYS2.has(key)) inspectKey(node, key, depth);
      }
    }
    walk(root, 0);
    const ranked = rankMp4VariantRecords(foundVariants);
    const seen = new Set(ranked);
    for (const url of directUrls) {
      if (!seen.has(url)) {
        seen.add(url);
        ranked.push(url);
      }
    }
    return ranked;
  }
  function extractVideosFromMemoizedState(state) {
    let cursor = state;
    for (let i = 0; i < MAX_HOOK_NODES2 && cursor && typeof cursor === "object"; i += 1) {
      let hasHookShape = false;
      let value;
      let next;
      try {
        hasHookShape = "memoizedState" in cursor || "next" in cursor;
        value = hasHookShape ? cursor.memoizedState : cursor;
        next = hasHookShape ? cursor.next : null;
      } catch {
        break;
      }
      if (value && typeof value === "object") {
        const urls = extractMp4UrlsFromObject(value);
        if (urls.length > 0) return urls;
      }
      if (!hasHookShape) break;
      cursor = next;
    }
    return [];
  }
  function extractVideosFromReactTree(element) {
    if (!element || typeof element !== "object") return [];
    try {
      const raw = element.wrappedJSObject || element;
      const keys = Object.keys(raw);
      const propsKey = keys.find((key) => key.startsWith("__reactProps$"));
      if (propsKey) {
        try {
          const directProps = raw[propsKey];
          const fromProps = extractMp4UrlsFromObject(directProps);
          if (fromProps.length > 0) return fromProps;
        } catch {
        }
      }
      const fiberKey = keys.find(
        (key) => key.startsWith("__reactFiber$") || key.startsWith("__reactInternalInstance$")
      );
      if (!fiberKey) return [];
      let cursor;
      try {
        cursor = raw[fiberKey];
      } catch {
        return [];
      }
      for (let hop = 0; hop < MAX_FIBER_HOPS2 && cursor; hop += 1) {
        let memoizedProps;
        let pendingProps;
        let memoizedState;
        try {
          memoizedProps = cursor.memoizedProps;
          pendingProps = cursor.pendingProps;
          memoizedState = cursor.memoizedState;
        } catch {
          break;
        }
        const fromMemoized = extractMp4UrlsFromObject(memoizedProps);
        if (fromMemoized.length > 0) return fromMemoized;
        if (pendingProps && pendingProps !== memoizedProps) {
          const fromPending = extractMp4UrlsFromObject(pendingProps);
          if (fromPending.length > 0) return fromPending;
        }
        if (memoizedState && typeof memoizedState === "object") {
          const fromState = extractVideosFromMemoizedState(memoizedState);
          if (fromState.length > 0) return fromState;
        }
        try {
          cursor = cursor.return;
        } catch {
          break;
        }
      }
    } catch {
      return [];
    }
    return [];
  }
  function collectMediaVideos(mediaList, tweetId) {
    if (!Array.isArray(mediaList)) return [];
    const results = [];
    const seenKeys = /* @__PURE__ */ new Set();
    for (let i = 0; i < mediaList.length; i += 1) {
      const media = mediaList[i];
      if (!media || typeof media !== "object") continue;
      const urls = selectBestMp4Urls(media.video_info?.variants);
      if (urls.length === 0) continue;
      const mediaId = media.id_str || (typeof media.media_key === "string" ? media.media_key : "") || `${tweetId}_${i}`;
      const mediaKey = `x:video/${mediaId}`;
      if (seenKeys.has(mediaKey)) continue;
      seenKeys.add(mediaKey);
      results.push({ mediaKey, urls });
    }
    return results;
  }
  function buildSyndicationUrl(tweetId) {
    if (typeof tweetId !== "string" || !/^\d+$/.test(tweetId)) return null;
    const token = (Number(tweetId) / 1e15 * Math.PI).toString(36).replace(/(0+|\.)/g, "");
    return `https://cdn.syndication.twimg.com/tweet-result?id=${encodeURIComponent(tweetId)}&lang=en&token=${encodeURIComponent(token)}`;
  }
  function extractVideosFromSyndicationPayload(payload, tweetId) {
    if (!payload || typeof payload !== "object") return [];
    const fromDetails = collectMediaVideos(payload.mediaDetails, tweetId);
    if (fromDetails.length > 0) return fromDetails;
    const topUrls = selectBestMp4Urls(payload.video?.variants);
    if (topUrls.length > 0) {
      return [{ mediaKey: `x:video/${tweetId}`, urls: topUrls }];
    }
    return [];
  }

  // src/plugins/x.js
  var X_HOST = /(^|\.)(?:x|twitter)\.com$/i;
  var DEFAULT_X_LIST_NAME = "X";
  var DEFAULT_X_LIST_ICON = "\u{1D54F}";
  var NATIVE_BOOKMARK_DEDUPE_MS = 3e3;
  var STATUS_PATH = /\/([A-Za-z0-9_]+)\/status\/(\d+)/;
  var PHOTO_PATH = /\/status\/(\d+)\/photo\/(\d+)/;
  var SUPPORTED_FORMATS = /* @__PURE__ */ new Set(["jpg", "jpeg", "png", "webp", "gif"]);
  var X_UPGRADE_NAMES = ["orig", "4096x4096", "large", "medium"];
  var X_SIZE_RANKS = {
    orig: Number.POSITIVE_INFINITY,
    "4096x4096": 4096,
    large: 2048,
    medium: 1200,
    "900x900": 900,
    small: 680,
    "360x360": 360,
    thumb: 150
  };
  var ACTION_BAR_CHILD = '[data-testid="reply"], [data-testid="retweet"], [data-testid="unretweet"], [data-testid="like"], [data-testid="unlike"], [data-testid="bookmark"], [data-testid="removeBookmark"], [data-engagement-action]';
  var VIDEO_SELECTOR = 'video, [data-testid="videoPlayer"], [data-testid="videoComponent"], [data-testid="playButton"], img[src*="_video_thumb/"]';
  function textOf4(element) {
    return element?.textContent?.trim() || void 0;
  }
  function isTwimgMediaUrl(rawUrl) {
    if (typeof rawUrl !== "string" || !rawUrl) return false;
    try {
      const url = new URL(rawUrl);
      if (url.protocol !== "https:") return false;
      if (url.username || url.password) return false;
      if (url.hostname.toLowerCase() !== "pbs.twimg.com") return false;
      return url.pathname.startsWith("/media/") && url.pathname.length > 7;
    } catch {
      return false;
    }
  }
  function isAllowedXMetadataUrl(rawUrl) {
    if (typeof rawUrl !== "string" || !rawUrl) return false;
    try {
      const url = new URL(rawUrl);
      return url.protocol === "https:" && !url.username && !url.password && url.hostname.toLowerCase() === "cdn.syndication.twimg.com" && url.pathname === "/tweet-result";
    } catch {
      return false;
    }
  }
  function parseTwimgMediaUrl(imageUrl) {
    if (!isTwimgMediaUrl(imageUrl)) return null;
    const url = new URL(imageUrl);
    const rawSegment = url.pathname.slice("/media/".length).split("/")[0];
    if (!rawSegment) return null;
    const [filePart, legacySize] = rawSegment.split(":");
    const dot = filePart.lastIndexOf(".");
    const id = dot > 0 ? filePart.slice(0, dot) : filePart;
    const extFormat = dot > 0 ? filePart.slice(dot + 1).toLowerCase() : "";
    if (!id) return null;
    const queryFormat = (url.searchParams.get("format") || "").toLowerCase();
    const format = queryFormat || extFormat || "jpg";
    const name = (url.searchParams.get("name") || legacySize || "").toLowerCase();
    return { id, format, name };
  }
  function normalizeTwimgMediaUrl(imageUrl) {
    const parsed = parseTwimgMediaUrl(imageUrl);
    if (!parsed) return imageUrl;
    return `x:media/${parsed.id}`;
  }
  function twimgUrlWithName(imageUrl, name, formatOverride) {
    const parsed = parseTwimgMediaUrl(imageUrl);
    if (!parsed) return void 0;
    const format = (formatOverride || parsed.format || "jpg").toLowerCase();
    const safeFormat = SUPPORTED_FORMATS.has(format) ? format : "jpg";
    return `https://pbs.twimg.com/media/${encodeURIComponent(parsed.id)}?format=${encodeURIComponent(safeFormat)}&name=${encodeURIComponent(name)}`;
  }
  function twimgSizeRank(name) {
    if (!name) return 0;
    const lower = String(name).toLowerCase();
    if (Object.hasOwn(X_SIZE_RANKS, lower)) return X_SIZE_RANKS[lower];
    const dims = /^(\d+)x(\d+)$/.exec(lower);
    if (dims) return Math.max(Number(dims[1]), Number(dims[2]));
    return 0;
  }
  function twimgImageCandidates(imageUrl) {
    const parsed = parseTwimgMediaUrl(imageUrl);
    if (!parsed) return [];
    const currentRank = twimgSizeRank(parsed.name);
    const candidates = [];
    const seen = /* @__PURE__ */ new Set();
    const add = (url) => {
      if (!url || !isTwimgMediaUrl(url) || seen.has(url)) return;
      seen.add(url);
      candidates.push(url);
    };
    for (const sizeName of X_UPGRADE_NAMES) {
      if (sizeName !== "orig" && currentRank >= twimgSizeRank(sizeName) && SUPPORTED_FORMATS.has(parsed.format)) {
        continue;
      }
      add(twimgUrlWithName(imageUrl, sizeName));
    }
    if (parsed.format !== "jpg" && parsed.format !== "jpeg") {
      add(twimgUrlWithName(imageUrl, "orig", "jpg"));
      add(twimgUrlWithName(imageUrl, "large", "jpg"));
    }
    add(imageUrl);
    return candidates;
  }
  function cleanXTitle(raw) {
    if (!raw) return "";
    return String(raw).replace(/\s*\/\s*(?:X|Twitter)\s*$/i, "").replace(/^.+?\s+on\s+(?:X|Twitter)\s*:\s*/i, "").replace(/^[""](.+)[""]$/, "$1").trim();
  }
  function parseTweetStatusUrl(rawUrl) {
    if (typeof rawUrl !== "string" || !rawUrl) return null;
    try {
      const url = new URL(rawUrl, "https://x.com");
      if (!X_HOST.test(url.hostname)) return null;
      const match = STATUS_PATH.exec(url.pathname);
      if (!match) return null;
      return {
        handle: match[1],
        statusId: match[2],
        canonicalUrl: `${url.origin}/${match[1]}/status/${match[2]}`
      };
    } catch {
      return null;
    }
  }
  function isInsideQuoteCard(element, article, ownStatus) {
    const roleLink = element.closest('div[role="link"]');
    if (!roleLink || article && !article.contains(roleLink)) return false;
    if (roleLink.querySelector('[data-testid="User-Name"]')) return true;
    if (ownStatus) {
      for (const link of roleLink.querySelectorAll("a[href*='/status/']")) {
        const parsed = parseTweetStatusUrl(
          link.getAttribute("href") || link.href
        );
        if (parsed && parsed.statusId !== ownStatus) return true;
      }
    }
    return false;
  }
  function isNestedRoleLink(element, scope) {
    const roleLink = element.closest('div[role="link"]');
    return Boolean(roleLink && scope && scope.contains(roleLink));
  }
  function getTweetPermalink(article) {
    if (!article) return null;
    for (const time of article.querySelectorAll("time")) {
      const link = time.closest("a[href*='/status/']");
      if (!link) continue;
      if (isNestedRoleLink(link, article)) continue;
      const parsed = parseTweetStatusUrl(link.getAttribute("href") || link.href);
      if (parsed) return parsed;
    }
    for (const link of article.querySelectorAll("a[href*='/status/']")) {
      if (isNestedRoleLink(link, article)) continue;
      const parsed = parseTweetStatusUrl(link.getAttribute("href") || link.href);
      if (parsed) return parsed;
    }
    return null;
  }
  function getArticleTitle(article, imgAlt, permalink) {
    const ownText = article ? Array.from(article.querySelectorAll('[data-testid="tweetText"]')).find(
      (node) => !isInsideQuoteCard(node, article, permalink?.statusId)
    ) : null;
    const pageTitle = typeof document !== "undefined" ? document.title : "";
    return pickTitle(
      [
        imgAlt,
        textOf4(ownText),
        permalink ? `@${permalink.handle} ${permalink.statusId}` : void 0,
        pageTitle
      ],
      "X",
      { cleanTitle: cleanXTitle, noiseTitles: x.noiseTitles }
    );
  }
  function findActionBar(scope) {
    const groups = Array.from(scope.querySelectorAll('div[role="group"]')).filter(
      (group) => !isNestedRoleLink(group, scope)
    );
    for (let i = groups.length - 1; i >= 0; i -= 1) {
      if (groups[i].querySelector(ACTION_BAR_CHILD)) {
        return groups[i];
      }
    }
    if (groups.length > 0) return groups.at(-1);
    const engagement = scope.querySelector("[data-engagement-action]");
    if (engagement && !isNestedRoleLink(engagement, scope)) {
      return engagement.parentElement || null;
    }
    return null;
  }
  function collectArticleImages(article) {
    const ownStatus = getTweetPermalink(article)?.statusId;
    const images = [];
    const seen = /* @__PURE__ */ new Set();
    for (const img of article.querySelectorAll("img")) {
      const src = img.currentSrc || img.src || "";
      if (!isTwimgMediaUrl(src)) continue;
      const photoLink = img.closest("a[href*='/status/']");
      const photoStatus = photoLink ? parseTweetStatusUrl(photoLink.getAttribute("href") || photoLink.href)?.statusId : null;
      if (ownStatus && photoStatus && photoStatus !== ownStatus) continue;
      if (!photoStatus && isInsideQuoteCard(img, article, ownStatus)) continue;
      const key = normalizeTwimgMediaUrl(src);
      if (seen.has(key)) continue;
      seen.add(key);
      images.push(img);
    }
    return images;
  }
  function collectDirectVideoUrls2(scope, article, ownStatus) {
    const urls = [];
    const seen = /* @__PURE__ */ new Set();
    for (const video of scope.querySelectorAll("video")) {
      if (article && isInsideQuoteCard(video, article, ownStatus)) continue;
      const candidates = [
        video.currentSrc,
        video.src,
        ...Array.from(video.querySelectorAll("source")).map((s) => s.src)
      ];
      for (const url of candidates) {
        if (isTwimgVideoUrl(url) && !seen.has(url)) {
          seen.add(url);
          urls.push(url);
        }
      }
    }
    return urls;
  }
  function findOwnVideoNodes(article, ownStatus) {
    const nodes = [];
    for (const node of article.querySelectorAll(VIDEO_SELECTOR)) {
      if (isInsideQuoteCard(node, article, ownStatus)) continue;
      if (nodes.some((parent) => parent.contains?.(node))) continue;
      for (let i = nodes.length - 1; i >= 0; i -= 1) {
        if (node.contains?.(nodes[i])) nodes.splice(i, 1);
      }
      nodes.push(node);
    }
    return nodes;
  }
  function deriveFallbackVideoId2(article, videoNode, directUrls) {
    const urlCandidates = [
      ...directUrls,
      videoNode?.getAttribute?.("poster"),
      videoNode?.src,
      article.querySelector?.('img[src*="_video_thumb/"]')?.src
    ];
    for (const raw of urlCandidates) {
      if (typeof raw !== "string" || !raw) continue;
      try {
        const pathname = new URL(raw).pathname.replace(/^\/+/, "");
        if (pathname) return `url:${pathname}`;
      } catch {
      }
    }
    return null;
  }
  function collectVideoReactCandidates(videoNode) {
    const candidates = [];
    const seen = /* @__PURE__ */ new Set();
    const add = (node) => {
      if (!node || seen.has(node)) return;
      seen.add(node);
      candidates.push(node);
    };
    if (typeof videoNode?.querySelectorAll === "function") {
      for (const el2 of videoNode.querySelectorAll(
        'video, [data-testid="videoPlayer"], [data-testid="videoComponent"]'
      )) {
        add(el2);
      }
    }
    add(videoNode);
    return candidates;
  }
  function extractIsoDateFromScope2(scope) {
    const raw = scope?.querySelector?.("time[datetime]")?.getAttribute?.("datetime") || "";
    return /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10) : void 0;
  }
  function buildArticleVideoItems(article, permalink) {
    const ownStatus = permalink?.statusId;
    const videoNodes = findOwnVideoNodes(article, ownStatus);
    if (videoNodes.length === 0) return [];
    const title = getArticleTitle(article, void 0, permalink);
    const sourceUrl = permalink?.canonicalUrl || (typeof location !== "undefined" ? location.href : "");
    const meta = {
      site: "x",
      collection: permalink?.handle,
      author: permalink?.handle,
      id: ownStatus,
      date: extractIsoDateFromScope2(article)
    };
    const directUrls = collectDirectVideoUrls2(article, article, ownStatus);
    const baseVideoId = ownStatus || deriveFallbackVideoId2(article, videoNodes[0], directUrls);
    if (!baseVideoId) return [];
    if (directUrls.length > 0) {
      return directUrls.map((url, idx) => ({
        type: "video",
        key: idx === 0 ? `x:video/${baseVideoId}` : `x:video/${baseVideoId}_${idx}`,
        candidates: [url],
        title,
        sourceUrl,
        meta
      }));
    }
    const syndicationUrl = ownStatus ? buildSyndicationUrl(ownStatus) : null;
    let sharedSyndicationPromise = null;
    const loadSyndication = (fetchJson) => {
      if (!syndicationUrl) return Promise.resolve([]);
      if (!sharedSyndicationPromise) {
        sharedSyndicationPromise = fetchJson(syndicationUrl).then(
          (data) => extractVideosFromSyndicationPayload(data, ownStatus)
        );
      }
      return sharedSyndicationPromise;
    };
    return videoNodes.map((videoNode, idx) => ({
      type: "video",
      key: idx === 0 ? `x:video/${baseVideoId}` : `x:video/${baseVideoId}_${idx}`,
      candidates: [],
      resolveCandidates: async (fetchJson) => {
        const freshDirect = collectDirectVideoUrls2(article, article, ownStatus);
        if (freshDirect[idx]) return [freshDirect[idx]];
        for (const candidateNode of collectVideoReactCandidates(videoNode)) {
          const fromNode = extractVideosFromReactTree(candidateNode);
          if (fromNode.length > 0) return fromNode;
        }
        if (idx === 0) {
          const fromArticle = extractVideosFromReactTree(article);
          if (fromArticle.length > 0) return fromArticle;
        }
        const extracted = await loadSyndication(fetchJson);
        return extracted[idx]?.urls || (idx === 0 ? extracted[0]?.urls || [] : []);
      },
      title,
      sourceUrl,
      meta
    }));
  }
  function collectArticleMediaItems(article, { allowVideos = true } = {}) {
    const permalink = getTweetPermalink(article);
    const sourceUrl = permalink?.canonicalUrl || (typeof location !== "undefined" ? location.href : "");
    const date = extractIsoDateFromScope2(article);
    const items = [];
    for (const img of collectArticleImages(article)) {
      const src = img.currentSrc || img.src || "";
      items.push({
        type: "image",
        key: normalizeTwimgMediaUrl(src),
        candidates: twimgImageCandidates(src),
        title: getArticleTitle(article, img.alt, permalink),
        sourceUrl,
        meta: {
          site: "x",
          collection: permalink?.handle,
          author: permalink?.handle,
          id: permalink?.statusId,
          date
        }
      });
    }
    if (allowVideos) {
      items.push(...buildArticleVideoItems(article, permalink));
    }
    return items;
  }
  function collectModalImages(modal) {
    const all = [];
    const seen = /* @__PURE__ */ new Set();
    for (const img of modal.querySelectorAll("img")) {
      const src = img.currentSrc || img.src || "";
      if (!isTwimgMediaUrl(src)) continue;
      const key = normalizeTwimgMediaUrl(src);
      if (seen.has(key)) continue;
      seen.add(key);
      all.push(img);
    }
    if (all.length <= 1) return all;
    const photoMatch = typeof location !== "undefined" ? PHOTO_PATH.exec(location.pathname) : null;
    if (photoMatch) {
      const index = Number(photoMatch[2]) - 1;
      if (index >= 0 && index < all.length) {
        return [all[index]];
      }
    }
    const visible = all.find((img) => {
      const rect = img.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && rect.right > 0 && rect.left < window.innerWidth;
    });
    return visible ? [visible] : [all[0]];
  }
  function collectModalMediaItems(modal) {
    const permalink = typeof location !== "undefined" ? parseTweetStatusUrl(location.href) : null;
    const sourceUrl = permalink?.canonicalUrl || (typeof location !== "undefined" ? location.href : "");
    return collectModalImages(modal).map((img) => {
      const src = img.currentSrc || img.src || "";
      return {
        type: "image",
        key: normalizeTwimgMediaUrl(src),
        candidates: twimgImageCandidates(src),
        title: getArticleTitle(null, img.alt, permalink),
        sourceUrl,
        meta: {
          site: "x",
          collection: permalink?.handle,
          author: permalink?.handle,
          id: permalink?.statusId
        }
      };
    });
  }
  function sampleActionIconColor3(actionBar) {
    try {
      const ref = actionBar.querySelector('[data-testid="bookmark"] svg') || actionBar.querySelector('[data-testid="like"] svg') || actionBar.querySelector("button svg");
      if (ref && typeof getComputedStyle === "function") {
        return getComputedStyle(ref).color || void 0;
      }
    } catch {
    }
    return void 0;
  }
  var x = {
    id: "x",
    label: "X",
    description: "Add a save button to X's tweet action bar and media viewer (photos to Karakeep or local folder; videos/GIFs always save locally).",
    defaultListName: DEFAULT_X_LIST_NAME,
    defaultListIcon: DEFAULT_X_LIST_ICON,
    nativeSaveSyncLabel: `Also save tweet photos to Karakeep list "X" when clicking X's Bookmark button`,
    pageMatches: [
      "https://x.com/*",
      "https://*.x.com/*",
      "https://twitter.com/*",
      "https://*.twitter.com/*"
    ],
    imageHosts: ["https://pbs.twimg.com/media/*", "https://video.twimg.com/*"],
    matchesHost(hostname) {
      return X_HOST.test(hostname);
    },
    isAllowedImageUrl(mediaUrl) {
      return isTwimgMediaUrl(mediaUrl) || isTwimgVideoUrl(mediaUrl);
    },
    isAllowedMetadataUrl(url) {
      return isAllowedXMetadataUrl(url);
    },
    isEligibleImage(img) {
      return isTwimgMediaUrl(img.currentSrc || img.src || "");
    },
    findInlineTargets(root, options = {}) {
      const targets = [];
      for (const article of root.querySelectorAll(
        'article[data-testid="tweet"]'
      )) {
        try {
          const actionBar = findActionBar(article);
          if (!actionBar) continue;
          if (collectArticleMediaItems(article, options).length === 0) continue;
          targets.push({
            container: actionBar,
            getImages: () => collectArticleImages(article),
            getMediaItems: (opts) => collectArticleMediaItems(article, opts ?? options),
            color: sampleActionIconColor3(actionBar)
          });
        } catch (error) {
          console.warn("[karakeep] skipped tweet during scan", error);
        }
      }
      for (const modal of root.querySelectorAll('div[aria-modal="true"]')) {
        try {
          const actionBar = findActionBar(modal);
          if (!actionBar) continue;
          if (collectModalImages(modal).length === 0) continue;
          targets.push({
            container: actionBar,
            getImages: () => collectModalImages(modal),
            getMediaItems: () => collectModalMediaItems(modal),
            color: sampleActionIconColor3(actionBar)
          });
        } catch (error) {
          console.warn("[karakeep] skipped modal during scan", error);
        }
      }
      return targets;
    },
    getTitleCandidates(img) {
      const article = img.closest('article[data-testid="tweet"]');
      const permalink = getTweetPermalink(article) || parseTweetStatusUrl(
        img.closest("a[href*='/status/']")?.getAttribute("href") || ""
      ) || parseTweetStatusUrl(location.href);
      const ownText = article ? Array.from(article.querySelectorAll('[data-testid="tweetText"]')).find(
        (node) => !isInsideQuoteCard(node, article, permalink?.statusId)
      ) : null;
      return [
        img.alt,
        textOf4(ownText),
        permalink ? `@${permalink.handle} ${permalink.statusId}` : void 0,
        document.title
      ];
    },
    getSourcePageUrl(img) {
      const article = img.closest('article[data-testid="tweet"]');
      const fromArticle = getTweetPermalink(article);
      if (fromArticle) return fromArticle.canonicalUrl;
      const photoLink = img.closest("a[href*='/status/']");
      const fromPhoto = parseTweetStatusUrl(
        photoLink?.getAttribute("href") || photoLink?.href || ""
      );
      if (fromPhoto) return fromPhoto.canonicalUrl;
      const fromLocation = parseTweetStatusUrl(location.href);
      if (fromLocation) return fromLocation.canonicalUrl;
      return location.href;
    },
    getImageCandidates(img) {
      return twimgImageCandidates(img.currentSrc || img.src || "");
    },
    getImageKey(imageUrl) {
      return normalizeTwimgMediaUrl(imageUrl);
    },
    noiseTitles: ["x", "twitter", "home", "explore", "post"],
    cleanTitle(raw) {
      return cleanXTitle(raw);
    },
    observeNativeSave(onNativeSave) {
      const recentSaves = /* @__PURE__ */ new Map();
      const onClick = (event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
          return;
        }
        const target = event.target;
        if (!target || target.nodeType !== 1) return;
        if (target.closest?.("[data-karakeep-inline]")) return;
        const bookmarkBtn = target.closest?.('[data-testid="bookmark"]');
        if (!bookmarkBtn) return;
        const modal = bookmarkBtn.closest('div[aria-modal="true"]');
        const article = bookmarkBtn.closest('article[data-testid="tweet"]');
        const images = modal ? collectModalImages(modal) : article ? collectArticleImages(article) : [];
        if (images.length === 0) return;
        const dedupeKey = images.map((img) => normalizeTwimgMediaUrl(img.currentSrc || img.src || "")).filter(Boolean).sort().join("|");
        if (!dedupeKey) return;
        const now = Date.now();
        const prev = recentSaves.get(dedupeKey);
        if (prev && now - prev < NATIVE_BOOKMARK_DEDUPE_MS) return;
        recentSaves.set(dedupeKey, now);
        if (recentSaves.size > 40) {
          for (const [key, ts] of recentSaves) {
            if (now - ts >= NATIVE_BOOKMARK_DEDUPE_MS) recentSaves.delete(key);
          }
        }
        onNativeSave({
          images,
          listName: DEFAULT_X_LIST_NAME,
          icon: DEFAULT_X_LIST_ICON
        });
      };
      document.addEventListener("click", onClick, true);
      return () => {
        document.removeEventListener("click", onClick, true);
      };
    }
  };

  // src/plugins/index.js
  var SITE_PLUGINS = [instagram, pinterest, reddit, x];
  function getPluginForHost(hostname) {
    return SITE_PLUGINS.find((plugin) => plugin.matchesHost(hostname));
  }

  // src/core/storage.js
  function hasGmStorage() {
    return typeof GM_getValue === "function" && typeof GM_setValue === "function";
  }
  function readSecret(key, fallback) {
    if (typeof GM_getValue !== "function") return fallback;
    try {
      const value = GM_getValue(key, fallback);
      return value === void 0 ? fallback : value;
    } catch (error) {
      console.warn("[karakeep] GM_getValue failed", error);
      return fallback;
    }
  }
  function writeSecret(key, value) {
    if (typeof GM_setValue !== "function") return false;
    try {
      GM_setValue(key, value);
      return true;
    } catch (error) {
      console.warn("[karakeep] GM_setValue failed", error);
      return false;
    }
  }
  function readStorage(key, fallback) {
    if (hasGmStorage()) return readSecret(key, fallback);
    try {
      const raw = window.localStorage.getItem(`karakeep:${key}`);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }
  function writeStorage(key, value) {
    if (writeSecret(key, value)) return;
    try {
      window.localStorage.setItem(`karakeep:${key}`, JSON.stringify(value));
    } catch (error) {
      console.warn("[karakeep] localStorage write failed", error);
    }
  }

  // src/core/saved.js
  var SAVED_KEY = "karakeep.saved";
  var MAX_ENTRIES = 2e3;
  function load() {
    const raw = readStorage(SAVED_KEY, {});
    return raw && typeof raw === "object" && !Array.isArray(raw) ? { ...raw } : {};
  }
  function isLegacyLocalEntry(entry) {
    return typeof entry?.id === "string" && entry.id.startsWith("local:");
  }
  function isSavedForMode(key, mode = "karakeep") {
    const entry = load()[key];
    if (!entry) return false;
    if (mode === "local") {
      return Boolean(entry.localPath || isLegacyLocalEntry(entry));
    }
    return Boolean(entry.id && !isLegacyLocalEntry(entry));
  }
  function getKarakeepBookmarkId(key) {
    const entry = load()[key];
    if (!entry?.id || isLegacyLocalEntry(entry)) return void 0;
    return entry.id;
  }
  function markSaved(key, ref, optionsOrNow = Date.now()) {
    const options = typeof optionsOrNow === "number" ? { now: optionsOrNow, mode: "karakeep" } : {
      now: optionsOrNow?.now ?? Date.now(),
      mode: optionsOrNow?.mode === "local" ? "local" : "karakeep"
    };
    const savedImages = load();
    const prev = savedImages[key] && typeof savedImages[key] === "object" ? { ...savedImages[key] } : {};
    if (isLegacyLocalEntry(prev)) {
      prev.localPath = prev.localPath || prev.id.slice("local:".length);
      delete prev.id;
    }
    if (options.mode === "local") {
      savedImages[key] = { ...prev, at: options.now, localPath: ref };
    } else {
      savedImages[key] = { ...prev, at: options.now, id: ref };
    }
    const keys = Object.keys(savedImages);
    if (keys.length > MAX_ENTRIES) {
      keys.sort((a, b) => (savedImages[a]?.at || 0) - (savedImages[b]?.at || 0));
      for (const stale of keys.slice(0, keys.length - MAX_ENTRIES)) {
        delete savedImages[stale];
      }
    }
    writeStorage(SAVED_KEY, savedImages);
  }
  function resetSaved() {
    writeStorage(SAVED_KEY, {});
  }
  function exportSaved() {
    return load();
  }
  function importSaved(entries) {
    if (!entries || typeof entries !== "object" || Array.isArray(entries)) {
      return false;
    }
    const merged = load();
    for (const [key, entry] of Object.entries(entries)) {
      if (!key || !entry || typeof entry !== "object" || Array.isArray(entry)) {
        continue;
      }
      const clean = {};
      if (typeof entry.id === "string" && entry.id) clean.id = entry.id;
      if (typeof entry.localPath === "string" && entry.localPath) {
        clean.localPath = entry.localPath;
      }
      if (!clean.id && !clean.localPath) continue;
      clean.at = typeof entry.at === "number" && Number.isFinite(entry.at) ? entry.at : Date.now();
      merged[key] = { ...merged[key], ...clean };
    }
    const keys = Object.keys(merged);
    if (keys.length > MAX_ENTRIES) {
      keys.sort((a, b) => (merged[a]?.at || 0) - (merged[b]?.at || 0));
      for (const stale of keys.slice(0, keys.length - MAX_ENTRIES)) {
        delete merged[stale];
      }
    }
    writeStorage(SAVED_KEY, merged);
    return true;
  }

  // src/core/config.js
  var CONFIG_KEY = "karakeep.config";
  var HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
  var RESERVED_HEADERS = /* @__PURE__ */ new Set([
    "authorization",
    "content-type",
    "content-length",
    "host"
  ]);
  var LOCAL_HOSTS = /* @__PURE__ */ new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
  function readStoredConfig() {
    return normalizeConfig(readSecret(CONFIG_KEY, null));
  }
  var config = readStoredConfig();
  function getConfig() {
    if (hasGmStorage()) {
      config = readStoredConfig();
    }
    return config;
  }
  function getDefaultList(pluginId) {
    const entry = getConfig()?.lists?.[pluginId];
    return entry?.id ? entry : void 0;
  }
  function isExplicitInbox(pluginId) {
    return Boolean(getConfig()?.lists?.[pluginId]?.inbox);
  }
  function setDefaultList(pluginId, list, { clear = false } = {}) {
    if (!pluginId) return false;
    const current = getConfig();
    const lists = { ...current?.lists };
    if (list?.id) {
      lists[pluginId] = { id: list.id, name: list.name ?? "" };
    } else if (clear) {
      delete lists[pluginId];
    } else {
      lists[pluginId] = { inbox: true };
    }
    return saveConfig({ lists });
  }
  function normalizeServerUrl(raw) {
    if (typeof raw !== "string") return "";
    let url;
    try {
      url = new URL(raw.trim());
    } catch {
      return "";
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") return "";
    if (!url.hostname || url.username || url.password || url.search || url.hash) {
      return "";
    }
    const path = url.pathname.replace(/\/+$/, "");
    return `${url.origin}${path}`;
  }
  function isInsecureRemoteServer(server) {
    try {
      const url = new URL(server);
      return url.protocol === "http:" && !LOCAL_HOSTS.has(url.hostname.toLowerCase());
    } catch {
      return false;
    }
  }
  function normalizeCustomHeaders(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const headers = {};
    for (const [rawName, rawValue] of Object.entries(raw)) {
      const name = rawName.trim();
      if (!name || !HEADER_NAME.test(name)) continue;
      if (RESERVED_HEADERS.has(name.toLowerCase())) continue;
      if (typeof rawValue !== "string") continue;
      if (/[\r\n\0]/.test(rawValue)) continue;
      const value = rawValue.trim();
      if (!value) continue;
      headers[name] = value;
    }
    return headers;
  }
  function parseCustomHeadersJson(text) {
    const trimmed = typeof text === "string" ? text.trim() : "";
    if (!trimmed) return { ok: true, headers: {} };
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return {
        ok: false,
        error: 'Extra headers must be valid JSON (e.g. {"CF-Access-Client-Id": "..."}).'
      };
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, error: "Extra headers must be a JSON object." };
    }
    const headers = {};
    for (const [rawName, rawValue] of Object.entries(parsed)) {
      const name = rawName.trim();
      if (!name || !HEADER_NAME.test(name)) {
        return { ok: false, error: `Invalid header name: "${rawName}".` };
      }
      if (RESERVED_HEADERS.has(name.toLowerCase())) {
        return {
          ok: false,
          error: `Header "${name}" is managed automatically and cannot be overridden.`
        };
      }
      if (typeof rawValue !== "string" || /[\r\n\0]/.test(rawValue)) {
        return {
          ok: false,
          error: `Header "${name}" must have a single-line string value.`
        };
      }
      const value = rawValue.trim();
      if (!value) {
        return { ok: false, error: `Header "${name}" cannot be empty.` };
      }
      headers[name] = value;
    }
    return { ok: true, headers };
  }
  function normalizeConfig(raw) {
    if (!raw || typeof raw !== "object") return null;
    const server = normalizeServerUrl(raw.server);
    const apiKey = typeof raw.apiKey === "string" ? raw.apiKey.trim() : "";
    if (!server || !apiKey) return null;
    return {
      server,
      apiKey,
      lists: normalizeLists(raw.lists),
      customHeaders: normalizeCustomHeaders(raw.customHeaders)
    };
  }
  function normalizeLists(raw) {
    if (!raw || typeof raw !== "object") return {};
    const lists = {};
    for (const [pluginId, entry] of Object.entries(raw)) {
      if (!pluginId || !entry || typeof entry !== "object") continue;
      if (entry.inbox === true) {
        lists[pluginId] = { inbox: true };
        continue;
      }
      if (typeof entry.id !== "string" || !entry.id) continue;
      lists[pluginId] = {
        id: entry.id,
        name: typeof entry.name === "string" ? entry.name : ""
      };
    }
    return lists;
  }
  function saveConfig(partial) {
    const latest = hasGmStorage() ? readStoredConfig() : config;
    const normalized = normalizeConfig({ ...latest, ...partial });
    if (!normalized) return false;
    const contextChanged = !latest || latest.server !== normalized.server || latest.apiKey !== normalized.apiKey;
    if (contextChanged && partial.lists === void 0) {
      normalized.lists = {};
    }
    const previous = config;
    if (!writeSecret(CONFIG_KEY, normalized)) {
      config = previous;
      return false;
    }
    config = normalized;
    if (contextChanged) {
      resetSaved();
    }
    return true;
  }

  // src/core/destination.js
  var DESTINATIONS_KEY = "karakeep.destinations";
  var UNSAFE_SEGMENT_CHARS = /[<>:"|?*]|\p{Cc}|\p{Cf}/gu;
  function sanitizeFolderPath(raw) {
    if (typeof raw !== "string") return "";
    return raw.replace(/\\/g, "/").split("/").map(
      (segment) => segment.replace(UNSAFE_SEGMENT_CHARS, "").trim().replace(/^\.+|\.+$/g, "")
    ).filter(
      (segment) => segment.length > 0 && segment !== "." && segment !== ".."
    ).join("/");
  }
  var UNSAFE_TEMPLATE_CHARS = /[<>:"|?*\\/]|\p{Cc}|\p{Cf}/gu;
  function sanitizeFilenameTemplate(raw) {
    if (typeof raw !== "string") return "";
    return raw.replace(UNSAFE_TEMPLATE_CHARS, "").replace(/\s+/g, " ").trim().slice(0, 120);
  }
  function normalizeDestination(raw, pluginId) {
    const defaultFolder = sanitizeFolderPath(pluginId || "");
    const defaults = {
      mode: "karakeep",
      folder: defaultFolder,
      filenameTemplate: "",
      gallerySubfolders: false,
      karakeepListMode: "default",
      autoTag: false,
      syncNativeSave: true
    };
    if (!raw || typeof raw !== "object") {
      return defaults;
    }
    return {
      mode: raw.mode === "local" ? "local" : "karakeep",
      folder: typeof raw.folder === "string" ? sanitizeFolderPath(raw.folder) : defaultFolder,
      filenameTemplate: sanitizeFilenameTemplate(raw.filenameTemplate),
      gallerySubfolders: raw.gallerySubfolders === true,
      karakeepListMode: raw.karakeepListMode === "collection" ? "collection" : "default",
      autoTag: raw.autoTag === true,
      syncNativeSave: raw.syncNativeSave !== false
    };
  }
  function loadAll() {
    const raw = readStorage(DESTINATIONS_KEY, {});
    return raw && typeof raw === "object" && !Array.isArray(raw) ? { ...raw } : {};
  }
  function getDestination(pluginId) {
    if (!pluginId) {
      return normalizeDestination(null, "");
    }
    return normalizeDestination(loadAll()[pluginId], pluginId);
  }
  function exportAllDestinations() {
    const all = loadAll();
    const clean = {};
    for (const [pluginId, raw] of Object.entries(all)) {
      if (!pluginId || !raw || typeof raw !== "object") continue;
      clean[pluginId] = normalizeDestination(raw, pluginId);
    }
    return clean;
  }
  function importAllDestinations(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
    const current = loadAll();
    for (const [pluginId, entry] of Object.entries(raw)) {
      if (!pluginId || typeof pluginId !== "string") continue;
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      current[pluginId] = normalizeDestination(entry, pluginId);
    }
    writeStorage(DESTINATIONS_KEY, current);
    return true;
  }
  function setDestination(pluginId, update) {
    if (!pluginId) return null;
    const all = loadAll();
    const current = normalizeDestination(all[pluginId], pluginId);
    const next = normalizeDestination({ ...current, ...update }, pluginId);
    all[pluginId] = next;
    writeStorage(DESTINATIONS_KEY, all);
    return next;
  }

  // src/core/http.js
  var FETCH_TIMEOUT_MS = 3e4;
  var SaveError = class extends Error {
    constructor(code, message, detail, retryable, status) {
      super(message);
      this.name = "SaveError";
      this.code = code;
      this.detail = detail || "";
      this.retryable = retryable === true;
      this.status = status;
    }
  };
  function headerValue(rawHeaders, name) {
    if (!rawHeaders) return "";
    const target = name.toLowerCase();
    for (const line of String(rawHeaders).split(/\r?\n/)) {
      const separator = line.indexOf(":");
      if (separator === -1) continue;
      if (line.slice(0, separator).trim().toLowerCase() === target) {
        return line.slice(separator + 1).trim();
      }
    }
    return "";
  }
  function parseErrorText(text) {
    if (!text) return "";
    try {
      const parsed = JSON.parse(text);
      const candidates = [parsed?.error, parsed?.error?.message, parsed?.message];
      for (const candidate of candidates) {
        if (typeof candidate === "string" && candidate) {
          return candidate.slice(0, 300);
        }
      }
    } catch {
    }
    return String(text).slice(0, 300);
  }
  function httpError(status, detail) {
    if (status === 0) {
      return new SaveError(
        "network",
        "Couldn't reach Karakeep",
        detail,
        false,
        0
      );
    }
    if (status === 401) {
      return new SaveError("auth", "Sign in to Karakeep", detail, false, 401);
    }
    if (status === 403) {
      return /scope/i.test(detail) ? new SaveError("auth", "API key is missing a scope", detail, false, 403) : new SaveError(
        "other",
        "Karakeep refused the request",
        detail,
        false,
        403
      );
    }
    if (status === 404) {
      return new SaveError(
        "not_found",
        "Karakeep endpoint or item was not found",
        detail,
        false,
        404
      );
    }
    if (status === 413) {
      return new SaveError(
        "too_large",
        "Image is too large for Karakeep",
        detail,
        true,
        413
      );
    }
    if (status === 429) {
      return new SaveError("rate_limited", "Too many saves", detail, false, 429);
    }
    if (status === 400) {
      return new SaveError(
        "unsupported",
        "Karakeep rejected the request",
        detail,
        false,
        400
      );
    }
    return new SaveError(
      "other",
      "Karakeep request failed",
      detail,
      false,
      status
    );
  }
  function hasGmRequest() {
    return typeof GM_xmlhttpRequest === "function";
  }
  function gmRequest(options) {
    return new Promise((resolve, reject) => {
      try {
        GM_xmlhttpRequest({
          method: options.method || "GET",
          url: options.url,
          headers: options.headers || {},
          data: options.data,
          responseType: options.responseType || "text",
          anonymous: true,
          timeout: FETCH_TIMEOUT_MS,
          onload: resolve,
          onerror: () => reject(new SaveError("network", "Couldn't reach Karakeep")),
          ontimeout: () => reject(new SaveError("network", "The request timed out")),
          onabort: () => reject(new SaveError("network", "The request was aborted"))
        });
      } catch (error) {
        reject(
          new SaveError("network", error?.message || "Couldn't reach Karakeep")
        );
      }
    });
  }
  async function apiRequest(options) {
    if (!hasGmRequest()) {
      throw new SaveError(
        "grant_missing",
        "This userscript manager isn't providing GM_xmlhttpRequest. Enable the grant and reload."
      );
    }
    const response = await gmRequest(options);
    return { status: response.status, text: response.responseText || "" };
  }
  async function apiJson(options) {
    const { status, text } = await apiRequest(options);
    if (status < 200 || status >= 300) {
      throw httpError(status, parseErrorText(text));
    }
    try {
      return JSON.parse(text);
    } catch {
      throw new SaveError("other", "Karakeep returned an unexpected response");
    }
  }

  // src/core/download.js
  var FORMAT_TO_EXT = {
    jpg: ".jpg",
    jpeg: ".jpg",
    png: ".png",
    webp: ".webp",
    gif: ".gif",
    mp4: ".mp4"
  };
  var EXT_TO_CONTENT_TYPE = {
    ".jpg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".mp4": "video/mp4"
  };
  function hasGmDownload() {
    return typeof GM_download === "function";
  }
  function inferExtensionFromUrl(rawUrl, mediaType) {
    if (mediaType === "video") return ".mp4";
    try {
      const url = new URL(rawUrl);
      const queryFormat = (url.searchParams.get("format") || "").toLowerCase();
      if (FORMAT_TO_EXT[queryFormat]) return FORMAT_TO_EXT[queryFormat];
      const lastSegment = (url.pathname.split("/").pop() || "").split(":")[0];
      const dot = lastSegment.lastIndexOf(".");
      if (dot > 0) {
        const ext = lastSegment.slice(dot + 1).toLowerCase();
        if (FORMAT_TO_EXT[ext]) return FORMAT_TO_EXT[ext];
      }
    } catch {
    }
    return ".jpg";
  }
  function buildDownloadPath({
    folder,
    filenameTemplate,
    gallerySubfolder,
    title,
    url,
    mediaType,
    meta,
    index
  }) {
    const ext = inferExtensionFromUrl(url, mediaType);
    const contentType = EXT_TO_CONTENT_TYPE[ext];
    const templateContext = {
      ...meta,
      title,
      index
    };
    let fileName;
    if (typeof filenameTemplate === "string" && filenameTemplate.trim()) {
      const renderedStem = renderPathTemplate(filenameTemplate, templateContext, {
        allowSlashes: false,
        maxLength: 80
      });
      if (renderedStem) {
        fileName = `${renderedStem}${ext}`;
      }
    }
    if (!fileName) {
      fileName = buildFileName(
        title,
        contentType,
        mediaType === "video" ? "video" : "image"
      );
    }
    const safeFile = fileName.replace(/[\\/]/g, "_");
    const renderedFolder = typeof folder === "string" && folder.includes("{") ? renderPathTemplate(folder, templateContext, { allowSlashes: true }) : folder;
    const parts = [];
    const safeFolder = sanitizeFolderPath(renderedFolder);
    if (safeFolder) parts.push(safeFolder);
    if (gallerySubfolder) {
      const safeGallery = sanitizeFolderPath(slugify(gallerySubfolder, 60));
      if (safeGallery) parts.push(safeGallery);
    }
    parts.push(safeFile);
    return parts.join("/");
  }
  function gmDownloadOnce({ url, name, mediaType }) {
    if (!hasGmDownload()) {
      return Promise.reject(
        new SaveError(
          "grant_missing",
          "This userscript manager isn't providing GM_download. Enable the grant and reload."
        )
      );
    }
    return new Promise((resolve, reject) => {
      try {
        const options = {
          url,
          name,
          saveAs: false,
          timeout: FETCH_TIMEOUT_MS,
          onload: () => resolve(),
          onerror: (detail) => {
            const reason = typeof detail?.error === "string" ? detail.error : typeof detail?.details === "string" ? detail.details : "";
            reject(
              new SaveError(
                "network",
                reason ? `Download failed (${reason})` : "Couldn't download file",
                reason,
                true
              )
            );
          },
          ontimeout: () => reject(new SaveError("network", "The download timed out", "", true))
        };
        if (mediaType !== "video") {
          options.headers = {
            Accept: "image/jpeg,image/png,image/webp,image/gif"
          };
        }
        GM_download(options);
      } catch (error) {
        reject(
          new SaveError(
            "network",
            error?.message || "Couldn't start download",
            "",
            false
          )
        );
      }
    });
  }
  async function performLocalSave({
    candidates,
    imageKey,
    title,
    folder,
    filenameTemplate,
    gallerySubfolder,
    meta,
    index,
    mediaType = "image",
    downloadFile = gmDownloadOnce
  }) {
    if (!candidates || candidates.length === 0) {
      return {
        ok: false,
        code: "unsupported",
        message: "No downloadable media URL found"
      };
    }
    let lastError = null;
    for (const url of candidates) {
      const path = buildDownloadPath({
        folder,
        filenameTemplate,
        gallerySubfolder,
        title,
        url,
        mediaType,
        meta,
        index
      });
      try {
        await downloadFile({ url, name: path, mediaType });
        markSaved(imageKey, path, { mode: "local" });
        return { ok: true, path };
      } catch (error) {
        lastError = error;
        if (!(error instanceof SaveError) || !error.retryable) {
          break;
        }
        console.warn(
          `[karakeep] trying a smaller local download copy after ${error.code}: ${url}`
        );
      }
    }
    if (lastError instanceof SaveError) {
      return {
        ok: false,
        code: lastError.code,
        message: lastError.message
      };
    }
    console.error("[karakeep] local download failed", lastError);
    return { ok: false, code: "other", message: "Couldn't download file" };
  }

  // src/core/karakeep.js
  var IMAGE_ACCEPT = "image/jpeg,image/png,image/webp,image/gif";
  var SUPPORTED_IMAGE_TYPES = /* @__PURE__ */ new Set([
    "image/jpeg",
    "image/png",
    "image/gif",
    "image/webp"
  ]);
  function requireConfig(candidate) {
    const config2 = candidate ?? getConfig();
    if (!config2) throw new SaveError("auth", "Not configured");
    return config2;
  }
  function apiHeaders(config2, extra = {}) {
    return {
      ...config2.customHeaders,
      ...extra,
      Authorization: `Bearer ${config2.apiKey}`
    };
  }
  async function testConnection(candidate) {
    const config2 = requireConfig(candidate);
    try {
      const user = await apiJson({
        method: "GET",
        url: `${config2.server}/api/v1/users/me`,
        headers: apiHeaders(config2)
      });
      return user?.email || user?.name || user?.id || "connected";
    } catch (error) {
      if (error instanceof SaveError && error.status === 403 && /scope/i.test(error.detail)) {
        await apiJson({
          method: "GET",
          url: `${config2.server}/api/v1/bookmarks?limit=1`,
          headers: apiHeaders(config2)
        });
        return "connected";
      }
      throw error;
    }
  }
  function describeTestError(error) {
    if (error instanceof SaveError) {
      if (error.code === "grant_missing") return error.message;
      if (error.code === "auth") {
        if (error.status === 403 && error.detail) return error.detail;
        return "That API key was rejected.";
      }
      return `${error.message}${error.detail ? `: ${error.detail}` : ""}`;
    }
    console.warn("[karakeep] connection test failed", error);
    return "Couldn't reach the server. Check the URL and your network.";
  }
  function validateImage(blob, contentType) {
    const type = String(blob.type || contentType || "").split(";")[0].trim().toLowerCase();
    if (type && !SUPPORTED_IMAGE_TYPES.has(type)) {
      throw new SaveError("unsupported", "Unsupported image format", type);
    }
    if (!blob.size) {
      throw new SaveError("network", "The image was empty");
    }
    return { blob, contentType: type };
  }
  async function downloadImage(imageUrl) {
    try {
      return await downloadImageOnce(imageUrl);
    } catch (error) {
      if (error instanceof SaveError && error.code !== "grant_missing") {
        error.retryable = true;
      }
      throw error;
    }
  }
  async function downloadImageOnce(imageUrl) {
    if (!hasGmRequest()) {
      throw new SaveError(
        "grant_missing",
        "This userscript manager isn't providing GM_xmlhttpRequest. Enable the grant and reload."
      );
    }
    let response;
    try {
      response = await gmRequest({
        url: imageUrl,
        headers: { Accept: IMAGE_ACCEPT },
        responseType: "blob"
      });
    } catch (error) {
      console.warn("[karakeep] image download failed", error);
      throw new SaveError("network", "Couldn't download the image");
    }
    if (response.status === 0) {
      throw new SaveError("network", "Couldn't download the image");
    }
    if (response.status < 200 || response.status >= 300) {
      throw new SaveError(
        "network",
        `Couldn't download the image (${response.status})`
      );
    }
    const headerType = headerValue(response.responseHeaders, "content-type");
    if (response.response instanceof Blob) {
      return validateImage(response.response, headerType);
    }
    if (response.response instanceof ArrayBuffer) {
      return validateImage(
        new Blob([response.response], { type: headerType }),
        headerType
      );
    }
    throw new SaveError("network", "Unexpected image response");
  }
  function randomBoundaryToken() {
    if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
      const bytes = new Uint8Array(12);
      crypto.getRandomValues(bytes);
      return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    }
    return `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 10)}`;
  }
  function buildMultipartBody(blob, fileName, contentType) {
    const boundary = `----karakeep${randomBoundaryToken()}`;
    const safeName = String(fileName).replace(/["\\\r\n]/g, "_");
    const rawType = String(contentType || "").trim();
    const safeType = /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i.test(rawType) ? rawType : "application/octet-stream";
    const head = `--${boundary}\r
Content-Disposition: form-data; name="file"; filename="${safeName}"\r
Content-Type: ${safeType}\r
\r
`;
    const tail = `\r
--${boundary}--\r
`;
    return {
      body: new Blob([head, blob, tail]),
      contentType: `multipart/form-data; boundary=${boundary}`
    };
  }
  async function uploadAsset(blob, fileName, contentType, candidate) {
    const config2 = requireConfig(candidate);
    const multipart = buildMultipartBody(blob, fileName, contentType);
    let body;
    try {
      body = await apiJson({
        method: "POST",
        url: `${config2.server}/api/assets`,
        headers: apiHeaders(config2, { "Content-Type": multipart.contentType }),
        data: multipart.body
      });
    } catch (error) {
      if (error instanceof SaveError && error.status === 400) {
        error.retryable = true;
      }
      throw error;
    }
    if (!body?.assetId) {
      throw new SaveError("other", "Upload returned no asset id");
    }
    return body;
  }
  async function createBookmark(options, candidate) {
    const config2 = requireConfig(candidate);
    let body;
    try {
      body = await apiJson({
        method: "POST",
        url: `${config2.server}/api/v1/bookmarks`,
        headers: apiHeaders(config2, { "Content-Type": "application/json" }),
        data: JSON.stringify({
          type: "asset",
          assetType: "image",
          assetId: options.assetId,
          fileName: options.fileName,
          title: options.title,
          sourceUrl: options.sourceUrl,
          note: options.sourceUrl,
          source: "api"
        })
      });
    } catch (error) {
      if (error instanceof SaveError && error.status === 400) {
        throw new SaveError(
          "unsupported",
          "This server rejected the image bookmark (asset bookmarks may not be supported)",
          error.detail,
          false,
          400
        );
      }
      throw error;
    }
    if (!body?.id) {
      throw new SaveError("other", "Bookmark was created without an id");
    }
    return body;
  }
  async function fetchLists(candidate) {
    const config2 = requireConfig(candidate);
    let body;
    try {
      body = await apiJson({
        method: "GET",
        url: `${config2.server}/api/v1/lists`,
        headers: apiHeaders(config2)
      });
    } catch (error) {
      if (error instanceof SaveError && error.status === 404) {
        throw new SaveError(
          "not_found",
          "This Karakeep server doesn't support lists.",
          error.detail,
          false,
          404
        );
      }
      throw error;
    }
    const lists = Array.isArray(body?.lists) ? body.lists : [];
    return lists.filter((list) => list && (list.type ?? "manual") === "manual").filter((list) => {
      const role = list.userRole ?? "owner";
      return role === "owner" || role === "editor";
    }).sort((a, b) => String(a.name).localeCompare(String(b.name)));
  }
  var LISTS_CACHE_TTL_MS = 6e4;
  var MAX_LIST_NAME_LENGTH = 100;
  var listsCache = null;
  function clearListsCache() {
    listsCache = null;
  }
  function normalizeListName(raw) {
    if (typeof raw !== "string") return "";
    return raw.replace(/\s+/g, " ").trim().slice(0, MAX_LIST_NAME_LENGTH).trim();
  }
  async function createList(options, candidate) {
    const config2 = requireConfig(candidate);
    const name = normalizeListName(options?.name);
    if (!name) {
      throw new SaveError("unsupported", "List name cannot be empty");
    }
    const icon = typeof options?.icon === "string" && options.icon.trim() ? options.icon.trim() : "\u{1F4CC}";
    const body = await apiJson({
      method: "POST",
      url: `${config2.server}/api/v1/lists`,
      headers: apiHeaders(config2, { "Content-Type": "application/json" }),
      data: JSON.stringify({
        name,
        icon,
        type: "manual"
      })
    });
    if (!body?.id) {
      throw new SaveError("other", "List was created without an id");
    }
    return body;
  }
  async function findOrCreateListByName(rawName, { icon = "\u{1F4CC}", forceRefresh = false } = {}, candidate) {
    const config2 = requireConfig(candidate);
    const name = normalizeListName(rawName);
    if (!name) {
      throw new SaveError("unsupported", "List name cannot be empty");
    }
    const cacheKey = `${config2.server}\0${config2.apiKey}`;
    const now = Date.now();
    let lists;
    if (!forceRefresh && listsCache && listsCache.key === cacheKey && now - listsCache.fetchedAt < LISTS_CACHE_TTL_MS) {
      lists = listsCache.lists;
    } else {
      lists = await fetchLists(config2);
      listsCache = { key: cacheKey, fetchedAt: now, lists: [...lists] };
    }
    const targetLower = name.toLowerCase();
    const match = lists.find(
      (list) => normalizeListName(list?.name).toLowerCase() === targetLower
    );
    if (match) {
      return { list: match, created: false };
    }
    const created = await createList({ name, icon }, config2);
    if (listsCache && listsCache.key === cacheKey) {
      listsCache.lists.push(created);
    }
    return { list: created, created: true };
  }
  async function addBookmarkToList(listId, bookmarkId, candidate) {
    const config2 = requireConfig(candidate);
    const { status, text } = await apiRequest({
      method: "PUT",
      url: `${config2.server}/api/v1/lists/${encodeURIComponent(listId)}/bookmarks/${encodeURIComponent(bookmarkId)}`,
      headers: apiHeaders(config2)
    });
    if (status < 200 || status >= 300) {
      throw httpError(status, parseErrorText(text));
    }
  }
  async function attachTagsToBookmark(bookmarkId, tagNames, candidate) {
    const cleanTags = (tagNames || []).map((name) => String(name || "").trim()).filter(Boolean);
    if (cleanTags.length === 0) return;
    const config2 = requireConfig(candidate);
    const { status, text } = await apiRequest({
      method: "POST",
      url: `${config2.server}/api/v1/bookmarks/${encodeURIComponent(bookmarkId)}/tags`,
      headers: apiHeaders(config2, { "Content-Type": "application/json" }),
      data: JSON.stringify({
        tags: cleanTags.map((tagName) => ({ tagName, attachedBy: "human" }))
      })
    });
    if (status < 200 || status >= 300) {
      throw httpError(status, parseErrorText(text));
    }
  }

  // src/core/ui.js
  var SVG_NS = "http://www.w3.org/2000/svg";
  var ICON_SPECS = {
    idle: {
      paths: [
        "M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z",
        "M12 7v6",
        "M9 10h6"
      ]
    },
    saving: {
      className: "spin",
      paths: ["M21 12a9 9 0 1 1-6.22-8.56"]
    },
    saved: {
      paths: ["M20 6L9 17l-5-5"]
    },
    error: {
      circles: [{ cx: "12", cy: "12", r: "9" }],
      paths: ["M12 8v5", "M12 16.5h.01"]
    }
  };
  function createIcon(state) {
    const spec = ICON_SPECS[state] || ICON_SPECS.idle;
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    if (spec.className) svg.setAttribute("class", spec.className);
    for (const c of spec.circles || []) {
      const circle = document.createElementNS(SVG_NS, "circle");
      circle.setAttribute("cx", c.cx);
      circle.setAttribute("cy", c.cy);
      circle.setAttribute("r", c.r);
      svg.append(circle);
    }
    for (const d of spec.paths) {
      const path = document.createElementNS(SVG_NS, "path");
      path.setAttribute("d", d);
      svg.append(path);
    }
    return svg;
  }
  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [key, value] of Object.entries(attrs)) {
        if (value === void 0 || value === false) continue;
        if (key === "className") node.className = value;
        else node.setAttribute(key, value === true ? "" : String(value));
      }
    }
    for (const child of children) {
      if (child !== void 0 && child !== null) node.append(child);
    }
    return node;
  }
  var TITLES = {
    idle: "Save image to Karakeep (right-click for list)",
    saving: "Saving to Karakeep\u2026",
    saved: "Saved to Karakeep",
    error: "Couldn't save image"
  };
  var STYLES = `
  .ks-button {
    position: fixed;
    display: flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    width: 36px;
    height: 36px;
    padding: 0;
    border: 0;
    border-radius: 10px;
    background: rgba(20, 20, 22, 0.92);
    color: #fff;
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.35);
    cursor: pointer;
    opacity: 0;
    pointer-events: none;
    transition: opacity 120ms ease, background 120ms ease;
    font: inherit;
  }
  .ks-button.visible { opacity: 1; pointer-events: auto; }
  .ks-button[data-state="saved"] { background: #2e7d32; }
  .ks-button[data-state="error"] { background: #b3261e; }
  .ks-button svg { width: 18px; height: 18px; }
  .ks-button .spin { animation: ks-spin 800ms linear infinite; }
  @keyframes ks-spin { to { transform: rotate(360deg); } }

  .ks-panel {
    position: fixed;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    display: none;
    box-sizing: border-box;
    width: min(340px, calc(100vw - 32px));
    padding: 16px;
    border-radius: 14px;
    background: #17171a;
    color: #f2f2f3;
    box-shadow: 0 24px 70px rgba(0, 0, 0, 0.55);
    font: 13px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  }
  .ks-panel.visible { display: block; }
  .ks-panel-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 12px;
    font-size: 14px;
    font-weight: 600;
  }
  .ks-close {
    border: 0;
    background: none;
    color: #a1a1a6;
    font-size: 18px;
    line-height: 1;
    cursor: pointer;
    padding: 2px 6px;
    border-radius: 6px;
  }
  .ks-close:hover { background: rgba(255, 255, 255, 0.08); color: #fff; }
  .ks-field { display: block; margin-bottom: 10px; }
  .ks-field span {
    display: block;
    margin-bottom: 4px;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.03em;
    text-transform: uppercase;
    color: #a1a1a6;
  }
  .ks-input {
    box-sizing: border-box;
    width: 100%;
    padding: 8px 10px;
    border: 1px solid #34343a;
    border-radius: 8px;
    background: #0f0f11;
    color: #f2f2f3;
    font: inherit;
    outline: none;
  }
  .ks-input:focus { border-color: #6b6b75; }
  .ks-select {
    box-sizing: border-box;
    width: 100%;
    padding: 8px 10px;
    border: 1px solid #34343a;
    border-radius: 8px;
    background: #0f0f11;
    color: #f2f2f3;
    font: inherit;
    outline: none;
  }
  .ks-section.hidden { display: none; }
  .ks-preview {
    margin: -4px 0 10px;
    font-size: 11px;
    color: #9ec5ff;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    word-break: break-all;
  }
  .ks-actions { display: flex; gap: 8px; margin-top: 12px; }
  .ks-primary {
    flex: 1;
    padding: 8px 12px;
    border: 0;
    border-radius: 8px;
    background: #f2f2f3;
    color: #101012;
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  .ks-primary:disabled { opacity: 0.6; cursor: default; }
  .ks-status {
    min-height: 16px;
    margin-top: 10px;
    font-size: 12px;
    color: #a1a1a6;
  }
  .ks-status[data-tone="ok"] { color: #7bd88f; }
  .ks-status[data-tone="error"] { color: #ff8a80; }
  .ks-status[data-tone="warn"] { color: #ffd166; }
  .ks-warn {
    display: none;
    margin: -4px 0 10px;
    font-size: 11px;
    color: #ffd166;
  }
  .ks-warn.visible { display: block; }
  .ks-link {
    display: none;
    margin-bottom: 10px;
    font-size: 12px;
    color: #9ec5ff;
    text-decoration: none;
  }
  .ks-link.visible { display: inline-block; }
  .ks-link:hover { text-decoration: underline; }
  .ks-advanced {
    margin: 8px 0 4px;
    font-size: 12px;
    color: #a1a1a6;
  }
  .ks-advanced summary {
    cursor: pointer;
    user-select: none;
    margin-bottom: 6px;
  }
  .ks-textarea {
    box-sizing: border-box;
    width: 100%;
    min-height: 60px;
    padding: 8px 10px;
    border: 1px solid #34343a;
    border-radius: 8px;
    background: #0f0f11;
    color: #f2f2f3;
    font: 12px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace;
    resize: vertical;
    outline: none;
  }
  .ks-textarea:focus { border-color: #6b6b75; }
  .ks-checkbox {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    margin: 10px 0 6px;
    font-size: 12px;
    line-height: 1.4;
    color: #d8d8de;
    cursor: pointer;
    user-select: none;
  }
  .ks-checkbox.hidden { display: none; }
  .ks-checkbox input {
    margin: 2px 0 0;
    accent-color: #f2f2f3;
    cursor: pointer;
  }
  .ks-hint { margin: 10px 0 0; font-size: 11px; color: #7a7a82; }
  .ks-backup-row {
    display: flex;
    gap: 8px;
    margin-top: 6px;
  }
  .ks-secondary {
    flex: 1;
    padding: 7px 10px;
    border: 1px solid #34343a;
    border-radius: 8px;
    background: #1f1f24;
    color: #f2f2f3;
    font: 500 12px/1.2 inherit;
    cursor: pointer;
  }
  .ks-secondary:hover { background: #2a2a31; }
  .ks-menu-sep {
    height: 1px;
    margin: 5px 4px;
    background: rgba(255, 255, 255, 0.1);
  }
  .ks-panel { max-height: 85vh; overflow-y: auto; }
  .ks-notice {
    position: fixed;
    right: 16px;
    bottom: 16px;
    display: none;
    padding: 8px 12px;
    border-radius: 10px;
    background: rgba(23, 23, 26, 0.94);
    color: #f2f2f3;
    box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45);
    font: 12px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  }
  .ks-notice.visible { display: block; }
  .ks-sr-only {
    position: fixed;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }

  .ks-menu {
    position: fixed;
    display: none;
    box-sizing: border-box;
    min-width: 220px;
    max-width: 320px;
    max-height: 60vh;
    overflow-y: auto;
    padding: 6px;
    border-radius: 12px;
    background: #17171a;
    color: #f2f2f3;
    box-shadow: 0 18px 50px rgba(0, 0, 0, 0.55);
    font: 13px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  }
  .ks-menu.visible { display: block; }
  .ks-menu-header {
    padding: 6px 8px 8px;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.03em;
    text-transform: uppercase;
    color: #a1a1a6;
  }
  .ks-menu-item {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 7px 8px;
    border: 0;
    border-radius: 8px;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .ks-menu-item:hover,
  .ks-menu-item:focus-visible {
    background: rgba(255, 255, 255, 0.08);
    outline: none;
  }
  .ks-menu-check { flex: none; width: 14px; color: #7bd88f; }
  .ks-menu-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .ks-menu-note { padding: 8px; font-size: 12px; color: #a1a1a6; }
  .ks-menu-foot {
    margin-top: 6px;
    padding: 8px 8px 4px;
    border-top: 1px solid rgba(255, 255, 255, 0.08);
    font-size: 11px;
    color: #7a7a82;
  }

  @media (prefers-reduced-motion: reduce) {
    .ks-button { transition: none; }
    .ks-button .spin { animation-duration: 2s; }
  }
`;
  var BUTTON_SIZE = 36;
  var GAP = 8;
  var Overlay = class {
    constructor(handlers) {
      this.handlers = handlers;
      this.settingsOpen = false;
      this.menuOpen = false;
      this.menuRequestId = 0;
      this.noticeTimer = void 0;
      this.closeTimer = void 0;
      this.host = document.createElement("div");
      this.host.setAttribute("data-karakeep-image-saver", "");
      this.host.style.cssText = "position:fixed;left:0;top:0;width:0;height:0;z-index:2147483647;";
      this.shadow = this.host.attachShadow({ mode: "closed" });
      const style = document.createElement("style");
      style.textContent = STYLES;
      this.button = document.createElement("button");
      this.button.type = "button";
      this.button.className = "ks-button";
      this.button.dataset.state = "idle";
      this.button.replaceChildren(createIcon("idle"));
      this.button.title = TITLES.idle;
      this.button.setAttribute("aria-label", TITLES.idle);
      this.button.setAttribute("aria-hidden", "true");
      this.button.tabIndex = -1;
      this.liveRegion = document.createElement("div");
      this.liveRegion.className = "ks-sr-only";
      this.liveRegion.setAttribute("role", "status");
      this.liveRegion.setAttribute("aria-live", "polite");
      this.notice = document.createElement("div");
      this.notice.className = "ks-notice";
      this.notice.setAttribute("role", "status");
      this.panel = this.createPanel();
      this.menu = this.createMenu();
      for (const eventName of ["pointerdown", "mousedown", "mouseup"]) {
        this.button.addEventListener(eventName, (event) => {
          event.preventDefault();
          event.stopPropagation();
        });
      }
      this.button.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.handlers.onActivate();
      });
      this.button.addEventListener(
        "mouseenter",
        () => this.handlers.onHoverStart()
      );
      this.button.addEventListener(
        "mouseleave",
        () => this.handlers.onHoverEnd()
      );
      this.button.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        event.stopPropagation();
        void this.openMenu(event.clientX, event.clientY);
      });
      for (const eventName of ["pointerdown", "click"]) {
        this.panel.root.addEventListener(eventName, (event) => {
          event.stopPropagation();
        });
      }
      document.addEventListener(
        "keydown",
        (event) => {
          if (event.key !== "Escape") return;
          if (this.settingsOpen) this.closeSettings();
          if (this.menuOpen) this.closeMenu();
        },
        true
      );
      document.addEventListener(
        "pointerdown",
        (event) => {
          if (!this.menuOpen) return;
          if (event.composedPath().includes(this.host)) return;
          this.closeMenu();
        },
        true
      );
      this.shadow.append(
        style,
        this.button,
        this.menu,
        this.panel.root,
        this.notice,
        this.liveRegion
      );
    }
    createMenu() {
      const root = document.createElement("div");
      root.className = "ks-menu";
      root.setAttribute("role", "menu");
      root.setAttribute("aria-label", "Save to a Karakeep list");
      return root;
    }
    async openMenu(x2, y, menuActions = null) {
      if (this.settingsOpen) return;
      this.mount();
      this.menuOpen = true;
      this.menuActions = menuActions;
      const requestId = ++this.menuRequestId;
      this.handlers.onMenuOpen?.();
      const dest = getDestination(this.handlers.pluginId);
      if (dest.mode === "local") {
        this.renderLocalMenu(dest, menuActions);
        this.menu.classList.add("visible");
        this.positionMenu(x2, y);
        return;
      }
      this.renderMenuMessage("Loading lists\u2026");
      this.menu.classList.add("visible");
      this.positionMenu(x2, y);
      let lists;
      try {
        lists = await fetchLists();
      } catch (error) {
        if (!this.menuOpen || requestId !== this.menuRequestId) return;
        this.renderMenuError(error, menuActions);
        this.positionMenu(x2, y);
        return;
      }
      if (!this.menuOpen || requestId !== this.menuRequestId) return;
      this.renderMenuLists(lists, menuActions);
      this.positionMenu(x2, y);
    }
    appendQuickActions(container, menuActions, isLocal = false) {
      if (!menuActions) return;
      const items = [];
      if (typeof menuActions.onOpenOriginal === "function") {
        items.push(
          this.actionMenuItem(
            "Open full-res in new tab",
            () => menuActions.onOpenOriginal()
          )
        );
      }
      if (typeof menuActions.onForceSave === "function") {
        items.push(
          this.actionMenuItem(
            isLocal ? "Force re-download" : "Force re-save",
            () => menuActions.onForceSave()
          )
        );
      }
      if (typeof menuActions.onSaveAllSlides === "function") {
        items.push(
          this.actionMenuItem(
            "Save all slides in post",
            () => menuActions.onSaveAllSlides()
          )
        );
      }
      if (items.length === 0) return;
      const sep = document.createElement("div");
      sep.className = "ks-menu-sep";
      container.append(sep, ...items);
    }
    renderLocalMenu(dest, menuActions) {
      this.menu.textContent = "";
      const header = document.createElement("div");
      header.className = "ks-menu-header";
      header.textContent = "Local download";
      const note = document.createElement("div");
      note.className = "ks-menu-note";
      note.textContent = dest.folder ? `Folder: Downloads/${dest.folder}` : "Folder: Downloads";
      const body = document.createElement("div");
      body.append(
        this.actionMenuItem("Change folder / settings\u2026", () => {
          this.openSettings();
        }),
        this.actionMenuItem("Switch this site to Karakeep", () => {
          setDestination(this.handlers.pluginId, { mode: "karakeep" });
          this.handlers.onSettingsChanged();
          if (!getConfig()) {
            this.openSettings(
              "Switched to Karakeep. Enter your server URL and API key."
            );
          } else {
            this.showNotice("Switched this site back to Karakeep.");
          }
        })
      );
      this.appendQuickActions(body, menuActions, true);
      this.menu.append(header, note, body);
    }
    actionMenuItem(label, onClick) {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "ks-menu-item";
      item.setAttribute("role", "menuitem");
      const name = document.createElement("span");
      name.className = "ks-menu-label";
      name.textContent = label;
      item.append(name);
      item.addEventListener("pointerdown", (event) => event.stopPropagation());
      item.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.closeMenu();
        onClick();
      });
      return item;
    }
    closeMenu() {
      this.menuRequestId += 1;
      this.menuOpen = false;
      this.menu.classList.remove("visible");
      this.menu.textContent = "";
    }
    renderMenuMessage(message) {
      this.menu.textContent = "";
      const header = document.createElement("div");
      header.className = "ks-menu-header";
      header.textContent = "Save to list";
      const note = document.createElement("div");
      note.className = "ks-menu-note";
      note.textContent = message;
      this.menu.append(header, note);
    }
    renderMenuError(error, menuActions) {
      let message = "Couldn't load your lists.";
      const unconfigured = !getConfig();
      if (unconfigured) {
        message = "Set your Karakeep server and API key, or save locally.";
      } else if (error instanceof SaveError && error.code === "auth") {
        message = "Your API key needs the lists scopes (lists:read, lists:readwrite).";
      } else if (error instanceof SaveError) {
        message = error.message;
      }
      this.renderMenuMessage(message);
      if (unconfigured) {
        this.menu.append(
          this.actionMenuItem("Save locally to folder\u2026", () => {
            this.openSettings(void 0, "local");
          }),
          this.actionMenuItem("Configure Karakeep\u2026", () => {
            this.openSettings(void 0, "karakeep");
          })
        );
      }
      this.appendQuickActions(this.menu, menuActions, false);
    }
    renderMenuLists(lists, menuActions) {
      this.menu.textContent = "";
      const defaultList = getDefaultList(this.handlers.pluginId);
      const explicitInbox = isExplicitInbox(this.handlers.pluginId);
      const defaultListName = this.handlers.defaultListName || "";
      const defaultListIcon = this.handlers.defaultListIcon || "";
      const fallbackName = !defaultList && !explicitInbox && defaultListName ? defaultListName.trim().toLowerCase() : "";
      const inboxChecked = explicitInbox || !defaultList && !defaultListName;
      const hasExistingDefaultList = Boolean(
        defaultListName && lists.some(
          (list) => String(list.name || "").trim().toLowerCase() === defaultListName.trim().toLowerCase()
        )
      );
      const header = document.createElement("div");
      header.className = "ks-menu-header";
      header.textContent = "Save to list";
      const body = document.createElement("div");
      body.append(this.menuItem("No list (inbox)", inboxChecked, null));
      if (defaultListName && !hasExistingDefaultList) {
        const label = defaultListIcon ? `${defaultListIcon} ${defaultListName} (default)` : `${defaultListName} (default)`;
        body.append(
          this.menuItem(label, Boolean(fallbackName), {
            autoDefault: true,
            name: defaultListName
          })
        );
      }
      for (const list of lists) {
        const label = list.icon ? `${list.icon} ${list.name}` : list.name;
        const checked = defaultList ? defaultList.id === list.id : Boolean(
          fallbackName && String(list.name || "").trim().toLowerCase() === fallbackName
        );
        body.append(this.menuItem(label, checked, list));
      }
      if (lists.length === 0 && !defaultListName) {
        const empty = document.createElement("div");
        empty.className = "ks-menu-note";
        empty.textContent = "No editable lists yet.";
        body.append(empty);
      }
      const foot = document.createElement("div");
      foot.className = "ks-menu-foot";
      foot.textContent = "Becomes the default for this site.";
      const localSwitch = this.actionMenuItem("Save locally to folder\u2026", () => {
        this.openSettings(void 0, "local");
      });
      this.appendQuickActions(body, menuActions, false);
      this.menu.append(header, body, localSwitch, foot);
    }
    menuItem(label, checked, list) {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "ks-menu-item";
      item.setAttribute("role", "menuitemradio");
      item.setAttribute("aria-checked", checked ? "true" : "false");
      const check = document.createElement("span");
      check.className = "ks-menu-check";
      check.textContent = checked ? "\u2713" : "";
      const name = document.createElement("span");
      name.className = "ks-menu-label";
      name.textContent = label;
      item.append(check, name);
      item.addEventListener("pointerdown", (event) => event.stopPropagation());
      item.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.closeMenu();
        this.handlers.onSelectList(list);
      });
      return item;
    }
    positionMenu(x2, y) {
      this.menu.style.left = `${x2}px`;
      this.menu.style.top = `${y}px`;
      const rect = this.menu.getBoundingClientRect();
      const left = Math.min(x2, window.innerWidth - rect.width - 8);
      const top = Math.min(y, window.innerHeight - rect.height - 8);
      this.menu.style.left = `${Math.max(8, left)}px`;
      this.menu.style.top = `${Math.max(8, top)}px`;
    }
    createPanel() {
      const siteLabel = this.handlers.pluginLabel || this.handlers.pluginId || "this site";
      const closeBtn = el(
        "button",
        { className: "ks-close", type: "button", "aria-label": "Close" },
        "\xD7"
      );
      const modeSelect = el(
        "select",
        { className: "ks-select ks-mode" },
        el("option", { value: "karakeep" }, "Karakeep server"),
        el("option", { value: "local" }, "Local folder (Downloads)")
      );
      const folderInput = el("input", {
        className: "ks-input ks-folder",
        type: "text",
        placeholder: "e.g. reddit/{collection} or media/x",
        autocomplete: "off",
        spellcheck: "false"
      });
      const filenameTemplateInput = el("input", {
        className: "ks-input ks-filename-template",
        type: "text",
        placeholder: "Optional: {author}-{date}-{title}",
        autocomplete: "off",
        spellcheck: "false"
      });
      const gallerySubfoldersCheckbox = el("input", {
        type: "checkbox",
        className: "ks-gallery-subfolders"
      });
      const folderPreview = el("div", { className: "ks-preview" });
      const localSection = el(
        "div",
        { className: "ks-section ks-local-section hidden" },
        el(
          "label",
          { className: "ks-field" },
          el("span", null, "Subfolder template (inside Downloads)"),
          folderInput
        ),
        el(
          "label",
          { className: "ks-field" },
          el("span", null, "Filename template (optional)"),
          filenameTemplateInput
        ),
        el(
          "label",
          { className: "ks-checkbox" },
          gallerySubfoldersCheckbox,
          el(
            "span",
            null,
            "Put multi-item posts (galleries/carousels) in subfolders"
          )
        ),
        folderPreview,
        el(
          "p",
          { className: "ks-hint" },
          "Tokens: ",
          el("code", null, "{site}"),
          ", ",
          el("code", null, "{collection}"),
          ", ",
          el("code", null, "{author}"),
          ", ",
          el("code", null, "{date}"),
          ", ",
          el("code", null, "{id}"),
          ", ",
          el("code", null, "{title}"),
          ", ",
          el("code", null, "{index}"),
          ". On Firefox + Tampermonkey, set Download Mode to ",
          el("strong", null, "Browser API"),
          "."
        )
      );
      const serverInput = el("input", {
        className: "ks-input ks-server",
        type: "url",
        placeholder: "https://karakeep.example.com",
        autocomplete: "off",
        spellcheck: "false"
      });
      const httpWarn = el(
        "div",
        { className: "ks-warn", role: "alert" },
        "HTTP sends your API key unencrypted over the network."
      );
      const keysLink = el(
        "a",
        {
          className: "ks-link",
          target: "_blank",
          rel: "noopener noreferrer"
        },
        "Open API keys settings \u2197"
      );
      const keyInput = el("input", {
        className: "ks-input ks-key",
        type: "password",
        placeholder: "Paste your API key",
        autocomplete: "off",
        spellcheck: "false"
      });
      const headersInput = el("textarea", {
        className: "ks-textarea ks-headers",
        placeholder: '{"CF-Access-Client-Id": "..."}',
        spellcheck: "false"
      });
      const advanced = el(
        "details",
        { className: "ks-advanced" },
        el("summary", null, "Extra headers (auth proxy, optional)"),
        headersInput,
        el(
          "p",
          { className: "ks-hint" },
          "JSON object sent only to your Karakeep server, never to image sites."
        )
      );
      const karakeepListModeSelect = el(
        "select",
        { className: "ks-select ks-list-mode" },
        el(
          "option",
          { value: "default" },
          `Site default list (${this.handlers.defaultListName || "selected list"})`
        ),
        el(
          "option",
          { value: "collection" },
          "Collection list (board / subreddit / @handle)"
        )
      );
      const autoTagCheckbox = el("input", {
        type: "checkbox",
        className: "ks-auto-tag"
      });
      const syncNativeCheckbox = el("input", {
        type: "checkbox",
        className: "ks-sync-native"
      });
      const syncNativeLabel = el(
        "label",
        {
          className: this.handlers.nativeSaveSyncLabel ? "ks-checkbox" : "ks-checkbox hidden"
        },
        syncNativeCheckbox,
        el("span", null, this.handlers.nativeSaveSyncLabel || "")
      );
      const karakeepSection = el(
        "div",
        { className: "ks-section ks-karakeep-section" },
        el(
          "label",
          { className: "ks-field" },
          el("span", null, "Server URL"),
          serverInput
        ),
        httpWarn,
        keysLink,
        el(
          "label",
          { className: "ks-field" },
          el("span", null, "API key"),
          keyInput
        ),
        el(
          "label",
          { className: "ks-field" },
          el("span", null, `List routing for ${siteLabel}`),
          karakeepListModeSelect
        ),
        el(
          "label",
          { className: "ks-checkbox" },
          autoTagCheckbox,
          el("span", null, "Auto-tag bookmarks (site, collection, author)")
        ),
        syncNativeLabel,
        advanced,
        el(
          "p",
          { className: "ks-hint" },
          "Create a key with ",
          el("code", null, "assets"),
          ", ",
          el("code", null, "bookmarks"),
          " and ",
          el("code", null, "lists"),
          " scopes (",
          el("code", null, "tags"),
          " for auto-tagging, ",
          el("code", null, "users:read"),
          " optional)."
        )
      );
      const exportBtn = el(
        "button",
        { className: "ks-secondary", type: "button" },
        "Export backup"
      );
      const importBtn = el(
        "button",
        { className: "ks-secondary", type: "button" },
        "Import backup"
      );
      const importFileInput = el("input", {
        type: "file",
        accept: "application/json,.json",
        className: "ks-sr-only"
      });
      const backupSection = el(
        "details",
        { className: "ks-advanced" },
        el("summary", null, "Backup & restore settings (no API key)"),
        el("div", { className: "ks-backup-row" }, exportBtn, importBtn),
        importFileInput,
        el(
          "p",
          { className: "ks-hint" },
          "Exports per-site folders, templates, and saved-item history as JSON. API keys and custom headers are never exported."
        )
      );
      const submit = el(
        "button",
        { className: "ks-primary", type: "button" },
        "Save & test"
      );
      const status = el("div", { className: "ks-status", role: "status" });
      const root = el(
        "div",
        {
          className: "ks-panel",
          role: "dialog",
          "aria-label": "Image saver settings"
        },
        el(
          "div",
          { className: "ks-panel-header" },
          el("span", null, "Save settings"),
          closeBtn
        ),
        el(
          "label",
          { className: "ks-field" },
          el(
            "span",
            { className: "ks-mode-label" },
            `Destination for ${siteLabel}`
          ),
          modeSelect
        ),
        localSection,
        karakeepSection,
        backupSection,
        el("div", { className: "ks-actions" }, submit),
        status
      );
      const sampleMeta = {
        site: this.handlers.pluginId || "site",
        collection: this.handlers.pluginId === "reddit" ? "EarthPorn" : this.handlers.pluginId === "pinterest" ? "Design" : "alice",
        author: "alice",
        date: "2026-12-05",
        id: "12345",
        title: "sample-post",
        index: 1
      };
      const syncFolderPreview = () => {
        const renderedFolder = folderInput.value.includes("{") ? renderPathTemplate(folderInput.value, sampleMeta, {
          allowSlashes: true
        }) : folderInput.value;
        const cleanFolder = sanitizeFolderPath(renderedFolder);
        const renderedFile = filenameTemplateInput.value.trim() ? renderPathTemplate(filenameTemplateInput.value, sampleMeta, {
          allowSlashes: false,
          maxLength: 80
        }) || "sample-post" : "sample-post";
        const galleryPart = gallerySubfoldersCheckbox.checked ? "/sample-post" : "";
        folderPreview.textContent = cleanFolder ? `Downloads/${cleanFolder}${galleryPart}/${renderedFile}.jpg` : `Downloads${galleryPart}/${renderedFile}.jpg`;
      };
      const syncModeView = () => {
        const local = modeSelect.value === "local";
        localSection.classList.toggle("hidden", !local);
        karakeepSection.classList.toggle("hidden", local);
        submit.textContent = local ? "Save folder settings" : "Save & test";
        syncFolderPreview();
      };
      const syncServerHints = () => {
        const normalized = normalizeServerUrl(serverInput.value);
        httpWarn.classList.toggle(
          "visible",
          Boolean(normalized && isInsecureRemoteServer(normalized))
        );
        if (normalized) {
          keysLink.href = `${normalized}/settings/api-keys`;
          keysLink.classList.add("visible");
        } else {
          keysLink.removeAttribute("href");
          keysLink.classList.remove("visible");
        }
      };
      exportBtn.addEventListener("click", () => {
        const backup = {
          version: 1,
          exportedAt: (/* @__PURE__ */ new Date()).toISOString(),
          destinations: exportAllDestinations(),
          saved: exportSaved()
        };
        const blob = new Blob([JSON.stringify(backup, null, 2)], {
          type: "application/json"
        });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = "karakeep-saver-backup.json";
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1e3);
        this.setStatus("Exported settings and saved history (no API key).", "ok");
      });
      importBtn.addEventListener("click", () => {
        importFileInput.value = "";
        importFileInput.click();
      });
      importFileInput.addEventListener("change", () => {
        const file = importFileInput.files?.[0];
        if (!file) return;
        void file.text().then((text) => {
          const parsed = JSON.parse(text);
          if (!parsed || typeof parsed !== "object") {
            throw new Error("Invalid backup file.");
          }
          let importedAny = false;
          if (parsed.destinations) {
            importedAny = importAllDestinations(parsed.destinations) || importedAny;
          }
          if (parsed.saved) {
            importedAny = importSaved(parsed.saved) || importedAny;
          }
          if (!importedAny) {
            this.setStatus(
              "Backup file contained no recognizable data.",
              "error"
            );
            return;
          }
          const updated = getDestination(this.handlers.pluginId);
          modeSelect.value = updated.mode;
          folderInput.value = updated.folder;
          filenameTemplateInput.value = updated.filenameTemplate;
          gallerySubfoldersCheckbox.checked = updated.gallerySubfolders;
          karakeepListModeSelect.value = updated.karakeepListMode;
          autoTagCheckbox.checked = updated.autoTag;
          syncNativeCheckbox.checked = updated.syncNativeSave !== false;
          syncModeView();
          this.handlers.onSettingsChanged();
          this.setStatus("Imported settings and saved history.", "ok");
        }).catch(() => {
          this.setStatus("Could not import backup JSON.", "error");
        });
      });
      modeSelect.addEventListener("change", syncModeView);
      folderInput.addEventListener("input", syncFolderPreview);
      filenameTemplateInput.addEventListener("input", syncFolderPreview);
      gallerySubfoldersCheckbox.addEventListener("change", syncFolderPreview);
      serverInput.addEventListener("input", syncServerHints);
      closeBtn.addEventListener("click", () => this.closeSettings());
      submit.addEventListener("click", () => void this.submitSettings());
      for (const input of [
        folderInput,
        filenameTemplateInput,
        serverInput,
        keyInput
      ]) {
        input.addEventListener("keydown", (event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            void this.submitSettings();
          }
        });
      }
      return {
        root,
        modeSelect,
        folderInput,
        filenameTemplateInput,
        gallerySubfoldersCheckbox,
        karakeepListModeSelect,
        autoTagCheckbox,
        serverInput,
        httpWarn,
        keysLink,
        keyInput,
        syncNativeCheckbox,
        advanced,
        headersInput,
        status,
        submit,
        syncModeView,
        syncServerHints
      };
    }
    mount() {
      if (!this.host.isConnected) {
        document.documentElement.append(this.host);
      }
    }
    showButton(rect, state, message) {
      this.mount();
      this.setState(state, message);
      this.positionButton(rect);
      this.button.classList.add("visible");
      this.button.removeAttribute("aria-hidden");
      this.button.tabIndex = 0;
    }
    hideButton() {
      this.button.classList.remove("visible");
      this.button.setAttribute("aria-hidden", "true");
      this.button.tabIndex = -1;
    }
    setButtonVisible(visible) {
      if (visible) {
        this.button.classList.add("visible");
        this.button.removeAttribute("aria-hidden");
        this.button.tabIndex = 0;
      } else {
        this.hideButton();
      }
    }
    setState(state, message) {
      this.button.dataset.state = state;
      this.button.replaceChildren(createIcon(state));
      const label = message || TITLES[state];
      this.button.title = label;
      this.button.setAttribute("aria-label", label);
      if (state === "saved" || state === "error") {
        this.announce(label);
      }
    }
    announce(message) {
      this.mount();
      this.liveRegion.textContent = message;
    }
    showNotice(message) {
      this.mount();
      this.notice.textContent = message;
      this.notice.classList.add("visible");
      this.liveRegion.textContent = message;
      if (this.noticeTimer !== void 0) {
        window.clearTimeout(this.noticeTimer);
      }
      this.noticeTimer = window.setTimeout(() => {
        this.noticeTimer = void 0;
        this.notice.classList.remove("visible");
      }, 3200);
    }
    openSettings(message, modeOverride) {
      if (this.closeTimer !== void 0) {
        window.clearTimeout(this.closeTimer);
        this.closeTimer = void 0;
      }
      this.mount();
      this.hideButton();
      this.closeMenu();
      this.settingsOpen = true;
      const config2 = getConfig();
      const dest = getDestination(this.handlers.pluginId);
      const {
        modeSelect,
        folderInput,
        filenameTemplateInput,
        gallerySubfoldersCheckbox,
        karakeepListModeSelect,
        autoTagCheckbox,
        serverInput,
        keyInput,
        syncNativeCheckbox,
        advanced,
        headersInput,
        status,
        root,
        syncModeView,
        syncServerHints
      } = this.panel;
      const activeMode = modeOverride || dest.mode;
      modeSelect.value = activeMode;
      folderInput.value = dest.folder;
      filenameTemplateInput.value = dest.filenameTemplate || "";
      gallerySubfoldersCheckbox.checked = dest.gallerySubfolders === true;
      karakeepListModeSelect.value = dest.karakeepListMode || "default";
      autoTagCheckbox.checked = dest.autoTag === true;
      syncNativeCheckbox.checked = dest.syncNativeSave !== false;
      syncModeView();
      let grantProblem;
      if (activeMode === "local") {
        if (!hasGmDownload()) {
          grantProblem = "This userscript manager isn't providing GM_download. Enable the download grant and reload.";
        }
      } else if (!hasGmStorage()) {
        grantProblem = "This userscript manager isn't providing GM_setValue, so the API key can't be stored safely.";
      } else if (!hasGmRequest()) {
        grantProblem = "This userscript manager isn't providing GM_xmlhttpRequest, so requests can't be sent.";
      }
      serverInput.value = config2?.server || "";
      keyInput.value = "";
      keyInput.placeholder = config2?.apiKey ? "Saved \u2014 leave blank to keep current key" : "Paste your API key";
      const hasHeaders = config2?.customHeaders && Object.keys(config2.customHeaders).length > 0;
      headersInput.value = hasHeaders ? JSON.stringify(config2.customHeaders, null, 2) : "";
      advanced.open = Boolean(hasHeaders);
      syncServerHints();
      status.textContent = grantProblem || message || "";
      status.dataset.tone = grantProblem || message ? "error" : "";
      root.classList.add("visible");
      setTimeout(
        () => (activeMode === "local" ? folderInput : serverInput).focus(),
        0
      );
    }
    closeSettings() {
      if (this.closeTimer !== void 0) {
        window.clearTimeout(this.closeTimer);
        this.closeTimer = void 0;
      }
      this.settingsOpen = false;
      this.panel.keyInput.value = "";
      this.panel.headersInput.value = "";
      this.panel.root.classList.remove("visible");
    }
    scheduleCloseSettings(delayMs) {
      if (this.closeTimer !== void 0) {
        window.clearTimeout(this.closeTimer);
      }
      this.closeTimer = window.setTimeout(() => {
        this.closeTimer = void 0;
        this.closeSettings();
      }, delayMs);
    }
    setStatus(message, tone) {
      const { status } = this.panel;
      status.textContent = message;
      status.dataset.tone = tone || "";
    }
    async submitSettings() {
      const {
        modeSelect,
        folderInput,
        filenameTemplateInput,
        gallerySubfoldersCheckbox,
        karakeepListModeSelect,
        autoTagCheckbox,
        serverInput,
        keyInput,
        syncNativeCheckbox,
        headersInput,
        submit
      } = this.panel;
      const mode = modeSelect.value === "local" ? "local" : "karakeep";
      if (mode === "local") {
        if (!hasGmDownload()) {
          this.setStatus(
            "This userscript manager isn't providing GM_download. Enable the download grant and reload.",
            "error"
          );
          return;
        }
        const saved = setDestination(this.handlers.pluginId, {
          mode: "local",
          folder: folderInput.value,
          filenameTemplate: filenameTemplateInput.value,
          gallerySubfolders: gallerySubfoldersCheckbox.checked
        });
        const targetPath = saved?.folder ? `Downloads/${saved.folder}` : "Downloads";
        this.setStatus(`Saving locally to ${targetPath}`, "ok");
        this.handlers.onSettingsChanged();
        this.scheduleCloseSettings(700);
        return;
      }
      const existing = getConfig();
      const server = serverInput.value.trim();
      const enteredKey = keyInput.value.trim();
      const apiKey = enteredKey || existing?.apiKey || "";
      if (!hasGmStorage()) {
        this.setStatus(
          "This userscript manager isn't providing GM_setValue, so the API key can't be stored safely. Enable the storage grant and reload.",
          "error"
        );
        return;
      }
      if (!hasGmRequest()) {
        this.setStatus(
          "This userscript manager isn't providing GM_xmlhttpRequest. Enable the grant and reload.",
          "error"
        );
        return;
      }
      const parsedHeaders = parseCustomHeadersJson(headersInput.value);
      if (!parsedHeaders.ok) {
        this.setStatus(parsedHeaders.error, "error");
        return;
      }
      const candidate = normalizeConfig({
        server,
        apiKey,
        customHeaders: parsedHeaders.headers,
        lists: existing?.lists
      });
      if (!candidate) {
        this.setStatus(
          "Enter a valid http(s) server URL (without query or credentials) and an API key.",
          "error"
        );
        return;
      }
      submit.disabled = true;
      this.setStatus("Testing connection\u2026", "");
      try {
        const who = await testConnection(candidate);
        if (!saveConfig({
          server: candidate.server,
          apiKey: candidate.apiKey,
          customHeaders: candidate.customHeaders
        })) {
          this.setStatus("Couldn't save settings to manager storage.", "error");
          return;
        }
        setDestination(this.handlers.pluginId, {
          mode: "karakeep",
          karakeepListMode: karakeepListModeSelect.value,
          autoTag: autoTagCheckbox.checked,
          syncNativeSave: syncNativeCheckbox.checked
        });
        this.setStatus(`Connected as ${who}`, "ok");
        this.handlers.onSettingsChanged();
        this.scheduleCloseSettings(900);
      } catch (error) {
        this.setStatus(describeTestError(error), "error");
      } finally {
        submit.disabled = false;
      }
    }
    positionButton(rect) {
      const maxLeft = window.innerWidth - BUTTON_SIZE - GAP;
      const maxTop = window.innerHeight - BUTTON_SIZE - GAP;
      const left = Math.max(
        GAP,
        Math.min(rect.right - BUTTON_SIZE - GAP, maxLeft)
      );
      const top = Math.max(
        GAP,
        Math.min(rect.bottom - BUTTON_SIZE - GAP, maxTop)
      );
      this.button.style.left = `${left}px`;
      this.button.style.top = `${top}px`;
    }
  };

  // src/core/inline.js
  var INLINE_ATTR = "data-karakeep-inline";
  var SCAN_DEBOUNCE_MS = 50;
  var INLINE_STYLES = `
  :host {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
  }
  .ks-inline-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    width: 34.75px;
    height: 34.75px;
    padding: 0;
    border: 0;
    border-radius: 9999px;
    background: transparent;
    color: var(--ks-inline-color, rgb(113, 118, 123));
    cursor: pointer;
    transition: background-color 150ms ease, color 150ms ease;
    font: inherit;
  }
  .ks-inline-btn:hover,
  .ks-inline-btn:focus-visible {
    background: rgba(29, 155, 240, 0.1);
    color: #1d9bf0;
    outline: none;
  }
  .ks-inline-btn[data-state="saving"] {
    color: #1d9bf0;
    cursor: progress;
  }
  .ks-inline-btn[data-state="saved"] {
    color: #00ba7c;
  }
  .ks-inline-btn[data-state="saved"]:hover,
  .ks-inline-btn[data-state="saved"]:focus-visible {
    background: rgba(0, 186, 124, 0.1);
    color: #00ba7c;
  }
  .ks-inline-btn[data-state="error"] {
    color: #f4212e;
  }
  .ks-inline-btn[data-state="error"]:hover,
  .ks-inline-btn[data-state="error"]:focus-visible {
    background: rgba(244, 33, 46, 0.1);
    color: #f4212e;
  }
  .ks-inline-btn[data-variant="pill"] {
    width: 32px;
    height: 32px;
    background: rgba(255, 255, 255, 0.92);
    color: #111;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.22);
  }
  .ks-inline-btn[data-variant="pill"]:hover,
  .ks-inline-btn[data-variant="pill"]:focus-visible {
    background: #fff;
    color: #111;
  }
  .ks-inline-btn[data-variant="pill"][data-state="saving"] {
    background: rgba(20, 20, 22, 0.92);
    color: #fff;
  }
  .ks-inline-btn[data-variant="pill"][data-state="saved"],
  .ks-inline-btn[data-variant="pill"][data-state="saved"]:hover,
  .ks-inline-btn[data-variant="pill"][data-state="saved"]:focus-visible {
    background: #2e7d32;
    color: #fff;
  }
  .ks-inline-btn[data-variant="pill"][data-state="error"],
  .ks-inline-btn[data-variant="pill"][data-state="error"]:hover,
  .ks-inline-btn[data-variant="pill"][data-state="error"]:focus-visible {
    background: #b3261e;
    color: #fff;
  }
  .ks-inline-btn svg {
    width: 18.75px;
    height: 18.75px;
  }
  .ks-inline-btn .spin {
    animation: ks-inline-spin 800ms linear infinite;
  }
  @keyframes ks-inline-spin {
    to { transform: rotate(360deg); }
  }
  @media (prefers-reduced-motion: reduce) {
    .ks-inline-btn { transition: none; }
    .ks-inline-btn .spin { animation-duration: 2s; }
  }
`;
  function createInlineButton({
    color,
    variant = "ghost",
    onActivate,
    onContextMenu
  }) {
    const host = document.createElement("div");
    host.setAttribute(INLINE_ATTR, "");
    host.style.cssText = "display:inline-flex;align-items:center;justify-content:center;flex:none;margin-left:4px;position:relative;z-index:5;pointer-events:auto;";
    if (color) {
      host.style.setProperty("--ks-inline-color", color);
    }
    for (const eventName of [
      "pointerdown",
      "mousedown",
      "mouseup",
      "click",
      "auxclick"
    ]) {
      host.addEventListener(eventName, (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
    }
    const shadow = host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = INLINE_STYLES;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "ks-inline-btn";
    button.dataset.variant = variant;
    button.dataset.state = "idle";
    button.replaceChildren(createIcon("idle"));
    button.title = TITLES.idle;
    button.setAttribute("aria-label", TITLES.idle);
    for (const eventName of ["pointerdown", "mousedown", "mouseup"]) {
      button.addEventListener(eventName, (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
    }
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      onActivate();
    });
    button.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      event.stopPropagation();
      onContextMenu(event.clientX, event.clientY);
    });
    shadow.append(style, button);
    let state = "idle";
    return {
      host,
      getState: () => state,
      setColor(nextColor) {
        if (nextColor) {
          host.style.setProperty("--ks-inline-color", nextColor);
        }
      },
      setState(nextState, message) {
        state = nextState;
        button.dataset.state = nextState;
        button.replaceChildren(createIcon(nextState));
        const label = message || TITLES[nextState];
        button.title = label;
        button.setAttribute("aria-label", label);
      }
    };
  }
  function areTargetItemsSaved(items, mode = "karakeep", checkSaved = isSavedForMode) {
    if (!items || items.length === 0) return false;
    return items.every((item) => {
      if (!item?.key) return false;
      const itemMode = mode === "local" || item.type === "video" ? "local" : "karakeep";
      return checkSaved(item.key, itemMode);
    });
  }
  function classifyMutations(records) {
    let hasExternalChange = false;
    let hasExternalAddition = false;
    for (const record of records || []) {
      if (record.type === "childList") {
        for (const node of record.addedNodes || []) {
          if (node.nodeType === 1 && node.hasAttribute?.(INLINE_ATTR)) continue;
          hasExternalChange = true;
          if (node.nodeType === 1) {
            hasExternalAddition = true;
          }
        }
        for (const node of record.removedNodes || []) {
          if (node.nodeType === 1 && node.hasAttribute?.(INLINE_ATTR)) continue;
          hasExternalChange = true;
        }
      } else {
        hasExternalChange = true;
      }
    }
    return { hasExternalChange, hasExternalAddition };
  }
  var InlineManager = class {
    constructor({ plugin, getOptions, onActivate, onContextMenu }) {
      this.plugin = plugin;
      this.getOptions = getOptions || (() => ({}));
      this.onActivate = onActivate;
      this.onContextMenu = onContextMenu;
      this.mountedByContainer = /* @__PURE__ */ new WeakMap();
      this.entries = /* @__PURE__ */ new Set();
      this.observer = null;
      this.scanTimer = void 0;
      this.frameId = 0;
      this.pendingFrameScan = false;
      this.onScroll = () => this.scheduleScan();
      this.onPopState = () => this.scheduleScan();
    }
    start() {
      this.scan();
      if (typeof MutationObserver === "function" && document.body) {
        this.observer = new MutationObserver(
          (records) => this.onMutations(records)
        );
        this.observer.observe(document.body, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ["src"]
        });
      }
      window.addEventListener("scroll", this.onScroll, { passive: true });
      window.addEventListener("popstate", this.onPopState);
    }
    destroy() {
      this.cancelScheduledScan();
      if (this.frameId && typeof window.cancelAnimationFrame === "function") {
        window.cancelAnimationFrame(this.frameId);
      }
      this.frameId = 0;
      this.pendingFrameScan = false;
      this.observer?.disconnect();
      this.observer = null;
      window.removeEventListener("scroll", this.onScroll);
      window.removeEventListener("popstate", this.onPopState);
      for (const entry of this.entries) {
        entry.control.host.remove();
        this.mountedByContainer.delete(entry.target.container);
      }
      this.entries.clear();
    }
    cancelScheduledScan() {
      if (this.scanTimer !== void 0) {
        window.clearTimeout(this.scanTimer);
        this.scanTimer = void 0;
      }
    }
    onMutations(records) {
      const { hasExternalChange, hasExternalAddition } = classifyMutations(records);
      if (!hasExternalChange) return;
      if (hasExternalAddition) {
        if (!this.frameId) {
          this.cancelScheduledScan();
          this.scan();
          if (typeof window.requestAnimationFrame === "function") {
            this.frameId = window.requestAnimationFrame(() => {
              this.frameId = 0;
              if (this.pendingFrameScan) {
                this.pendingFrameScan = false;
                this.scan();
              }
            });
          }
          return;
        }
        this.pendingFrameScan = true;
        return;
      }
      this.scheduleScan();
    }
    scheduleScan() {
      if (this.scanTimer !== void 0) return;
      this.scanTimer = window.setTimeout(() => {
        this.scanTimer = void 0;
        this.scan();
      }, SCAN_DEBOUNCE_MS);
    }
    getTargetItems(target) {
      const options = this.getOptions();
      if (typeof target.getMediaItems === "function") {
        return target.getMediaItems(options);
      }
      return (target.getImages?.() ?? []).map((img) => {
        const url = img.currentSrc || img.src || "";
        return {
          type: "image",
          img,
          key: url ? this.plugin.getImageKey(url) : ""
        };
      });
    }
    scan() {
      this.pruneDisconnected();
      const options = this.getOptions();
      const targets = this.plugin.findInlineTargets(document, options);
      const activeContainers = /* @__PURE__ */ new Set();
      for (const target of targets) {
        activeContainers.add(target.container);
        try {
          const existing = this.mountedByContainer.get(target.container);
          if (existing && existing.control.host.isConnected) {
            existing.target = target;
            if (target.color) existing.control.setColor(target.color);
            this.syncEntry(existing);
            continue;
          }
          const entry = { target, control: null, busy: false };
          const control = createInlineButton({
            color: target.color,
            variant: target.variant,
            onActivate: () => this.onActivate(entry),
            onContextMenu: (x2, y) => this.onContextMenu(entry, x2, y)
          });
          entry.control = control;
          target.container.append(control.host);
          this.mountedByContainer.set(target.container, entry);
          this.entries.add(entry);
          this.syncEntry(entry);
        } catch (error) {
          console.warn("[karakeep] failed to mount inline button", error);
        }
      }
      for (const entry of this.entries) {
        if (entry.busy) continue;
        if (!activeContainers.has(entry.target.container)) {
          entry.control.host.remove();
          this.mountedByContainer.delete(entry.target.container);
          this.entries.delete(entry);
        }
      }
    }
    syncEntry(entry) {
      if (entry.busy) return;
      const state = entry.control.getState();
      if (state === "error") return;
      const options = this.getOptions();
      const items = this.getTargetItems(entry.target);
      const allVideos = items.length > 0 && items.every((item) => item.type === "video");
      const goesLocal = options.mode === "local" || allVideos;
      const destLabel = goesLocal ? options.localFolder ? `Downloads/${options.localFolder}` : "Downloads" : "Karakeep";
      const menuHint = options.mode === "local" ? "right-click for options" : "right-click for list";
      if (areTargetItemsSaved(items, options.mode || "karakeep")) {
        const count = items.length;
        const label = count > 1 ? `All ${count} items already saved (${menuHint})` : `Already saved (${menuHint})`;
        entry.control.setState("saved", label);
      } else {
        const count = items.length;
        const hasVideo = items.some((item) => item.type === "video");
        const noun = count > 1 ? `${count} items` : hasVideo ? "video" : "image";
        const label = count > 1 || goesLocal ? `Save ${noun} to ${destLabel} (${menuHint})` : TITLES.idle;
        entry.control.setState("idle", label);
      }
    }
    syncAll({ resetErrors = false } = {}) {
      this.pruneDisconnected();
      for (const entry of this.entries) {
        if (resetErrors && entry.control.getState() === "error") {
          entry.control.setState("idle");
        }
        this.syncEntry(entry);
      }
    }
    pruneDisconnected() {
      for (const entry of this.entries) {
        if (!entry.control.host.isConnected) {
          this.entries.delete(entry);
        }
      }
    }
  };

  // src/core/save.js
  var ERROR_MESSAGES = {
    auth: "Sign in to Karakeep \u2014 click to open settings",
    grant_missing: "Enable GM_xmlhttpRequest in your userscript manager",
    unsupported: "Couldn't save this image \u2014 click to retry",
    too_large: "Image is too large for Karakeep",
    rate_limited: "Too many saves \u2014 try again in a minute",
    network: "Couldn't save \u2014 click to retry",
    other: "Couldn't save \u2014 click to retry"
  };
  function describeListError(error) {
    if (error instanceof SaveError) {
      if (error.code === "auth") {
        return "Saved, but the key can't edit lists";
      }
      if (error.status === 404) {
        return "Saved, but that list no longer exists";
      }
      if (error.detail) {
        return `Saved, but not added to the list: ${error.detail}`;
      }
    }
    return "Saved, but not added to the list";
  }
  async function saveOne(imageUrl, { imageKey, title, sourceUrl, listId, tags }) {
    const image = await downloadImage(imageUrl);
    const fileName = buildFileName(title, image.contentType);
    const { assetId } = await uploadAsset(
      image.blob,
      fileName,
      image.contentType
    );
    const bookmark = await createBookmark({
      assetId,
      fileName,
      title,
      sourceUrl
    });
    markSaved(imageKey, bookmark.id);
    let listNotFound = false;
    let warning;
    if (listId) {
      try {
        await addBookmarkToList(listId, bookmark.id);
      } catch (error) {
        console.warn("[karakeep] saved, but couldn't add to the list", error);
        listNotFound = error instanceof SaveError && error.status === 404;
        warning = describeListError(error);
      }
    }
    if (Array.isArray(tags) && tags.length > 0) {
      try {
        await attachTagsToBookmark(bookmark.id, tags);
      } catch (error) {
        console.warn("[karakeep] saved, but couldn't attach tags", error);
      }
    }
    return {
      bookmarkId: bookmark.id,
      ...listNotFound ? { listNotFound } : {},
      ...warning ? { warning } : {}
    };
  }
  async function performSave({
    candidates,
    imageKey,
    title,
    sourceUrl,
    listId,
    tags,
    saveImage = saveOne
  }) {
    let lastError = null;
    for (const imageUrl of candidates) {
      try {
        const result = await saveImage(imageUrl, {
          imageKey,
          title,
          sourceUrl,
          listId,
          tags
        });
        return { ok: true, ...result };
      } catch (error) {
        lastError = error;
        if (!(error instanceof SaveError) || !error.retryable) {
          break;
        }
        console.warn(
          `[karakeep] trying a smaller copy after ${error.code}: ${imageUrl}`
        );
      }
    }
    if (lastError instanceof SaveError) {
      if (lastError.detail) {
        console.warn(
          `[karakeep] save failed (${lastError.code}): ${lastError.detail}`
        );
      }
      return {
        ok: false,
        code: lastError.code,
        message: lastError.message
      };
    }
    console.error("[karakeep] save failed", lastError);
    return { ok: false, code: "other" };
  }

  // src/core/index.js
  var SAVED_FLASH_MS = 1600;
  function start() {
    const plugin = getPluginForHost(location.hostname);
    if (!plugin) return;
    if (!hasGmStorage()) {
      console.warn(
        "[karakeep] GM_setValue is unavailable, so the API key cannot be stored. Enable the userscript manager's storage grant."
      );
    }
    if (!hasGmRequest()) {
      console.warn(
        "[karakeep] GM_xmlhttpRequest is unavailable, so requests cannot be sent. Enable the userscript manager's request grant."
      );
    }
    const isInlineMode = typeof plugin.findInlineTargets === "function";
    let current = null;
    let activeInlineEntry = null;
    let inlineManager = null;
    let hoverFrame = 0;
    let flashTimer;
    let lastPointer = null;
    let buttonHovered = false;
    let busy = false;
    let needsAuth = false;
    let pendingList;
    let batchCancel = null;
    let queue = Promise.resolve();
    function enqueue(task) {
      const run = queue.then(task, task);
      queue = run.catch(() => {
      });
      return run;
    }
    function filterAllowedMediaUrls(urls) {
      const seen = /* @__PURE__ */ new Set();
      const safe = [];
      for (const url of urls || []) {
        if (!isHttpsUrl(url)) continue;
        if (!plugin.isAllowedImageUrl(url)) continue;
        if (seen.has(url)) continue;
        seen.add(url);
        safe.push(url);
      }
      return safe;
    }
    async function fetchPluginMetadataJson(url, options = {}) {
      if (!isHttpsUrl(url) || !plugin.isAllowedMetadataUrl?.(url)) {
        throw new SaveError("unsupported", "Blocked metadata URL");
      }
      const headers = {};
      if (options?.headers && typeof options.headers === "object") {
        for (const [name, value] of Object.entries(options.headers)) {
          const lower = name.toLowerCase();
          if ((lower === "accept" || lower === "authorization") && typeof value === "string" && value && !/[\r\n]/.test(value)) {
            headers[name] = value;
          }
        }
      }
      let response;
      try {
        response = await apiRequest({ method: "GET", url, headers });
      } catch (error) {
        if (error instanceof SaveError && error.code === "grant_missing") {
          throw error;
        }
        throw new SaveError(
          "network",
          "Couldn't fetch video metadata",
          error?.message || ""
        );
      }
      if (response.status < 200 || response.status >= 300) {
        throw new SaveError(
          "unsupported",
          "Couldn't extract MP4 stream for this video",
          `HTTP ${response.status}`,
          false,
          response.status
        );
      }
      try {
        return JSON.parse(response.text);
      } catch {
        throw new SaveError(
          "unsupported",
          "Couldn't extract MP4 stream for this video",
          "Invalid metadata JSON"
        );
      }
    }
    const overlay = new Overlay({
      pluginId: plugin.id,
      pluginLabel: plugin.label,
      defaultListName: plugin.defaultListName,
      defaultListIcon: plugin.defaultListIcon,
      nativeSaveSyncLabel: plugin.nativeSaveSyncLabel,
      onActivate: () => void activate(),
      onHoverStart: () => {
        buttonHovered = true;
      },
      onHoverEnd: () => {
        buttonHovered = false;
        if (lastPointer) {
          scheduleHoverSync();
        } else {
          hideNow();
        }
      },
      onMenuOpen: () => {
        cancelFlash();
      },
      onSettingsChanged: () => {
        needsAuth = false;
        clearListsCache();
        if (isInlineMode) {
          inlineManager?.scan();
          inlineManager?.syncAll({ resetErrors: true });
        }
      },
      onSelectList: (list) => void (isInlineMode ? selectInlineList(list) : selectList(list))
    });
    if (typeof GM_registerMenuCommand === "function") {
      GM_registerMenuCommand("Karakeep: settings", () => {
        overlay.openSettings();
      });
      if (isInlineMode) {
        GM_registerMenuCommand(
          "Karakeep: save all visible posts on page",
          () => void saveAllVisiblePosts()
        );
      }
      GM_registerMenuCommand("Karakeep: forget saved images", () => {
        resetSaved();
        if (isInlineMode) {
          inlineManager?.syncAll({ resetErrors: true });
        } else {
          hideNow();
        }
        overlay.showNotice("Cleared saved-image memory.");
        console.info("[karakeep] cleared the saved-image memory");
      });
    }
    function ensureReadyForItems(items) {
      const dest = getDestination(plugin.id);
      const needsLocal = items.some(
        (item) => dest.mode === "local" || item.type === "video"
      );
      const needsKarakeep = items.some(
        (item) => dest.mode === "karakeep" && item.type !== "video"
      );
      if (needsLocal && !hasGmDownload()) {
        overlay.openSettings(
          "Enable GM_download in your userscript manager to save locally.",
          "local"
        );
        return false;
      }
      if (needsKarakeep) {
        if (!hasGmStorage() || !hasGmRequest()) {
          overlay.openSettings();
          return false;
        }
        if (!getConfig()) {
          overlay.openSettings(
            "Set your Karakeep server and API key \u2014 or switch destination to Local folder."
          );
          return false;
        }
        if (needsAuth) {
          overlay.openSettings("Sign in to Karakeep to start saving images.");
          return false;
        }
      }
      return true;
    }
    function ensureReadyToSave() {
      return ensureReadyForItems([{ type: "image" }]);
    }
    async function resolveCollectionList(collectionName) {
      if (!collectionName) return void 0;
      try {
        const resolved = await enqueue(
          () => findOrCreateListByName(collectionName, {
            icon: plugin.defaultListIcon || "\u{1F4CC}"
          })
        );
        return resolved.list;
      } catch (error) {
        console.warn(
          `[karakeep] couldn't resolve collection list "${collectionName}"`,
          error
        );
        return void 0;
      }
    }
    async function saveMediaItems(rawItems, { list, force = false, onProgress } = {}) {
      const dest = getDestination(plugin.id);
      const prepared = rawItems.filter((item) => item && item.key).map((item) => ({
        ...item,
        candidates: filterAllowedMediaUrls(item.candidates)
      })).filter(
        (item) => item.candidates.length > 0 || typeof item.resolveCandidates === "function"
      );
      const rawTitles = prepared.map(
        (item) => item.title || `${plugin.label} media`
      );
      const uniqueTitles = disambiguateTitles(rawTitles);
      const unsaved = prepared.map((item, idx) => ({
        ...item,
        title: uniqueTitles[idx],
        batchIndex: idx + 1
      })).filter((item) => {
        if (force) return true;
        const itemMode = dest.mode === "local" || item.type === "video" ? "local" : "karakeep";
        return !isSavedForMode(item.key, itemMode);
      });
      const gallerySubfolder = dest.gallerySubfolders && prepared.length > 1 ? rawTitles[0] : void 0;
      let savedCount = 0;
      let localCount = 0;
      let karakeepCount = 0;
      let warning;
      let lastFailure = null;
      let lastListName = list?.name;
      const bookmarkIds = [];
      for (let i = 0; i < unsaved.length; i += 1) {
        const item = unsaved[i];
        onProgress?.(i + 1, unsaved.length);
        let candidates = item.candidates;
        if (candidates.length === 0 && typeof item.resolveCandidates === "function") {
          try {
            const resolved = await item.resolveCandidates(
              fetchPluginMetadataJson
            );
            candidates = filterAllowedMediaUrls(resolved);
          } catch (error) {
            console.warn("[karakeep] couldn't resolve media URL", error);
            lastFailure = {
              ok: false,
              code: error instanceof SaveError ? error.code : "network",
              message: error instanceof SaveError ? error.message : "Couldn't find a downloadable video stream"
            };
            continue;
          }
        }
        if (candidates.length === 0) {
          lastFailure = {
            ok: false,
            code: "unsupported",
            message: item.type === "video" ? "Couldn't extract MP4 stream for this video" : "No downloadable media URL found"
          };
          continue;
        }
        const saveLocally = dest.mode === "local" || item.type === "video";
        let targetList = list;
        if (!saveLocally && dest.karakeepListMode === "collection" && item.meta?.collection) {
          targetList = await resolveCollectionList(item.meta.collection) || list;
        }
        if (targetList?.name) lastListName = targetList.name;
        const tags = !saveLocally && dest.autoTag ? buildAutoTags({ site: plugin.id, ...item.meta }) : void 0;
        const result = await enqueue(
          () => saveLocally ? performLocalSave({
            candidates,
            imageKey: item.key,
            title: item.title,
            folder: dest.folder,
            filenameTemplate: dest.filenameTemplate,
            gallerySubfolder,
            meta: { site: plugin.id, ...item.meta },
            index: prepared.length > 1 ? item.batchIndex : void 0,
            mediaType: item.type
          }) : performSave({
            candidates,
            imageKey: item.key,
            title: item.title,
            sourceUrl: item.sourceUrl,
            listId: targetList?.id,
            tags
          })
        );
        if (result.ok) {
          savedCount += 1;
          if (saveLocally) localCount += 1;
          else karakeepCount += 1;
          if (result.bookmarkId) bookmarkIds.push(result.bookmarkId);
          if (result.listNotFound && targetList?.id === list?.id) {
            setDefaultList(plugin.id, null, { clear: true });
          }
          if (result.warning && !warning) {
            warning = result.warning;
          }
          continue;
        }
        lastFailure = result;
        if (result.code === "auth" || result.code === "rate_limited" || result.code === "grant_missing") {
          break;
        }
      }
      return {
        ok: !lastFailure,
        mode: dest.mode,
        folder: dest.folder,
        listName: lastListName,
        savedCount,
        localCount,
        karakeepCount,
        attempted: unsaved.length,
        total: prepared.length,
        bookmarkIds,
        warning,
        lastFailure
      };
    }
    function getEntryMediaItems(entry, { allSlides = false } = {}) {
      if (typeof entry.target.getMediaItems === "function") {
        return entry.target.getMediaItems({ allowVideos: true, allSlides });
      }
      return (entry.target.getImages?.() ?? []).map((img) => {
        const url = img.currentSrc || img.src || "";
        return {
          type: "image",
          key: url ? plugin.getImageKey(url) : "",
          candidates: buildImageCandidates(img, plugin),
          title: pickTitle(plugin.getTitleCandidates(img), plugin.label, plugin),
          sourceUrl: plugin.getSourcePageUrl(img),
          meta: plugin.getItemMeta?.(img) || { site: plugin.id }
        };
      });
    }
    async function resolveEffectiveDefaultList() {
      const configured = getDefaultList(plugin.id);
      if (configured) return configured;
      if (isExplicitInbox(plugin.id) || !plugin.defaultListName) {
        return void 0;
      }
      try {
        const resolved = await enqueue(
          () => findOrCreateListByName(plugin.defaultListName, {
            icon: plugin.defaultListIcon
          })
        );
        setDefaultList(plugin.id, resolved.list);
        return resolved.list;
      } catch (error) {
        console.warn(
          `[karakeep] couldn't auto-resolve default list "${plugin.defaultListName}"`,
          error
        );
        return void 0;
      }
    }
    async function openEntryOriginal(entry) {
      const items = getEntryMediaItems(entry);
      const first = items[0];
      if (!first) return;
      let candidates = filterAllowedMediaUrls(first.candidates);
      if (candidates.length === 0 && typeof first.resolveCandidates === "function") {
        try {
          candidates = filterAllowedMediaUrls(
            await first.resolveCandidates(fetchPluginMetadataJson)
          );
        } catch (error) {
          console.warn("[karakeep] couldn't resolve media URL", error);
        }
      }
      if (candidates[0]) {
        window.open(candidates[0], "_blank", "noopener,noreferrer");
      } else {
        overlay.showNotice("Couldn't find a full-resolution media URL.");
      }
    }
    async function activateInline(entry, { force = false, allSlides = false } = {}) {
      if (entry.busy) return;
      const items = getEntryMediaItems(entry, { allSlides });
      if (items.length === 0) return;
      const dest = getDestination(plugin.id);
      const unsavedItems = force ? items : items.filter((item) => {
        const itemMode = dest.mode === "local" || item.type === "video" ? "local" : "karakeep";
        return !isSavedForMode(item.key, itemMode);
      });
      if (unsavedItems.length === 0) {
        inlineManager?.syncAll();
        return;
      }
      if (!ensureReadyForItems(unsavedItems)) return;
      const needsKarakeepList = dest.mode === "karakeep" && unsavedItems.some((item) => item.type !== "video");
      entry.busy = true;
      entry.control.setState("saving");
      const defaultList = needsKarakeepList ? await resolveEffectiveDefaultList() : void 0;
      const summary = await saveMediaItems(items, {
        list: defaultList,
        force,
        onProgress: (index, total) => {
          if (total > 1) {
            entry.control.setState("saving", `Saving ${index}/${total}\u2026`);
          }
        }
      });
      entry.busy = false;
      if (summary.ok) {
        needsAuth = false;
        const countText = summary.total > 1 ? `Saved ${summary.total} items` : "Saved";
        const destText = summary.folder ? `Downloads/${summary.folder}` : "Downloads";
        const listDisplay = summary.listName || defaultList?.name;
        let label;
        if (summary.localCount > 0 && summary.karakeepCount === 0) {
          label = `${countText} to ${destText}`;
        } else if (summary.localCount > 0 && summary.karakeepCount > 0) {
          label = `Saved ${summary.karakeepCount} to Karakeep and ${summary.localCount} to ${destText}`;
        } else {
          label = summary.warning ?? (listDisplay ? `${countText} to ${listDisplay}` : `${countText} to Karakeep`);
        }
        entry.control.setState("saved", label);
        overlay.announce(label);
        inlineManager?.syncAll();
        return;
      }
      const failure = summary.lastFailure;
      needsAuth = failure?.code === "auth";
      const errorLabel = summary.savedCount > 0 ? `Saved ${summary.savedCount}/${summary.attempted} \u2014 click to retry remaining` : failure?.message || ERROR_MESSAGES[failure?.code] || ERROR_MESSAGES.other;
      entry.control.setState("error", errorLabel);
      overlay.announce(errorLabel);
      if (needsAuth) {
        overlay.openSettings("Karakeep rejected the API key. Check it below.");
      }
      inlineManager?.syncAll();
    }
    async function saveAllVisiblePosts() {
      if (!inlineManager) return;
      if (batchCancel) {
        batchCancel();
        overlay.showNotice("Stopped batch save.");
        return;
      }
      inlineManager.scan();
      const dest = getDestination(plugin.id);
      const pendingEntries = Array.from(inlineManager.entries).filter((entry) => {
        if (entry.busy || !entry.control.host.isConnected) return false;
        const items = getEntryMediaItems(entry);
        return items.some((item) => {
          const mode = dest.mode === "local" || item.type === "video" ? "local" : "karakeep";
          return !isSavedForMode(item.key, mode);
        });
      });
      if (pendingEntries.length === 0) {
        overlay.showNotice("All visible posts are already saved.");
        return;
      }
      let cancelled = false;
      batchCancel = () => {
        cancelled = true;
      };
      let done = 0;
      try {
        for (let i = 0; i < pendingEntries.length; i += 1) {
          if (cancelled || needsAuth) break;
          overlay.showNotice(
            `Batch saving ${i + 1}/${pendingEntries.length} (run menu command again to stop)\u2026`
          );
          await activateInline(pendingEntries[i]);
          done += 1;
        }
      } finally {
        batchCancel = null;
      }
      if (!cancelled) {
        overlay.showNotice(`Batch save finished (${done} posts processed).`);
      }
    }
    function buildInlineMenuActions(entry) {
      const activeItems = getEntryMediaItems(entry);
      const allItems = getEntryMediaItems(entry, { allSlides: true });
      return {
        onOpenOriginal: () => void openEntryOriginal(entry),
        onForceSave: () => void activateInline(entry, { force: true }),
        ...allItems.length > activeItems.length ? {
          onSaveAllSlides: () => void activateInline(entry, { allSlides: true })
        } : {}
      };
    }
    async function selectInlineList(list) {
      const entry = activeInlineEntry;
      activeInlineEntry = null;
      if (!list) {
        setDefaultList(plugin.id, null);
        overlay.showNotice(`New saves from ${plugin.label} go to your inbox.`);
        return;
      }
      if (list.autoDefault) {
        setDefaultList(plugin.id, null, { clear: true });
        overlay.showNotice(
          `New saves from ${plugin.label} will auto-save to "${list.name}".`
        );
        if (entry) {
          await activateInline(entry);
        }
        return;
      }
      setDefaultList(plugin.id, list);
      if (!entry || !getConfig()) return;
      const allItems = getEntryMediaItems(entry);
      const items = allItems.filter((item) => item.type !== "video");
      if (items.length === 0) {
        if (allItems.some((item) => item.type === "video")) {
          overlay.showNotice(
            `Default list set to ${list.name} for photos (videos always save locally).`
          );
        }
        return;
      }
      const alreadySaved = [];
      let hasUnsaved = false;
      for (const item of items) {
        const bookmarkId = getKarakeepBookmarkId(item.key);
        if (bookmarkId) {
          alreadySaved.push(bookmarkId);
        } else {
          hasUnsaved = true;
        }
      }
      if (alreadySaved.length > 0 && !entry.busy) {
        entry.busy = true;
        entry.control.setState("saving", `Adding to ${list.name}\u2026`);
        let listError = null;
        for (const bookmarkId of alreadySaved) {
          try {
            await enqueue(() => addBookmarkToList(list.id, bookmarkId));
          } catch (error) {
            if (error instanceof SaveError && error.status === 404) {
              setDefaultList(plugin.id, null, { clear: true });
            }
            listError = error;
            console.warn("[karakeep] couldn't add to the list", error);
            break;
          }
        }
        entry.busy = false;
        if (listError) {
          entry.control.setState("error", describeListError(listError));
          return;
        }
        if (!hasUnsaved) {
          const label = `Added to ${list.name}`;
          entry.control.setState("saved", label);
          overlay.announce(label);
          inlineManager?.syncAll();
          return;
        }
      }
      if (hasUnsaved) {
        await activateInline(entry);
      }
    }
    async function handleNativeSave(payload) {
      const dest = getDestination(plugin.id);
      if (dest.mode !== "karakeep" || !dest.syncNativeSave) return;
      if (!getConfig() || !hasGmStorage() || !hasGmRequest() || needsAuth) return;
      const listName = payload?.listName;
      const listIcon = payload?.icon || plugin.defaultListIcon;
      const rawImages = Array.isArray(payload?.images) ? payload.images : payload?.img ? [payload.img] : [];
      if (!listName || rawImages.length === 0) return;
      const prepared = [];
      const seenKeys = /* @__PURE__ */ new Set();
      for (const img of rawImages) {
        const url = img?.currentSrc || img?.src || "";
        if (!url || !plugin.isEligibleImage(img)) continue;
        const candidates = buildImageCandidates(img, plugin);
        if (candidates.length === 0) continue;
        const imageKey = plugin.getImageKey(url);
        if (!imageKey || seenKeys.has(imageKey)) continue;
        seenKeys.add(imageKey);
        prepared.push({
          imageKey,
          candidates,
          title: pickTitle(plugin.getTitleCandidates(img), plugin.label, plugin),
          sourceUrl: plugin.getSourcePageUrl(img)
        });
      }
      if (prepared.length === 0) return;
      const uniqueTitles = disambiguateTitles(prepared.map((item) => item.title));
      const items = prepared.map((item, idx) => ({
        ...item,
        title: uniqueTitles[idx]
      }));
      await enqueue(async () => {
        let resolved;
        try {
          resolved = await findOrCreateListByName(listName, { icon: listIcon });
        } catch (error) {
          console.warn("[karakeep] couldn't resolve matching list", error);
          if (error instanceof SaveError && error.code === "auth") {
            needsAuth = error.status === 401;
            overlay.showNotice(
              error.status === 403 ? "Karakeep sync needs lists:read and lists:readwrite API scopes." : "Karakeep rejected the API key. Check settings."
            );
          } else {
            overlay.showNotice(`Karakeep list "${listName}" couldn't be synced.`);
          }
          return;
        }
        let savedCount = 0;
        let attachedCount = 0;
        let warning;
        let lastFailure = null;
        for (const item of items) {
          const existingBookmarkId = getKarakeepBookmarkId(item.imageKey);
          if (existingBookmarkId) {
            try {
              await addBookmarkToList(resolved.list.id, existingBookmarkId);
              attachedCount += 1;
            } catch (error) {
              if (error instanceof SaveError && error.status === 404) {
                clearListsCache();
                try {
                  resolved = await findOrCreateListByName(listName, {
                    icon: listIcon,
                    forceRefresh: true
                  });
                  await addBookmarkToList(resolved.list.id, existingBookmarkId);
                  attachedCount += 1;
                } catch (retryError) {
                  console.warn(
                    "[karakeep] couldn't attach saved item to list",
                    retryError
                  );
                  if (!warning) warning = describeListError(retryError);
                }
              } else {
                console.warn(
                  "[karakeep] couldn't attach saved item to list",
                  error
                );
                if (!warning) warning = describeListError(error);
              }
            }
            continue;
          }
          const tags = dest.autoTag ? buildAutoTags({
            site: plugin.id,
            collection: listName !== plugin.defaultListName ? listName : void 0
          }) : void 0;
          const result = await performSave({
            candidates: item.candidates,
            imageKey: item.imageKey,
            title: item.title,
            sourceUrl: item.sourceUrl,
            listId: resolved.list.id,
            tags
          });
          if (result.ok) {
            needsAuth = false;
            savedCount += 1;
            let itemWarning = result.warning;
            if (result.listNotFound && result.bookmarkId) {
              clearListsCache();
              try {
                resolved = await findOrCreateListByName(listName, {
                  icon: listIcon,
                  forceRefresh: true
                });
                await addBookmarkToList(resolved.list.id, result.bookmarkId);
                itemWarning = void 0;
              } catch (retryError) {
                itemWarning = describeListError(retryError);
              }
            }
            if (itemWarning && !warning) warning = itemWarning;
            continue;
          }
          lastFailure = result;
          if (result.code === "auth") {
            needsAuth = true;
            break;
          }
          if (result.code === "rate_limited") {
            break;
          }
        }
        const totalDone = savedCount + attachedCount;
        if (totalDone > 0) {
          const countLabel = totalDone > 1 ? ` ${totalDone} images` : "";
          let notice;
          if (warning) {
            notice = warning;
          } else if (resolved.created) {
            notice = `Created Karakeep list "${resolved.list.name}" & saved${countLabel || " image"}`;
          } else if (savedCount > 0) {
            notice = `Saved${countLabel} to Karakeep list "${resolved.list.name}"`;
          } else {
            notice = `Added${countLabel} to Karakeep list "${resolved.list.name}"`;
          }
          overlay.showNotice(notice);
          inlineManager?.syncAll();
          return;
        }
        if (lastFailure) {
          overlay.showNotice(
            `Karakeep sync failed: ${lastFailure.message || ERROR_MESSAGES[lastFailure.code] || ERROR_MESSAGES.other}`
          );
        } else if (warning) {
          overlay.showNotice(warning);
        }
      });
    }
    if (typeof plugin.observeNativeSave === "function") {
      plugin.observeNativeSave((payload) => {
        void handleNativeSave(payload);
      });
    }
    if (isInlineMode) {
      inlineManager = new InlineManager({
        plugin,
        getOptions: () => {
          const dest = getDestination(plugin.id);
          return {
            mode: dest.mode,
            allowVideos: true,
            localFolder: dest.folder
          };
        },
        onActivate: (entry) => void activateInline(entry),
        onContextMenu: (entry, x2, y) => {
          activeInlineEntry = entry;
          void overlay.openMenu(x2, y, buildInlineMenuActions(entry));
        }
      });
      inlineManager.start();
      console.info(`[karakeep] image saver ready (${plugin.label}, inline)`);
      return;
    }
    document.addEventListener("pointermove", onPointerMove, {
      passive: true,
      capture: true
    });
    window.addEventListener("scroll", onScrollOrResize, {
      passive: true,
      capture: true
    });
    window.addEventListener("resize", onScrollOrResize, { passive: true });
    document.addEventListener("mouseleave", () => {
      lastPointer = null;
      hideNow();
    });
    function scheduleHoverSync() {
      if (hoverFrame) return;
      hoverFrame = window.requestAnimationFrame(() => {
        hoverFrame = 0;
        if (!lastPointer) {
          hideNow();
          return;
        }
        syncHoverAt(lastPointer.x, lastPointer.y);
      });
    }
    function syncHoverAt(x2, y) {
      if (overlay.settingsOpen || overlay.menuOpen || busy) return;
      if (buttonHovered) {
        if (current?.img?.isConnected) {
          overlay.positionButton(current.img.getBoundingClientRect());
        }
        return;
      }
      const img = findImageAt(x2, y, overlay.host);
      if (!img) {
        hideNow();
        return;
      }
      if (current?.img === img) {
        overlay.positionButton(img.getBoundingClientRect());
        return;
      }
      showFor(img);
    }
    function onPointerMove(event) {
      lastPointer = { x: event.clientX, y: event.clientY };
      if (overlay.settingsOpen || overlay.menuOpen || busy) return;
      scheduleHoverSync();
    }
    function showFor(img) {
      cancelFlash();
      const url = img.currentSrc || img.src;
      if (!url || !plugin.isEligibleImage(img)) {
        hideNow();
        return;
      }
      const rect = img.getBoundingClientRect();
      if (!isLargeEnough(img, rect)) {
        hideNow();
        return;
      }
      const key = plugin.getImageKey(url);
      const dest = getDestination(plugin.id);
      current = { img, key };
      if (isSavedForMode(key, dest.mode)) {
        overlay.showButton(rect, "saved", "Already saved");
      } else if (dest.mode === "local") {
        const target = dest.folder ? `Downloads/${dest.folder}` : "Downloads";
        overlay.showButton(
          rect,
          "idle",
          `Save image to ${target} (right-click for options)`
        );
      } else {
        overlay.showButton(rect, "idle");
      }
    }
    function pointerStillOn(img) {
      if (buttonHovered) return true;
      if (!lastPointer) return false;
      return findImageAt(lastPointer.x, lastPointer.y, overlay.host) === img;
    }
    function reconcilePointerAfterBusy(previousImg, showDelayMs) {
      if (overlay.settingsOpen || overlay.menuOpen) return;
      if (lastPointer && !buttonHovered) {
        const hovered = findImageAt(lastPointer.x, lastPointer.y, overlay.host);
        if (hovered && hovered !== previousImg) {
          showFor(hovered);
          return;
        }
        if (!hovered) {
          scheduleFlashHide(current?.key, showDelayMs);
          return;
        }
      }
      if (showDelayMs > 0) {
        scheduleFlashHide(current?.key, showDelayMs);
      }
    }
    async function activate() {
      if (!current) return;
      if (!ensureReadyToSave()) return;
      const dest = getDestination(plugin.id);
      if (busy || isSavedForMode(current.key, dest.mode)) return;
      const { img, key } = current;
      const candidates = buildImageCandidates(img, plugin);
      if (candidates.length === 0) return;
      const title = pickTitle(
        plugin.getTitleCandidates(img),
        plugin.label,
        plugin
      );
      const sourceUrl = plugin.getSourcePageUrl(img);
      busy = true;
      pendingList = void 0;
      cancelFlash();
      overlay.setState("saving");
      const defaultList = dest.mode === "karakeep" ? await resolveEffectiveDefaultList() : void 0;
      const result = await enqueue(
        () => dest.mode === "local" ? performLocalSave({
          candidates,
          imageKey: key,
          title,
          folder: dest.folder,
          mediaType: "image"
        }) : performSave({
          candidates,
          imageKey: key,
          title,
          sourceUrl,
          listId: defaultList?.id
        })
      );
      let statusMessage;
      if (result.ok && dest.mode === "karakeep") {
        if (result.listNotFound) {
          setDefaultList(plugin.id, null, { clear: true });
        }
        if (pendingList !== void 0) {
          const chosen = pendingList;
          pendingList = void 0;
          if (chosen?.id && chosen.id !== defaultList?.id) {
            try {
              await enqueue(
                () => addBookmarkToList(chosen.id, result.bookmarkId)
              );
              statusMessage = `Saved to ${chosen.name}`;
            } catch (error) {
              if (error instanceof SaveError && error.status === 404) {
                setDefaultList(plugin.id, null, { clear: true });
              }
              console.warn(
                "[karakeep] saved, but couldn't add to the chosen list",
                error
              );
              statusMessage = describeListError(error);
            }
          }
        }
      } else {
        pendingList = void 0;
      }
      busy = false;
      if (result.ok) {
        needsAuth = false;
        const label = dest.mode === "local" ? `Saved to ${dest.folder ? `Downloads/${dest.folder}` : "Downloads"}` : statusMessage ?? result.warning ?? (defaultList?.name ? `Saved to ${defaultList.name}` : void 0);
        if (current?.key === key) {
          overlay.setState("saved", label);
        }
        reconcilePointerAfterBusy(img, SAVED_FLASH_MS);
        return;
      }
      needsAuth = result.code === "auth";
      if (current?.key === key) {
        overlay.setState(
          "error",
          result.message || ERROR_MESSAGES[result.code] || ERROR_MESSAGES.other
        );
      }
      if (needsAuth) {
        overlay.openSettings("Karakeep rejected the API key. Check it below.");
        return;
      }
      if (!pointerStillOn(img)) {
        reconcilePointerAfterBusy(img, SAVED_FLASH_MS);
      }
    }
    function scheduleFlashHide(expectedKey, delayMs) {
      cancelFlash();
      flashTimer = window.setTimeout(() => {
        flashTimer = void 0;
        if (current?.key === expectedKey && !overlay.menuOpen && !busy) {
          hideNow();
        }
      }, delayMs);
    }
    function cancelFlash() {
      if (flashTimer !== void 0) {
        window.clearTimeout(flashTimer);
        flashTimer = void 0;
      }
    }
    function onScrollOrResize() {
      overlay.closeMenu();
      if (busy && current?.img?.isConnected) {
        const rect = current.img.getBoundingClientRect();
        const inView = rect.bottom > 0 && rect.top < window.innerHeight;
        if (inView) {
          overlay.positionButton(rect);
        }
        overlay.setButtonVisible(inView);
        return;
      }
      if (!lastPointer) {
        hideNow();
        return;
      }
      scheduleHoverSync();
    }
    function hideNow() {
      if (busy) return;
      cancelFlash();
      overlay.closeMenu();
      current = null;
      overlay.hideButton();
    }
    async function selectList(list) {
      if (!list) {
        setDefaultList(plugin.id, null);
        if (busy) {
          pendingList = null;
          return;
        }
        if (current) {
          const dest = getDestination(plugin.id);
          overlay.setState(
            isSavedForMode(current.key, dest.mode) ? "saved" : "idle",
            "New saves from this site go to your inbox"
          );
        }
        return;
      }
      if (list.autoDefault) {
        setDefaultList(plugin.id, null, { clear: true });
        overlay.showNotice(
          `New saves from ${plugin.label} will auto-save to "${list.name}".`
        );
        if (current && !busy) {
          await activate();
        }
        return;
      }
      setDefaultList(plugin.id, list);
      if (!getConfig() || !current) return;
      if (busy) {
        pendingList = list;
        return;
      }
      const targetKey = current.key;
      const bookmarkId = getKarakeepBookmarkId(targetKey);
      if (bookmarkId) {
        try {
          await enqueue(() => addBookmarkToList(list.id, bookmarkId));
          if (current?.key === targetKey) {
            overlay.setState("saved", `Added to ${list.name}`);
          }
        } catch (error) {
          if (error instanceof SaveError && error.status === 404) {
            setDefaultList(plugin.id, null, { clear: true });
          }
          console.warn("[karakeep] couldn't add to the list", error);
          if (current?.key === targetKey) {
            overlay.setState("error", describeListError(error));
          }
        }
        return;
      }
      await activate();
    }
    console.info(`[karakeep] image saver ready (${plugin.label})`);
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
