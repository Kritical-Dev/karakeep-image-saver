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

  noiseTitles: ["pin", "pinterest"],

  cleanTitle(raw) {
    return cleanPinterestTitle(raw);
  },
};
