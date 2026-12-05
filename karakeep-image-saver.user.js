// ==UserScript==
// @name         Karakeep: save images
// @namespace    karakeep.image-saver
// @version      0.2.1
// @description  Save images from supported sites to Karakeep with one click.
// @run-at       document-idle
// @noframes
// @match        https://*.pinterest.ca/*
// @match        https://*.pinterest.co.uk/*
// @match        https://*.pinterest.com.au/*
// @match        https://*.pinterest.com/*
// @match        https://*.pinterest.de/*
// @match        https://*.pinterest.fr/*
// @include      /^https:\/\/(www\.)?pinterest\.[a-z]{2,3}(\.[a-z]{2})?\//
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_xmlhttpRequest
// @connect      *
// ==/UserScript==
//
// GENERATED FILE — edit src/ and run `node build.mjs`.
"use strict";

(() => {
  // src/plugins/pinterest.js
  var PINIMG_URL = /^https:\/\/[^/]*\.pinimg\.com\//;
  var PIN_CONTAINER = '[data-test-id="pin"], [data-test-id="pinWrapper"], [data-grid-item]';
  var PIN_LINK = 'a[href*="/pin/"]';
  var PINIMG_SIZE_SEGMENT = /^(?:\d+x\d*|originals)(?:_[A-Za-z0-9]+)?$/i;
  var PINIMG_UPGRADE_SIZES = ["1200x", "736x", "474x"];
  function textOf(element) {
    return element?.textContent?.trim() || void 0;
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
    if (!imageUrl) return [];
    const currentRank = pinimgSizeRank(imageUrl) ?? 0;
    const entries = [];
    const seen = /* @__PURE__ */ new Set();
    const add = (url, rank) => {
      if (!url || seen.has(url)) return;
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
      const rank = pinimgSizeRank(candidate.url);
      add(candidate.url, rank ?? candidate.width ?? 0);
    }
    add(imageUrl, currentRank);
    return entries.sort((a, b) => b.rank - a.rank).map((entry) => entry.url);
  }
  var pinterest = {
    id: "pinterest",
    label: "Pinterest",
    description: "Show a save button when you hover a pin image.",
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
      return /(^|\.)pinterest\.[a-z.]+$/i.test(hostname);
    },
    isEligibleImage(img) {
      return PINIMG_URL.test(img.currentSrc || img.src || "");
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
        textOf(container?.querySelector('[data-test-id="pinTitle"]')),
        isPinPage ? textOf(document.querySelector('[data-test-id="pinTitle"]')) : void 0,
        pinLink?.getAttribute("aria-label"),
        pinLink?.getAttribute("title"),
        isPinPage ? textOf(document.querySelector("h1")) : void 0,
        document.title
      ];
    },
    getSourcePageUrl(img) {
      const link = img.closest(PIN_LINK);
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
    }
  };

  // src/plugins/index.js
  var SITE_PLUGINS = [pinterest];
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
    const fromManager = readSecret(key, void 0);
    if (fromManager !== void 0) return fromManager;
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
  var savedImages = load();
  function load() {
    const raw = readStorage(SAVED_KEY, {});
    return raw && typeof raw === "object" ? raw : {};
  }
  function isSaved(key) {
    return Boolean(savedImages[key]);
  }
  function getSavedEntry(key) {
    return savedImages[key];
  }
  function markSaved(key, bookmarkId) {
    savedImages[key] = { at: Date.now(), id: bookmarkId };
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
    savedImages = {};
    writeStorage(SAVED_KEY, savedImages);
  }

  // src/core/config.js
  var CONFIG_KEY = "karakeep.config";
  var config = normalizeConfig(readSecret(CONFIG_KEY, null));
  function getConfig() {
    return config;
  }
  function getDefaultList(pluginId) {
    return config?.lists?.[pluginId];
  }
  function setDefaultList(pluginId, list) {
    if (!pluginId) return false;
    const lists = { ...config?.lists };
    if (list?.id) {
      lists[pluginId] = { id: list.id, name: list.name ?? "" };
    } else {
      delete lists[pluginId];
    }
    return saveConfig({ lists });
  }
  function normalizeConfig(raw) {
    if (!raw || typeof raw !== "object") return null;
    const server = typeof raw.server === "string" ? raw.server.trim().replace(/\/+$/, "") : "";
    const apiKey = typeof raw.apiKey === "string" ? raw.apiKey.trim() : "";
    if (!server || !apiKey) return null;
    if (!/^https?:\/\//i.test(server)) return null;
    return { server, apiKey, lists: normalizeLists(raw.lists) };
  }
  function normalizeLists(raw) {
    if (!raw || typeof raw !== "object") return {};
    const lists = {};
    for (const [pluginId, entry] of Object.entries(raw)) {
      if (!pluginId || !entry || typeof entry !== "object") continue;
      if (typeof entry.id !== "string" || !entry.id) continue;
      lists[pluginId] = {
        id: entry.id,
        name: typeof entry.name === "string" ? entry.name : ""
      };
    }
    return lists;
  }
  function saveConfig(partial) {
    const normalized = normalizeConfig({ ...config, ...partial });
    if (!normalized) return false;
    const contextChanged = !config || config.server !== normalized.server || config.apiKey !== normalized.apiKey;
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

  // src/core/http.js
  var FETCH_TIMEOUT_MS = 3e4;
  var SaveError = class extends Error {
    constructor(code, message, detail, retryable) {
      super(message);
      this.name = "SaveError";
      this.code = code;
      this.detail = detail || "";
      this.retryable = retryable === true;
    }
  };
  function timeoutSignal(ms) {
    if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
      return AbortSignal.timeout(ms);
    }
    const controller = new AbortController();
    setTimeout(() => controller.abort(), ms);
    return controller.signal;
  }
  function headerValue(rawHeaders, name) {
    if (!rawHeaders) return "";
    for (const line of String(rawHeaders).split(/\r?\n/)) {
      const separator = line.indexOf(":");
      if (separator === -1) continue;
      if (line.slice(0, separator).trim().toLowerCase() === name) {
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
    if (status === 401) {
      return new SaveError("auth", "Sign in to Karakeep", detail);
    }
    if (status === 403) {
      return /scope/i.test(detail) ? new SaveError("auth", "API key is missing a scope", detail) : new SaveError("other", "Karakeep refused the request", detail);
    }
    if (status === 413) {
      return new SaveError(
        "too_large",
        "Image is too large for Karakeep",
        detail,
        true
      );
    }
    if (status === 429) {
      return new SaveError("rate_limited", "Too many saves", detail);
    }
    if (status === 400) {
      return new SaveError(
        "unsupported",
        "Karakeep rejected the image",
        detail,
        true
      );
    }
    return new SaveError("other", "Karakeep request failed", detail);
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
    if (hasGmRequest()) {
      const response2 = await gmRequest(options);
      return { status: response2.status, text: response2.responseText || "" };
    }
    let response;
    try {
      response = await fetch(options.url, {
        method: options.method,
        headers: options.headers,
        body: options.data,
        credentials: "omit",
        signal: timeoutSignal(FETCH_TIMEOUT_MS)
      });
    } catch (error) {
      console.warn("[karakeep] request failed", error);
      throw new SaveError("network", "Couldn't reach Karakeep");
    }
    return { status: response.status, text: await response.text() };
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

  // src/core/karakeep.js
  var IMAGE_ACCEPT = "image/jpeg,image/png,image/webp,image/gif";
  var SUPPORTED_IMAGE_TYPES = /* @__PURE__ */ new Set([
    "image/jpeg",
    "image/png",
    "image/gif",
    "image/webp"
  ]);
  async function testConnection() {
    const config2 = getConfig();
    if (!config2) throw new SaveError("auth", "Not configured");
    const user = await apiJson({
      method: "GET",
      url: `${config2.server}/api/v1/users/me`,
      headers: { Authorization: `Bearer ${config2.apiKey}` }
    });
    return user?.email || user?.name || user?.id || "connected";
  }
  function describeTestError(error) {
    if (error instanceof SaveError) {
      if (error.code === "auth") return "That API key was rejected.";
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
      if (error instanceof SaveError) {
        error.retryable = true;
      }
      throw error;
    }
  }
  async function downloadImageOnce(imageUrl) {
    if (hasGmRequest()) {
      let response2;
      try {
        response2 = await gmRequest({
          url: imageUrl,
          headers: { Accept: IMAGE_ACCEPT },
          responseType: "blob"
        });
      } catch (error) {
        console.warn("[karakeep] image download failed", error);
        throw new SaveError("network", "Couldn't download the image");
      }
      if (response2.status < 200 || response2.status >= 300) {
        throw new SaveError(
          "network",
          `Couldn't download the image (${response2.status})`
        );
      }
      const headerType = headerValue(response2.responseHeaders, "content-type");
      if (response2.response instanceof Blob) {
        return validateImage(response2.response, headerType);
      }
      if (response2.response instanceof ArrayBuffer) {
        return validateImage(
          new Blob([response2.response], { type: headerType }),
          headerType
        );
      }
      throw new SaveError("network", "Unexpected image response");
    }
    let response;
    try {
      response = await fetch(imageUrl, {
        headers: { Accept: IMAGE_ACCEPT },
        credentials: "omit",
        signal: timeoutSignal(FETCH_TIMEOUT_MS)
      });
    } catch (error) {
      console.warn("[karakeep] image download failed", error);
      throw new SaveError("network", "Couldn't download the image");
    }
    if (!response.ok) {
      throw new SaveError(
        "network",
        `Couldn't download the image (${response.status})`
      );
    }
    return validateImage(
      await response.blob(),
      response.headers.get("content-type") || ""
    );
  }
  function buildMultipartBody(blob, fileName, contentType) {
    const boundary = `----karakeep${Date.now().toString(16)}${Math.random().toString(16).slice(2, 10)}`;
    const safeName = fileName.replace(/["\r\n]/g, "_");
    const head = `--${boundary}\r
Content-Disposition: form-data; name="file"; filename="${safeName}"\r
Content-Type: ${contentType || "application/octet-stream"}\r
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
  async function uploadAsset(blob, fileName, contentType) {
    const config2 = getConfig();
    const multipart = buildMultipartBody(blob, fileName, contentType);
    const body = await apiJson({
      method: "POST",
      url: `${config2.server}/api/assets`,
      headers: {
        Authorization: `Bearer ${config2.apiKey}`,
        "Content-Type": multipart.contentType
      },
      data: multipart.body
    });
    if (!body?.assetId) {
      throw new SaveError("other", "Upload returned no asset id");
    }
    return body;
  }
  async function createBookmark(options) {
    const config2 = getConfig();
    const body = await apiJson({
      method: "POST",
      url: `${config2.server}/api/v1/bookmarks`,
      headers: {
        Authorization: `Bearer ${config2.apiKey}`,
        "Content-Type": "application/json"
      },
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
    if (!body?.id) {
      throw new SaveError("other", "Bookmark was created without an id");
    }
    return body;
  }
  async function fetchLists() {
    const config2 = getConfig();
    if (!config2) throw new SaveError("auth", "Not configured");
    const body = await apiJson({
      method: "GET",
      url: `${config2.server}/api/v1/lists`,
      headers: { Authorization: `Bearer ${config2.apiKey}` }
    });
    const lists = Array.isArray(body?.lists) ? body.lists : [];
    return lists.filter((list) => list && (list.type ?? "manual") === "manual").filter((list) => list.userRole === "owner" || list.userRole === "editor").sort((a, b) => String(a.name).localeCompare(String(b.name)));
  }
  async function addBookmarkToList(listId, bookmarkId) {
    const config2 = getConfig();
    const { status, text } = await apiRequest({
      method: "PUT",
      url: `${config2.server}/api/v1/lists/${encodeURIComponent(listId)}/bookmarks/${encodeURIComponent(bookmarkId)}`,
      headers: { Authorization: `Bearer ${config2.apiKey}` }
    });
    if (status < 200 || status >= 300) {
      throw httpError(status, parseErrorText(text));
    }
  }

  // src/core/naming.js
  var MAX_TITLE_LENGTH = 200;
  var NOISE_TITLES = /* @__PURE__ */ new Set([
    "image",
    "images",
    "photo",
    "photos",
    "picture",
    "pictures",
    "pin",
    "pinterest",
    "saved",
    "untitled"
  ]);
  var IMAGE_EXTENSIONS = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/gif": ".gif",
    "image/webp": ".webp"
  };
  function cleanTitle(raw) {
    if (!raw) return "";
    let title = String(raw).replace(/\s+/g, " ").trim();
    title = title.replace(/\s*\|\s*pinterest\s*$/i, "");
    title = title.replace(
      /^(?:this (?:pin )?(?:may )?contains?(?: an image of)?|image of|photo of|picture of)\s*:?\s*/i,
      ""
    );
    return title.slice(0, MAX_TITLE_LENGTH).trim();
  }
  function pickTitle(candidates, fallbackPrefix, now) {
    for (const candidate of candidates) {
      const title = cleanTitle(candidate);
      if (title.length >= 3 && !NOISE_TITLES.has(title.toLowerCase())) {
        return title;
      }
    }
    return `${fallbackPrefix} image ${formatTimestamp(now || /* @__PURE__ */ new Date())}`;
  }
  function slugify(title, maxLength) {
    return String(title).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, maxLength || 80).replace(/-$/, "");
  }
  function extensionForContentType(contentType) {
    return IMAGE_EXTENSIONS[contentType] || ".jpg";
  }
  function buildFileName(title, contentType) {
    return `${slugify(title) || "image"}${extensionForContentType(contentType)}`;
  }
  function formatTimestamp(date) {
    const pad = (value) => String(value).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  // src/core/save.js
  var ERROR_MESSAGES = {
    auth: "Sign in to Karakeep \u2014 click to open settings",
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
      if (error.detail) {
        return `Saved, but not added to the list: ${error.detail}`;
      }
    }
    return "Saved, but not added to the list";
  }
  async function saveOne(imageUrl, { imageKey, title, sourceUrl, listId }) {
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
    if (listId) {
      try {
        await addBookmarkToList(listId, bookmark.id);
      } catch (error) {
        console.warn("[karakeep] saved, but couldn't add to the list", error);
        return { bookmarkId: bookmark.id, warning: describeListError(error) };
      }
    }
    return { bookmarkId: bookmark.id };
  }
  async function performSave({
    candidates,
    imageKey,
    title,
    sourceUrl,
    listId,
    saveImage = saveOne
  }) {
    let lastError = null;
    for (const imageUrl of candidates) {
      try {
        const result = await saveImage(imageUrl, {
          imageKey,
          title,
          sourceUrl,
          listId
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

  // src/core/ui.js
  var ICONS = {
    idle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/><path d="M12 7v6"/><path d="M9 10h6"/></svg>',
    saving: '<svg class="spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-6.22-8.56"/></svg>',
    saved: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>',
    error: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v5"/><path d="M12 16.5h.01"/></svg>'
  };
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
  .ks-hint { margin: 10px 0 0; font-size: 11px; color: #7a7a82; }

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
      this.button.innerHTML = ICONS.idle;
      this.button.title = TITLES.idle;
      this.button.setAttribute("aria-label", TITLES.idle);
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
      this.shadow.append(style, this.button, this.menu, this.panel.root);
    }
    createMenu() {
      const root = document.createElement("div");
      root.className = "ks-menu";
      root.setAttribute("role", "menu");
      root.setAttribute("aria-label", "Save to a Karakeep list");
      return root;
    }
    async openMenu(x, y) {
      if (this.settingsOpen) return;
      this.mount();
      this.menuOpen = true;
      this.renderMenuMessage("Loading lists\u2026");
      this.menu.classList.add("visible");
      this.positionMenu(x, y);
      let lists;
      try {
        lists = await fetchLists();
      } catch (error) {
        if (!this.menuOpen) return;
        this.renderMenuError(error);
        this.positionMenu(x, y);
        return;
      }
      if (!this.menuOpen) return;
      this.renderMenuLists(lists);
      this.positionMenu(x, y);
    }
    closeMenu() {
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
    renderMenuError(error) {
      let message = "Couldn't load your lists.";
      if (!getConfig()) {
        message = "Set your Karakeep server and API key first.";
      } else if (error instanceof SaveError && error.code === "auth") {
        message = "Your API key needs the lists scopes (lists:read, lists:readwrite).";
      } else if (error instanceof SaveError) {
        message = error.message;
      }
      this.renderMenuMessage(message);
    }
    renderMenuLists(lists) {
      this.menu.textContent = "";
      const defaultList = getDefaultList(this.handlers.pluginId);
      const header = document.createElement("div");
      header.className = "ks-menu-header";
      header.textContent = "Save to list";
      const body = document.createElement("div");
      body.append(this.menuItem("No list (inbox)", !defaultList, null));
      for (const list of lists) {
        const label = list.icon ? `${list.icon} ${list.name}` : list.name;
        body.append(this.menuItem(label, defaultList?.id === list.id, list));
      }
      if (lists.length === 0) {
        const empty = document.createElement("div");
        empty.className = "ks-menu-note";
        empty.textContent = "No editable lists yet.";
        body.append(empty);
      }
      const foot = document.createElement("div");
      foot.className = "ks-menu-foot";
      foot.textContent = "Becomes the default for this site.";
      this.menu.append(header, body, foot);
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
    positionMenu(x, y) {
      this.menu.style.left = `${x}px`;
      this.menu.style.top = `${y}px`;
      const rect = this.menu.getBoundingClientRect();
      const left = Math.min(x, window.innerWidth - rect.width - 8);
      const top = Math.min(y, window.innerHeight - rect.height - 8);
      this.menu.style.left = `${Math.max(8, left)}px`;
      this.menu.style.top = `${Math.max(8, top)}px`;
    }
    createPanel() {
      const root = document.createElement("div");
      root.className = "ks-panel";
      root.setAttribute("role", "dialog");
      root.setAttribute("aria-label", "Karakeep settings");
      root.innerHTML = `
      <div class="ks-panel-header">
        <span>Karakeep</span>
        <button class="ks-close" type="button" aria-label="Close">\xD7</button>
      </div>
      <label class="ks-field">
        <span>Server URL</span>
        <input class="ks-input ks-server" type="url" placeholder="https://karakeep.example.com" autocomplete="off" spellcheck="false" />
      </label>
      <label class="ks-field">
        <span>API key</span>
        <input class="ks-input ks-key" type="password" placeholder="Paste your API key" autocomplete="off" spellcheck="false" />
      </label>
      <div class="ks-actions">
        <button class="ks-primary" type="button">Save &amp; test</button>
      </div>
      <div class="ks-status" role="status"></div>
      <p class="ks-hint">Create a key with the <code>assets</code>,
      <code>bookmarks</code> and <code>lists</code> scopes.</p>
    `;
      const serverInput = root.querySelector(".ks-server");
      const keyInput = root.querySelector(".ks-key");
      const status = root.querySelector(".ks-status");
      const submit = root.querySelector(".ks-primary");
      root.querySelector(".ks-close").addEventListener("click", () => this.closeSettings());
      submit.addEventListener("click", () => this.submitSettings());
      for (const input of [serverInput, keyInput]) {
        input.addEventListener("keydown", (event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            this.submitSettings();
          }
        });
      }
      return { root, serverInput, keyInput, status, submit };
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
    }
    hideButton() {
      this.button.classList.remove("visible");
    }
    setState(state, message) {
      this.button.dataset.state = state;
      this.button.innerHTML = ICONS[state];
      const label = message || TITLES[state];
      this.button.title = label;
      this.button.setAttribute("aria-label", label);
    }
    openSettings(message) {
      this.mount();
      this.hideButton();
      this.settingsOpen = true;
      const config2 = getConfig();
      const { serverInput, keyInput, status, root } = this.panel;
      const storageProblem = hasGmStorage() ? void 0 : "This userscript manager isn't providing GM_setValue, so the API key can't be stored safely.";
      serverInput.value = config2?.server || "";
      keyInput.value = config2?.apiKey || "";
      status.textContent = storageProblem || message || "";
      status.dataset.tone = storageProblem || message ? "error" : "";
      root.classList.add("visible");
      setTimeout(() => serverInput.focus(), 0);
    }
    closeSettings() {
      this.settingsOpen = false;
      this.panel.root.classList.remove("visible");
    }
    setStatus(message, tone) {
      const { status } = this.panel;
      status.textContent = message;
      status.dataset.tone = tone || "";
    }
    async submitSettings() {
      const { serverInput, keyInput, submit } = this.panel;
      const server = serverInput.value.trim();
      const apiKey = keyInput.value.trim();
      if (!hasGmStorage()) {
        this.setStatus(
          "This userscript manager isn't providing GM_setValue, so the API key can't be stored safely. Enable the storage grant and reload.",
          "error"
        );
        return;
      }
      if (!/^https?:\/\//i.test(server) || !apiKey) {
        this.setStatus("Enter a server URL and an API key.", "error");
        return;
      }
      if (!saveConfig({ server, apiKey })) {
        this.setStatus("That server URL doesn't look right.", "error");
        return;
      }
      submit.disabled = true;
      this.setStatus("Testing connection\u2026", "");
      try {
        const who = await testConnection();
        this.setStatus(`Connected as ${who}`, "ok");
        this.handlers.onSettingsChanged();
        setTimeout(() => this.closeSettings(), 900);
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

  // src/core/index.js
  var MIN_IMAGE_SIZE = 120;
  var POINTER_THROTTLE_MS = 80;
  var HIDE_DELAY_MS = 250;
  var SAVED_FLASH_MS = 1600;
  function findImageAt(x, y, ownHost) {
    const elements = document.elementsFromPoint(x, y);
    for (const element of elements) {
      if (element === ownHost) continue;
      if (element instanceof HTMLImageElement) return element;
    }
    for (const element of elements.slice(0, 8)) {
      if (!(element instanceof Element) || element === ownHost) continue;
      const scope = element.closest("a, picture, figure, [role='link']");
      if (!scope) continue;
      for (const img of scope.querySelectorAll("img")) {
        if (containsPoint(img, x, y)) return img;
      }
    }
    return null;
  }
  function containsPoint(element, x, y) {
    const rect = element.getBoundingClientRect();
    return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
  }
  function buildImageCandidates(img, plugin) {
    const current = img.currentSrc || img.src;
    const candidates = plugin.getImageCandidates?.(img) ?? [];
    if (current && !candidates.includes(current)) candidates.push(current);
    return candidates;
  }
  function isLargeEnough(img, rect) {
    const width = Math.max(rect.width, img.naturalWidth || 0);
    const height = Math.max(rect.height, img.naturalHeight || 0);
    return width >= MIN_IMAGE_SIZE && height >= MIN_IMAGE_SIZE;
  }
  function start() {
    const plugin = getPluginForHost(location.hostname);
    if (!plugin) return;
    if (!hasGmStorage()) {
      console.warn(
        "[karakeep] GM_setValue is unavailable, so the API key cannot be stored. Enable the userscript manager's storage grant."
      );
    }
    let current = null;
    let hideTimer;
    let lastPointerCheck = 0;
    let busy = false;
    let needsAuth = false;
    let queue = Promise.resolve();
    function enqueue(task) {
      const run = queue.then(task, task);
      queue = run.catch(() => {
      });
      return run;
    }
    const overlay = new Overlay({
      pluginId: plugin.id,
      onActivate: () => activate(),
      onHoverStart: cancelHide,
      onHoverEnd: scheduleHide,
      onSettingsChanged: () => {
        needsAuth = false;
      },
      onSelectList: (list) => void selectList(list)
    });
    if (typeof GM_registerMenuCommand === "function") {
      GM_registerMenuCommand("Karakeep: settings", () => {
        overlay.openSettings();
      });
      GM_registerMenuCommand("Karakeep: forget saved images", () => {
        resetSaved();
        hideNow();
        console.info("[karakeep] cleared the saved-image memory");
      });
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
    document.addEventListener("mouseleave", hideNow);
    function onPointerMove(event) {
      if (overlay.settingsOpen || overlay.menuOpen) return;
      const now = performance.now();
      if (now - lastPointerCheck < POINTER_THROTTLE_MS) return;
      lastPointerCheck = now;
      const img = findImageAt(event.clientX, event.clientY, overlay.host);
      if (!img) {
        scheduleHide();
        return;
      }
      if (current?.img === img) return;
      showFor(img);
    }
    function showFor(img) {
      cancelHide();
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
      current = { img, key };
      if (isSaved(key)) {
        overlay.showButton(rect, "saved", "Already saved to Karakeep");
      } else {
        overlay.showButton(rect, "idle");
      }
    }
    async function activate() {
      if (!current) return;
      if (!hasGmStorage()) {
        overlay.openSettings();
        return;
      }
      const config2 = getConfig();
      if (!config2) {
        overlay.openSettings(
          "Set your Karakeep server and API key to start saving images."
        );
        return;
      }
      if (needsAuth) {
        overlay.openSettings("Sign in to Karakeep to start saving images.");
        return;
      }
      if (busy || isSaved(current.key)) return;
      const { img, key } = current;
      if (!(img.currentSrc || img.src)) return;
      const title = pickTitle(plugin.getTitleCandidates(img), plugin.label);
      const sourceUrl = plugin.getSourcePageUrl(img);
      const candidates = buildImageCandidates(img, plugin);
      const defaultList = getDefaultList(plugin.id);
      busy = true;
      overlay.setState("saving");
      const result = await enqueue(
        () => performSave({
          candidates,
          imageKey: key,
          title,
          sourceUrl,
          listId: defaultList?.id
        })
      );
      busy = false;
      if (result.ok) {
        needsAuth = false;
        overlay.setState(
          "saved",
          result.warning ?? (defaultList?.name ? `Saved to ${defaultList.name}` : void 0)
        );
        setTimeout(() => {
          if (current?.key === key) hideNow();
        }, SAVED_FLASH_MS);
        return;
      }
      needsAuth = result.code === "auth";
      overlay.setState(
        "error",
        ERROR_MESSAGES[result.code] || ERROR_MESSAGES.other
      );
      if (needsAuth) {
        overlay.openSettings("Karakeep rejected the API key. Check it below.");
      }
    }
    function scheduleHide() {
      if (busy || overlay.menuOpen) return;
      cancelHide();
      hideTimer = window.setTimeout(hideNow, HIDE_DELAY_MS);
    }
    function onScrollOrResize() {
      overlay.closeMenu();
      scheduleHide();
    }
    function cancelHide() {
      if (hideTimer !== void 0) {
        window.clearTimeout(hideTimer);
        hideTimer = void 0;
      }
    }
    function hideNow() {
      if (busy) return;
      cancelHide();
      overlay.closeMenu();
      current = null;
      overlay.hideButton();
    }
    async function selectList(list) {
      if (!list) {
        setDefaultList(plugin.id, null);
        if (current) {
          overlay.setState(
            isSaved(current.key) ? "saved" : "idle",
            "New saves from this site go to your inbox"
          );
        }
        return;
      }
      setDefaultList(plugin.id, list);
      if (!getConfig() || !current) return;
      const existing = getSavedEntry(current.key);
      if (existing?.id) {
        try {
          await addBookmarkToList(list.id, existing.id);
          overlay.setState("saved", `Added to ${list.name}`);
        } catch (error) {
          console.warn("[karakeep] couldn't add to the list", error);
          overlay.setState("error", describeListError(error));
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
