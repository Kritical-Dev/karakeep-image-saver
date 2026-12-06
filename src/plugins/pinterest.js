/**
 * Pinterest: pin titles, pin pages, and the size ladder used to fetch the
 * biggest available copy.
 */

import { isLargeEnough } from "../core/targeting.js";

const PIN_CONTAINER =
  '[data-test-id="pin"], [data-test-id="pinWrapper"], [data-grid-item]';
const PIN_LINK = 'a[href*="/pin/"]';
const PIN_ACTION_BAR =
  '[data-test-id="pin-action-bar"], [data-test-id="pinrep-action-bar"]';
const PIN_ACTION_BUTTON = [
  '[data-test-id="more-options-button"]',
  '[data-test-id="pinrep-share-button"]',
  '[data-test-id="visual-search-button"]',
  'button[aria-label="More options"]',
  'button[aria-label*="Share"]',
  '[data-test-id="PinBetterSaveButton"]',
  '[data-test-id="save-button"]',
].join(", ");
const CLOSEUP_CONTAINER =
  '[data-test-id="closeup-body"], [data-test-id="closeup-brick-grid"], [data-test-id="pin-closeup-card"]';
const CLOSEUP_ACTION_BAR = '[data-test-id="closeup-action-bar"]';
const NATIVE_SAVE_BUTTON = [
  '[data-test-id="PinBetterSaveButton"]',
  '[data-test-id="save-button"]',
  '[data-test-id="pin-save-button"]',
  '[data-test-id="closeup-save-button"]',
  '[data-test-id="board-dropdown-save-button"]',
].join(", ");
const BOARD_DROPDOWN_TRIGGER = [
  '[data-test-id="PinBetterSaveDropdown"]',
  '[data-test-id="board-dropdown-select-button"]',
  '[data-test-id="best-board-picker-button"]',
  '[data-test-id="board-picker-button"]',
  '[aria-label*="Select a board"]',
].join(", ");
const BOARD_NAME_SOURCE = [
  '[data-test-id="board-selection-item-selected"]',
  BOARD_DROPDOWN_TRIGGER,
  '[data-test-id="board-dropdown-save-button"]',
  '[aria-label^="Save to "]',
].join(", ");
const BOARD_ROW_SUBCONTROL =
  /^board-row-(?:save-button-container|save-button|save|title|subtitle|icon|image|thumbnail|lock|secret)$/i;
const BOARD_PICKER_LISTITEM = [
  '[data-test-id="board-picker-row"]',
  '[data-test-id="boardWithoutSection"]',
  '[data-test-id="boardWithSection"]',
  '[data-test-id="board-picker-flyout"] [role="listitem"]',
  '[data-test-id="board-picker"] [role="listitem"]',
  '[data-test-id="board-picker"] [role="option"]',
  '[data-test-id="board-dropdown-popover"] [role="listitem"]',
  '[data-test-id="board-dropdown-popover"] [role="option"]',
].join(", ");
const CREATE_BOARD_TRIGGER =
  '[data-test-id="create-board"], [data-test-id="create-board-button"]';
const CREATE_BOARD_SUBMIT =
  '[data-test-id="create-board-submit-button"], [data-test-id="board-form-submit-button"]';

const NON_BOARD_LABELS = new Set([
  "save",
  "saved",
  "saving",
  "saving...",
  "saving…",
  "save-button-container",
  "save button container",
  "create board",
  "quick save",
  "select a board",
  "choose a board",
  "search",
  "more options",
  "share",
]);

const PENDING_PICKER_TTL_MS = 120_000;
const NATIVE_SAVE_DEDUPE_MS = 3_000;
const TOAST_WAIT_MS = 1_500;
export const DEFAULT_PINTEREST_LIST_NAME = "Pinterest";

// Matches pinterest.<tld> / <sub.>.pinterest.<tld> without matching spoofed
// suffixes such as `pinterest.com.evil.com`.
const PINTEREST_HOST =
  /(^|\.)pinterest\.(?:com|co\.[a-z]{2}|com\.[a-z]{2}|[a-z]{2,3})$/i;

/**
 * Only allow HTTPS URLs on `pinimg.com` (and its subdomains) with no userinfo.
 * Prevents a hostile `src` or `srcset` from steering `GM_xmlhttpRequest` to
 * arbitrary or private hosts.
 */
export function isPinimgUrl(rawUrl) {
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

// Pinterest encodes the stored size in the first path segment.
const PINIMG_SIZE_SEGMENT = /^(?:\d+x\d*|originals)(?:_[A-Za-z0-9]+)?$/i;

// Buckets Pinterest serves, biggest first. Only ones larger than the displayed
// copy are worth trying.
const PINIMG_UPGRADE_SIZES = ["1200x", "736x", "474x"];

function textOf(element) {
  return element?.textContent?.trim() || undefined;
}

/** Strip Pinterest-specific UI prefixes/suffixes from alt text and page titles. */
export function cleanPinterestTitle(raw) {
  if (!raw) return "";
  return String(raw)
    .replace(/\s*\|\s*pinterest\s*$/i, "")
    .replace(/^this (?:pin )?(?:may )?contains?(?: an image of)?\s*:?\s*/i, "");
}

/**
 * Dedupe identity: drop the size segment so `236x`, `736x` and `originals` of
 * the same image share one key.
 */
export function normalizePinimgUrl(imageUrl) {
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

/** Swap the size segment of a pinimg URL (`736x` → `originals`). */
export function pinimgUrlWithSize(imageUrl, size) {
  try {
    const url = new URL(imageUrl);
    const segments = url.pathname.split("/").filter(Boolean);
    if (segments.length < 2) return undefined;
    if (!PINIMG_SIZE_SEGMENT.test(segments[0])) return undefined;

    segments[0] = size;
    const resized = new URL(url.toString());
    resized.pathname = `/${segments.join("/")}`;
    return resized.toString();
  } catch {
    return undefined;
  }
}

export function originalPinimgUrl(imageUrl) {
  return pinimgUrlWithSize(imageUrl, "originals");
}

/**
 * The size Pinterest encodes in the URL's first path segment: `236x`, `474x`,
 * `736x`, `1200x`, `75x75_RS`, or `originals` (unbounded).
 */
export function pinimgSizeRank(imageUrl) {
  try {
    const url = new URL(imageUrl);
    const segments = url.pathname.split("/").filter(Boolean);
    if (segments.length < 2) return undefined;
    if (/^originals$/i.test(segments[0])) {
      return Number.POSITIVE_INFINITY;
    }

    const match = /^(\d+)x(\d*)(?:_[A-Za-z0-9]+)?$/i.exec(segments[0]);
    if (!match) return undefined;
    return Math.max(Number(match[1]), Number(match[2] || 0));
  } catch {
    return undefined;
  }
}

/** Parse a `srcset` attribute into its candidate URLs and descriptors. */
export function parseSrcset(srcset) {
  if (!srcset) return [];

  return String(srcset)
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const [url, descriptor] = part.split(/\s+/);
      const width = descriptor ? /^([\d.]+)w$/i.exec(descriptor) : null;
      const density = descriptor ? /^([\d.]+)x$/i.exec(descriptor) : null;
      return {
        url,
        width: width ? Number(width[1]) : undefined,
        density: density ? Number(density[1]) : undefined,
      };
    })
    .filter((entry) => Boolean(entry.url));
}

/**
 * Copies to try for one image, biggest first: the original, then the larger
 * standard buckets, then any `srcset` URLs, then the displayed copy (which is
 * guaranteed to exist).
 */
export function pinimgImageCandidates(imageUrl, srcset) {
  if (!isPinimgUrl(imageUrl)) return [];

  const currentRank = pinimgSizeRank(imageUrl) ?? 0;
  const entries = [];
  const seen = new Set();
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
  // Walk up from an inner button/wrapper to the flex row holding the action
  // buttons (e.g. Share + More options, or Save).
  const parent = btn.parentElement;
  if (parent && parent.parentElement && parent.children?.length === 1) {
    return parent.parentElement;
  }
  return parent || null;
}

/**
 * Normalize a Pinterest board name extracted from a dropdown button, picker
 * row, or "Saved to <Board>" toast. Returns `""` for generic button labels.
 */
export function cleanBoardName(raw) {
  if (typeof raw !== "string") return "";
  const cleaned = raw
    .replace(/\s+/g, " ")
    .trim()
    .replace(
      /^(?:saved to|save to|select a board(?: (?:you want )?to save to)?\s*:?|board\s*:)\s*/i,
      "",
    )
    .replace(/\s+(?:saved?|saving\.{0,3}|saving…)$/i, "")
    .trim();
  if (!cleaned) return "";
  if (NON_BOARD_LABELS.has(cleaned.toLowerCase())) return "";
  return cleaned;
}

/**
 * Map a Pinterest board name to its Karakeep list name. Pinterest's generic
 * default `"Profile"` maps to `"Pinterest"`.
 */
export function mapBoardToListName(raw) {
  const boardName = cleanBoardName(raw);
  if (!boardName) return "";
  if (boardName.toLowerCase() === "profile") {
    return DEFAULT_PINTEREST_LIST_NAME;
  }
  return boardName;
}

export function extractSavedToastBoardName(text) {
  if (typeof text !== "string" || !text) return "";
  const match = /\bsaved to\s+([^\n·•|]+)/i.exec(text);
  if (!match) return "";
  return cleanBoardName(match[1]);
}

function isRealBoardRowTestId(testId) {
  return (
    typeof testId === "string" &&
    /^board-row-.+$/i.test(testId) &&
    !BOARD_ROW_SUBCONTROL.test(testId)
  );
}

export function findBoardPickerRow(target) {
  if (!target || typeof target !== "object") return null;

  // Walk up first looking for a real `data-test-id="board-row-<BoardName>"`
  // container while skipping inner sub-controls like
  // `board-row-save-button-container`.
  for (let node = target; node; node = node.parentElement) {
    const testId = node.getAttribute?.("data-test-id") || "";
    if (isRealBoardRowTestId(testId)) {
      return node;
    }
  }

  return typeof target.closest === "function"
    ? target.closest(BOARD_PICKER_LISTITEM)
    : null;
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

export function findBoardNameInScope(scope) {
  if (!scope || typeof scope.querySelectorAll !== "function") return "";

  for (const el of scope.querySelectorAll(BOARD_NAME_SOURCE)) {
    const fromText = cleanBoardName(el.textContent || "");
    if (fromText) return fromText;
    const fromAria = cleanBoardName(el.getAttribute?.("aria-label") || "");
    if (fromAria) return fromAria;
    const fromTitle = cleanBoardName(el.getAttribute?.("title") || "");
    if (fromTitle) return fromTitle;
  }

  return "";
}

export function extractBoardNameFromRow(row) {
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
        innerTestId.slice("board-row-".length),
      );
      if (fromInnerTestId) return fromInnerTestId;
    }

    const titleEl = row.querySelector(
      '[data-test-id="board-row-title"], [data-test-id="board-title"], [title]',
    );
    if (titleEl) {
      const fromTitleAttr = cleanBoardName(
        titleEl.getAttribute?.("title") || "",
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
    const rect =
      typeof img.getBoundingClientRect === "function"
        ? img.getBoundingClientRect()
        : { width: 236, height: 236 };
    if (!isLargeEnough(img, rect)) continue;

    const area =
      Math.max(rect.width, img.naturalWidth || 0) *
      Math.max(rect.height, img.naturalHeight || 0);
    if (area > bestArea) {
      bestArea = area;
      best = img;
    }
  }

  return best;
}

export const pinterest = {
  id: "pinterest",
  label: "Pinterest",
  description:
    "Inject a save button beside Pinterest's pin action buttons on hover and closeup views.",
  defaultListName: DEFAULT_PINTEREST_LIST_NAME,
  defaultListIcon: "📌",
  nativeSaveSyncLabel:
    "Also save to a matching Karakeep list when clicking Pinterest's Save button",

  pageMatches: [
    "https://*.pinterest.com/*",
    "https://*.pinterest.co.uk/*",
    "https://*.pinterest.de/*",
    "https://*.pinterest.fr/*",
    "https://*.pinterest.ca/*",
    "https://*.pinterest.com.au/*",
  ],
  // Covers the remaining country domains without enumerating every TLD.
  pageIncludePatterns: [
    /^https:\/\/(www\.)?pinterest\.[a-z]{2,3}(\.[a-z]{2})?\//,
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
    const seenContainers = new Set();

    // 1. Pin closeup detail page action bar (`/pin/...`).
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
          variant: "pill",
        });
      } catch (error) {
        console.warn("[karakeep] skipped Pinterest closeup bar", error);
      }
    }

    // 2. Pin cards in feeds/boards (action bar mounts when hovered).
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
          variant: "pill",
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
      isPinPage
        ? textOf(document.querySelector('[data-test-id="pinTitle"]'))
        : undefined,
      pinLink?.getAttribute("aria-label"),
      pinLink?.getAttribute("title"),
      isPinPage ? textOf(document.querySelector("h1")) : undefined,
      document.title,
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
      img.getAttribute("srcset"),
    );
  },

  getImageKey(imageUrl) {
    return normalizePinimgUrl(imageUrl);
  },

  getItemMeta(img) {
    const scope =
      img?.closest?.(PIN_CONTAINER) ||
      img?.closest?.(CLOSEUP_CONTAINER) ||
      null;
    const board = mapBoardToListName(
      findBoardNameInScope(scope) ||
        (typeof location !== "undefined" &&
        location.pathname.startsWith("/pin/") &&
        typeof document !== "undefined"
          ? findBoardNameInScope(document)
          : ""),
    );
    const pinHref =
      img?.closest?.(PIN_LINK)?.getAttribute?.("href") ||
      scope?.querySelector?.(PIN_LINK)?.getAttribute?.("href") ||
      (typeof location !== "undefined" ? location.pathname : "");
    const pinMatch = /\/pin\/(\d+)/.exec(pinHref || "");
    return {
      site: "pinterest",
      collection:
        board && board !== DEFAULT_PINTEREST_LIST_NAME ? board : undefined,
      id: pinMatch ? pinMatch[1] : undefined,
    };
  },

  noiseTitles: ["pin", "pinterest"],

  cleanTitle(raw) {
    return cleanPinterestTitle(raw);
  },

  observeNativeSave(onNativeSave) {
    let pendingPicker = null;
    const recentSaves = new Map();
    const activeObservers = new Set();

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
      if (
        pendingPicker &&
        Date.now() - pendingPicker.at < PENDING_PICKER_TTL_MS &&
        isPinimgUrl(
          pendingPicker.img?.currentSrc || pendingPicker.img?.src || "",
        )
      ) {
        return pendingPicker.img;
      }
      const closeup =
        document.querySelector(CLOSEUP_CONTAINER) ||
        (location.pathname.startsWith("/pin/") ? document : null);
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

      // Ignore any stale toast still visible from a previous save.
      const existingToasts = new Set(
        Array.from(
          document.querySelectorAll(
            '[role="alert"], [role="status"], [data-test-id*="toast"]',
          ),
        ).map((node) => (node.textContent || "").trim()),
      );

      const checkText = () => {
        const scopeBoard = extractSavedToastBoardName(scope?.textContent || "");
        if (scopeBoard) {
          cleanup();
          emitSave(img, scopeBoard);
          return;
        }
        for (const node of document.querySelectorAll(
          '[role="alert"], [role="status"], [data-test-id*="toast"]',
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
        characterData: true,
      });
      const timer = window.setTimeout(() => {
        cleanup();
        emitSave(img, DEFAULT_PINTEREST_LIST_NAME);
      }, TOAST_WAIT_MS);
      activeObservers.add(cleanup);
    };

    const onClick = (event) => {
      if (
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      const target = event.target;
      if (!target || target.nodeType !== 1) return;
      if (target.closest?.("[data-karakeep-inline]")) return;

      // 1. Clicking a board dropdown button remembers which pin is open in
      //    Pinterest's portal popover.
      const dropdownBtn = target.closest?.(BOARD_DROPDOWN_TRIGGER);
      if (dropdownBtn) {
        const scope =
          dropdownBtn.closest(PIN_CONTAINER) ||
          dropdownBtn.closest(CLOSEUP_CONTAINER) ||
          (location.pathname.startsWith("/pin/") ? document : null);
        const img = scope ? findPrimaryPinImage(scope) : null;
        if (img) {
          pendingPicker = { img, at: Date.now() };
        }
        if (!findNativeSaveButton(target)) return;
      }

      // 2. Clicking a board row (or its inner Save button) inside Pinterest's
      //    board picker immediately saves the pin to that board.
      const boardRow = findBoardPickerRow(target);
      if (boardRow && !target.closest?.(CREATE_BOARD_TRIGGER)) {
        const boardName = extractBoardNameFromRow(boardRow);
        const img = resolvePendingImage(boardRow.closest?.(PIN_CONTAINER));
        if (img && boardName) {
          pendingPicker = null;
          emitSave(img, boardName);
          return;
        }
      }

      // 3. Submitting Pinterest's "Create board" dialog saves the pin to the
      //    newly created board.
      const createSubmit = target.closest?.(CREATE_BOARD_SUBMIT);
      if (createSubmit) {
        const dialog = createSubmit.closest('[role="dialog"], form');
        const input = dialog?.querySelector(
          'input[name="boardName"], input#boardEditName, input[type="text"], input:not([type])',
        );
        const boardName = cleanBoardName(input?.value || "");
        const img = resolvePendingImage(null);
        if (img && boardName) {
          pendingPicker = null;
          emitSave(img, boardName);
          return;
        }
      }

      // 4. Clicking Pinterest's direct Save button on a pin card or closeup.
      const saveBtn = findNativeSaveButton(target);
      if (!saveBtn || isAlreadySavedButton(saveBtn)) return;

      const scope =
        saveBtn.closest(PIN_CONTAINER) ||
        saveBtn.closest(CLOSEUP_CONTAINER) ||
        (location.pathname.startsWith("/pin/") ? document : null);
      const img = scope ? findPrimaryPinImage(scope) : null;
      if (!img) return;

      const boardName =
        findBoardNameInScope(scope) ||
        (scope !== document && location.pathname.startsWith("/pin/")
          ? findBoardNameInScope(document)
          : "");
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
  },
};
