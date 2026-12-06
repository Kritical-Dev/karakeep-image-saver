// ==UserScript==
// @name         Karakeep: save images
// @namespace    karakeep.image-saver
// @version      0.9.0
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
// @match        https://twitter.com/*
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
  var NATIVE_SAVE_DEDUPE_MS = 3e3;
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
  function textOf(element) {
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
        textOf(container?.querySelector('[data-test-id="pinTitle"]')),
        isPinPage ? textOf(document.querySelector('[data-test-id="pinTitle"]')) : void 0,
        pinLink?.getAttribute("aria-label"),
        pinLink?.getAttribute("title"),
        isPinPage ? textOf(document.querySelector("h1")) : void 0,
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
        if (prev && now - prev < NATIVE_SAVE_DEDUPE_MS) return;
        recentSaves.set(dedupeKey, now);
        if (recentSaves.size > 40) {
          for (const [key, ts] of recentSaves) {
            if (now - ts >= NATIVE_SAVE_DEDUPE_MS) recentSaves.delete(key);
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
    let title = String(raw).replace(/\s+/g, " ").trim();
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

  // src/plugins/x-video.js
  var MAX_FIBER_HOPS = 25;
  var MAX_WALK_DEPTH = 10;
  var MAX_VISITED_OBJECTS = 300;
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
  function selectBestMp4Urls(variants) {
    if (!Array.isArray(variants)) return [];
    const mp4s = variants.map((variant) => {
      try {
        if (!variant || typeof variant !== "object") return null;
        const mime = variant.content_type || variant.type || "";
        const url = variant.url || variant.src || "";
        if (mime !== "video/mp4" || !isTwimgVideoUrl(url)) return null;
        return { url, bitrate: Number(variant.bitrate) || 0 };
      } catch {
        return null;
      }
    }).filter(Boolean).sort((a, b) => b.bitrate - a.bitrate);
    const seen = /* @__PURE__ */ new Set();
    const urls = [];
    for (const variant of mp4s) {
      if (seen.has(variant.url)) continue;
      seen.add(variant.url);
      urls.push(variant.url);
    }
    return urls;
  }
  function isTwimgMp4Url(rawUrl) {
    if (!isTwimgVideoUrl(rawUrl)) return false;
    try {
      return new URL(rawUrl).pathname.toLowerCase().endsWith(".mp4");
    } catch {
      return false;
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
  function extractMp4UrlsFromObject(root) {
    if (!root || typeof root !== "object") return [];
    const visited = /* @__PURE__ */ new WeakSet();
    const foundVariants = [];
    const directUrls = [];
    let count = 0;
    function walk(node, depth) {
      if (!node || typeof node !== "object" || depth > MAX_WALK_DEPTH || count >= MAX_VISITED_OBJECTS) {
        return;
      }
      if (isDomOrWindowObject(node) || visited.has(node)) return;
      visited.add(node);
      count += 1;
      if (Array.isArray(node)) {
        const mp4s = selectBestMp4Urls(node);
        if (mp4s.length > 0) {
          foundVariants.push(...node);
          return;
        }
        for (const item of node) {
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
        if (key === "children" || key === "_owner" || key === "stateNode" || key === "return" || key === "alternate") {
          continue;
        }
        let value;
        try {
          value = node[key];
        } catch {
          continue;
        }
        if (typeof value === "string") {
          if (isTwimgMp4Url(value)) {
            directUrls.push(value);
          }
        } else if (value && typeof value === "object") {
          walk(value, depth + 1);
        }
      }
    }
    walk(root, 0);
    const ranked = selectBestMp4Urls(foundVariants);
    const seen = new Set(ranked);
    for (const url of directUrls) {
      if (!seen.has(url)) {
        seen.add(url);
        ranked.push(url);
      }
    }
    return ranked;
  }
  function extractVideosFromReactTree(element) {
    if (!element || typeof element !== "object") return [];
    let raw;
    try {
      raw = element.wrappedJSObject || element;
    } catch {
      return [];
    }
    let keys;
    try {
      keys = Object.keys(raw);
    } catch {
      return [];
    }
    const reactKey = keys.find(
      (key) => key.startsWith("__reactFiber$") || key.startsWith("__reactProps$")
    );
    if (!reactKey) return [];
    let cursor;
    try {
      cursor = raw[reactKey];
    } catch {
      return [];
    }
    if (reactKey.startsWith("__reactProps$")) {
      return extractMp4UrlsFromObject(cursor);
    }
    for (let hop = 0; hop < MAX_FIBER_HOPS && cursor; hop += 1) {
      let props;
      try {
        props = cursor.memoizedProps || cursor.pendingProps;
      } catch {
        break;
      }
      const urls = extractMp4UrlsFromObject(props);
      if (urls.length > 0) return urls;
      try {
        cursor = cursor.return;
      } catch {
        break;
      }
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
  function textOf2(element) {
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
        textOf2(ownText),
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
  function collectDirectVideoUrls(scope, article, ownStatus) {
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
  function deriveFallbackVideoId(article, videoNode, directUrls) {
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
  function buildArticleVideoItems(article, permalink) {
    const ownStatus = permalink?.statusId;
    const videoNodes = findOwnVideoNodes(article, ownStatus);
    if (videoNodes.length === 0) return [];
    const title = getArticleTitle(article, void 0, permalink);
    const sourceUrl = permalink?.canonicalUrl || (typeof location !== "undefined" ? location.href : "");
    const directUrls = collectDirectVideoUrls(article, article, ownStatus);
    const baseVideoId = ownStatus || deriveFallbackVideoId(article, videoNodes[0], directUrls);
    if (!baseVideoId) return [];
    if (directUrls.length > 0) {
      return directUrls.map((url, idx) => ({
        type: "video",
        key: idx === 0 ? `x:video/${baseVideoId}` : `x:video/${baseVideoId}_${idx}`,
        candidates: [url],
        title,
        sourceUrl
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
        const freshDirect = collectDirectVideoUrls(article, article, ownStatus);
        if (freshDirect[idx]) return [freshDirect[idx]];
        const fromNode = extractVideosFromReactTree(videoNode);
        if (fromNode.length > 0) return fromNode;
        if (idx === 0) {
          const fromArticle = extractVideosFromReactTree(article);
          if (fromArticle.length > 0) return fromArticle;
        }
        const extracted = await loadSyndication(fetchJson);
        return extracted[idx]?.urls || (idx === 0 ? extracted[0]?.urls || [] : []);
      },
      title,
      sourceUrl
    }));
  }
  function collectArticleMediaItems(article, { allowVideos = true } = {}) {
    const permalink = getTweetPermalink(article);
    const sourceUrl = permalink?.canonicalUrl || (typeof location !== "undefined" ? location.href : "");
    const items = [];
    for (const img of collectArticleImages(article)) {
      const src = img.currentSrc || img.src || "";
      items.push({
        type: "image",
        key: normalizeTwimgMediaUrl(src),
        candidates: twimgImageCandidates(src),
        title: getArticleTitle(article, img.alt, permalink),
        sourceUrl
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
        sourceUrl
      };
    });
  }
  function sampleActionIconColor(actionBar) {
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
            color: sampleActionIconColor(actionBar)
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
            color: sampleActionIconColor(actionBar)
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
        textOf2(ownText),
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
  var SITE_PLUGINS = [pinterest, x];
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
  var UNSAFE_SEGMENT_CHARS = /[<>:"|?*]|\p{Cc}/gu;
  function sanitizeFolderPath(raw) {
    if (typeof raw !== "string") return "";
    return raw.replace(/\\/g, "/").split("/").map(
      (segment) => segment.replace(UNSAFE_SEGMENT_CHARS, "").trim().replace(/^\.+|\.+$/g, "")
    ).filter(
      (segment) => segment.length > 0 && segment !== "." && segment !== ".."
    ).join("/");
  }
  function normalizeDestination(raw, pluginId) {
    const defaultFolder = sanitizeFolderPath(pluginId || "");
    if (!raw || typeof raw !== "object") {
      return { mode: "karakeep", folder: defaultFolder, syncNativeSave: true };
    }
    const mode = raw.mode === "local" ? "local" : "karakeep";
    const folder = typeof raw.folder === "string" ? sanitizeFolderPath(raw.folder) : defaultFolder;
    const syncNativeSave = raw.syncNativeSave !== false;
    return { mode, folder, syncNativeSave };
  }
  function loadAll() {
    const raw = readStorage(DESTINATIONS_KEY, {});
    return raw && typeof raw === "object" && !Array.isArray(raw) ? { ...raw } : {};
  }
  function getDestination(pluginId) {
    if (!pluginId) return { mode: "karakeep", folder: "", syncNativeSave: true };
    return normalizeDestination(loadAll()[pluginId], pluginId);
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
  function buildDownloadPath({ folder, title, url, mediaType }) {
    const ext = inferExtensionFromUrl(url, mediaType);
    const contentType = EXT_TO_CONTENT_TYPE[ext];
    const fileName = buildFileName(
      title,
      contentType,
      mediaType === "video" ? "video" : "image"
    );
    const safeFile = fileName.replace(/[\\/]/g, "_");
    const safeFolder = sanitizeFolderPath(folder);
    return safeFolder ? `${safeFolder}/${safeFile}` : safeFile;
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
      const path = buildDownloadPath({ folder, title, url, mediaType });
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
    async openMenu(x2, y) {
      if (this.settingsOpen) return;
      this.mount();
      this.menuOpen = true;
      const requestId = ++this.menuRequestId;
      this.handlers.onMenuOpen?.();
      const dest = getDestination(this.handlers.pluginId);
      if (dest.mode === "local") {
        this.renderLocalMenu(dest);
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
        this.renderMenuError(error);
        this.positionMenu(x2, y);
        return;
      }
      if (!this.menuOpen || requestId !== this.menuRequestId) return;
      this.renderMenuLists(lists);
      this.positionMenu(x2, y);
    }
    renderLocalMenu(dest) {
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
    renderMenuError(error) {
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
    }
    renderMenuLists(lists) {
      this.menu.textContent = "";
      const defaultList = getDefaultList(this.handlers.pluginId);
      const explicitInbox = isExplicitInbox(this.handlers.pluginId);
      const fallbackName = !defaultList && !explicitInbox && this.handlers.defaultListName ? this.handlers.defaultListName.trim().toLowerCase() : "";
      const inboxChecked = explicitInbox || !defaultList && !this.handlers.defaultListName;
      const header = document.createElement("div");
      header.className = "ks-menu-header";
      header.textContent = "Save to list";
      const body = document.createElement("div");
      body.append(this.menuItem("No list (inbox)", inboxChecked, null));
      for (const list of lists) {
        const label = list.icon ? `${list.icon} ${list.name}` : list.name;
        const checked = defaultList ? defaultList.id === list.id : Boolean(
          fallbackName && String(list.name || "").trim().toLowerCase() === fallbackName
        );
        body.append(this.menuItem(label, checked, list));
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
      const localSwitch = this.actionMenuItem("Save locally to folder\u2026", () => {
        this.openSettings(void 0, "local");
      });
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
        placeholder: "e.g. x or media/x",
        autocomplete: "off",
        spellcheck: "false"
      });
      const folderPreview = el("div", { className: "ks-preview" });
      const localSection = el(
        "div",
        { className: "ks-section ks-local-section hidden" },
        el(
          "label",
          { className: "ks-field" },
          el("span", null, "Subfolder (inside Downloads)"),
          folderInput
        ),
        folderPreview,
        el(
          "p",
          { className: "ks-hint" },
          "No Karakeep server needed. On Firefox + Tampermonkey, set ",
          el("code", null, "Settings \u2192 Downloads \u2192 Download Mode"),
          " to ",
          el("strong", null, "Browser API"),
          " so subfolders work."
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
          el("code", null, "users:read"),
          " optional)."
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
        el("div", { className: "ks-actions" }, submit),
        status
      );
      const syncFolderPreview = () => {
        const clean = sanitizeFolderPath(folderInput.value);
        folderPreview.textContent = clean ? `Downloads/${clean}/<file>` : "Downloads/<file>";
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
      modeSelect.addEventListener("change", syncModeView);
      folderInput.addEventListener("input", syncFolderPreview);
      serverInput.addEventListener("input", syncServerHints);
      closeBtn.addEventListener("click", () => this.closeSettings());
      submit.addEventListener("click", () => void this.submitSettings());
      for (const input of [folderInput, serverInput, keyInput]) {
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
          folder: folderInput.value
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
    host.style.cssText = "display:inline-flex;align-items:center;justify-content:center;flex:none;margin-left:4px;pointer-events:auto;";
    if (color) {
      host.style.setProperty("--ks-inline-color", color);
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
        return {
          bookmarkId: bookmark.id,
          listNotFound: error instanceof SaveError && error.status === 404,
          warning: describeListError(error)
        };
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
    async function fetchPluginMetadataJson(url) {
      if (!isHttpsUrl(url) || !plugin.isAllowedMetadataUrl?.(url)) {
        throw new SaveError("unsupported", "Blocked metadata URL");
      }
      return apiJson({ method: "GET", url });
    }
    const overlay = new Overlay({
      pluginId: plugin.id,
      pluginLabel: plugin.label,
      defaultListName: plugin.defaultListName,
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
    async function saveMediaItems(rawItems, { list, onProgress } = {}) {
      const dest = getDestination(plugin.id);
      const prepared = rawItems.filter((item) => item && item.key).map((item) => ({
        ...item,
        candidates: filterAllowedMediaUrls(item.candidates)
      })).filter(
        (item) => item.candidates.length > 0 || typeof item.resolveCandidates === "function"
      );
      const uniqueTitles = disambiguateTitles(
        prepared.map((item) => item.title || `${plugin.label} media`)
      );
      const unsaved = prepared.map((item, idx) => ({ ...item, title: uniqueTitles[idx] })).filter((item) => {
        const itemMode = dest.mode === "local" || item.type === "video" ? "local" : "karakeep";
        return !isSavedForMode(item.key, itemMode);
      });
      let savedCount = 0;
      let localCount = 0;
      let karakeepCount = 0;
      let warning;
      let lastFailure = null;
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
        const result = await enqueue(
          () => saveLocally ? performLocalSave({
            candidates,
            imageKey: item.key,
            title: item.title,
            folder: dest.folder,
            mediaType: item.type
          }) : performSave({
            candidates,
            imageKey: item.key,
            title: item.title,
            sourceUrl: item.sourceUrl,
            listId: list?.id
          })
        );
        if (result.ok) {
          savedCount += 1;
          if (saveLocally) localCount += 1;
          else karakeepCount += 1;
          if (result.bookmarkId) bookmarkIds.push(result.bookmarkId);
          if (result.listNotFound) {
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
    function getEntryMediaItems(entry) {
      if (typeof entry.target.getMediaItems === "function") {
        return entry.target.getMediaItems({ allowVideos: true });
      }
      return (entry.target.getImages?.() ?? []).map((img) => {
        const url = img.currentSrc || img.src || "";
        return {
          type: "image",
          key: url ? plugin.getImageKey(url) : "",
          candidates: buildImageCandidates(img, plugin),
          title: pickTitle(plugin.getTitleCandidates(img), plugin.label, plugin),
          sourceUrl: plugin.getSourcePageUrl(img)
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
    async function activateInline(entry) {
      if (entry.busy) return;
      const items = getEntryMediaItems(entry);
      if (items.length === 0) return;
      const dest = getDestination(plugin.id);
      const unsavedItems = items.filter((item) => {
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
        let label;
        if (summary.localCount > 0 && summary.karakeepCount === 0) {
          label = `${countText} to ${destText}`;
        } else if (summary.localCount > 0 && summary.karakeepCount > 0) {
          label = `Saved ${summary.karakeepCount} to Karakeep and ${summary.localCount} to ${destText}`;
        } else {
          label = summary.warning ?? (defaultList?.name ? `${countText} to ${defaultList.name}` : `${countText} to Karakeep`);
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
    async function selectInlineList(list) {
      const entry = activeInlineEntry;
      activeInlineEntry = null;
      if (!list) {
        setDefaultList(plugin.id, null);
        overlay.showNotice(`New saves from ${plugin.label} go to your inbox.`);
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
          const result = await performSave({
            candidates: item.candidates,
            imageKey: item.imageKey,
            title: item.title,
            sourceUrl: item.sourceUrl,
            listId: resolved.list.id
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
          void overlay.openMenu(x2, y);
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
