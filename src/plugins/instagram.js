/**
 * Instagram: injects a Karakeep/local Save button into Instagram posts,
 * modals, reels, and stories (photos to Karakeep list "Instagram" or local
 * folder; videos/reels always download locally as MP4).
 *
 * Extraction is strictly read-only and zero-monkey-patch (no fetch/XHR
 * prototype overrides, no innerHTML, and no DOM style mutations on Instagram's
 * own elements).
 */

import { pickTitle } from "../core/naming.js";
import {
  extractInstagramMediaFromReactTree,
  extractInstagramMediaFromScripts,
  fetchInstagramMediaInfo,
  instagramImageCandidates,
  isAllowedInstagramMetadataUrl,
  isInstagramHost,
  isInstagramMediaUrl,
  normalizeInstagramMediaUrl,
  parseInstagramPostUrl,
} from "./instagram-media.js";

export const DEFAULT_INSTAGRAM_LIST_NAME = "Instagram";
const DEFAULT_INSTAGRAM_LIST_ICON = "📷";
const NATIVE_SAVE_DEDUPE_MS = 3_000;
const MIN_MEDIA_DIMENSION = 150;

// Locale-independent SVG path fingerprints (complementing aria-label matches
// so non-English Instagram locales still locate the action bar and Save icon).
const LIKE_PATH_SELECTOR = 'path[d^="M16.792 3.904"]';
const COMMENT_PATH_SELECTOR =
  'path[d="M20.656 17.008a9.993 9.993 0 1 0-3.59 3.615L22 22Z"]';
const SAVE_OUTLINE_POLYGON =
  'polygon[points="20 21 12 13.44 4 21 4 3 20 3 20 21"]';

const ACTION_ICON_SELECTOR = [
  'svg[aria-label="Like"]',
  'svg[aria-label="Unlike"]',
  'svg[aria-label="Comment"]',
  'svg[aria-label="Share"]',
  'svg[aria-label="Share Post"]',
  'svg[aria-label="Save"]',
  'svg[aria-label="Remove"]',
  LIKE_PATH_SELECTOR,
  COMMENT_PATH_SELECTOR,
  SAVE_OUTLINE_POLYGON,
].join(", ");

const STORY_CONTROL_SELECTOR = [
  'svg[aria-label="Menu"]',
  'svg[aria-label="More options"]',
  'svg[aria-label="Pause"]',
  'svg[aria-label="Play"]',
  'svg[aria-label="Audio is muted"]',
  'svg[aria-label="Toggle audio"]',
  "svg circle",
].join(", ");

const POST_LINK_SELECTOR =
  'a[href*="/p/"], a[href*="/reel/"], a[href*="/reels/"], a[href*="/tv/"]';

const AVATAR_ALT_PATTERN = /\b(?:profile picture|avatar)\s*$/i;
const SAVE_LABEL_PATTERN = /^save(?:\s+post)?$/i;
const REMOVE_SAVE_LABEL_PATTERN = /^(?:remove|unsave)\b/i;

function textOf(element) {
  return element?.textContent?.trim() || undefined;
}

/** Strip Instagram-specific boilerplate from page titles and captions. */
export function cleanInstagramTitle(raw) {
  if (!raw) return "";
  return String(raw)
    .replace(/\s*[•|·-]\s*Instagram\s*$/i, "")
    .replace(/^.+?\s+on\s+Instagram\s*:\s*/i, "")
    .replace(/^[""](.+)[""]$/, "$1")
    .trim();
}

export function isEligibleInstagramImage(img) {
  if (!img || typeof img !== "object") return false;
  const src = img.currentSrc || img.src || "";
  if (!isInstagramMediaUrl(src)) return false;

  if (img.closest?.("header") || img.closest?.("nav")) return false;
  const alt = (img.alt || img.getAttribute?.("alt") || "").trim();
  if (alt && AVATAR_ALT_PATTERN.test(alt)) return false;

  const rect =
    typeof img.getBoundingClientRect === "function"
      ? img.getBoundingClientRect()
      : null;
  const width = Math.max(rect?.width || 0, img.naturalWidth || 0);
  const height = Math.max(rect?.height || 0, img.naturalHeight || 0);
  if (
    (width > 0 || height > 0) &&
    width < MIN_MEDIA_DIMENSION &&
    height < MIN_MEDIA_DIMENSION
  ) {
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
    if (
      typeof getComputedStyle === "function" &&
      getComputedStyle(section).display === "grid"
    ) {
      for (const child of section.children || []) {
        if (child.contains?.(icon) && getButtonCount(child) >= 2) {
          return child;
        }
      }
    }
  } catch {
    // Fall back to the section itself.
  }
  return section;
}

function findCompactActionContainer(icon, scope, maxSteps = 8) {
  if (!icon) return null;

  const section = icon.closest?.("section");
  if (
    section &&
    section !== scope &&
    scope.contains?.(section) &&
    !section.querySelector?.("video") &&
    getButtonCount(section) >= 2
  ) {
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
    const ref =
      actionBar.querySelector("svg") || actionBar.querySelector("button");
    if (ref && typeof getComputedStyle === "function") {
      return getComputedStyle(ref).color || undefined;
    }
  } catch {
    // Ignore computed-style errors in non-browser environments.
  }
  return undefined;
}

function findScopePermalink(scope, { allowLocationFallback = false } = {}) {
  if (scope && typeof scope.querySelectorAll === "function") {
    for (const time of scope.querySelectorAll("time")) {
      const link = time.closest?.("a[href]");
      if (!link) continue;
      const parsed = parseInstagramPostUrl(
        link.getAttribute?.("href") || link.href,
      );
      if (parsed) return parsed;
    }
    for (const link of scope.querySelectorAll(POST_LINK_SELECTOR)) {
      const parsed = parseInstagramPostUrl(
        link.getAttribute?.("href") || link.href,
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
  if (!scope || typeof scope.querySelectorAll !== "function") return undefined;

  const header = scope.querySelector?.("header");
  const links = header?.querySelectorAll?.("a[href]") || [];
  for (const link of links) {
    const href = (link.getAttribute?.("href") || "").trim();
    const match = /^\/([A-Za-z0-9._]+)\/?$/.exec(href);
    if (!match) continue;
    const candidate = match[1].toLowerCase();
    if (
      candidate === "explore" ||
      candidate === "reels" ||
      candidate === "stories" ||
      candidate === "direct"
    ) {
      continue;
    }
    return match[1];
  }
  return undefined;
}

function getScopeTitle(scope, imgAlt, permalink) {
  const handle = findScopeHandle(scope, permalink);
  const idPart = permalink?.shortcode || permalink?.mediaId || "";
  const fallbackHandleTitle =
    handle && idPart ? `@${handle} ${idPart}` : handle ? `@${handle}` : idPart;
  const pageTitle = typeof document !== "undefined" ? document.title : "";

  return pickTitle(
    [
      imgAlt,
      textOf(scope?.querySelector?.("h1")),
      fallbackHandleTitle || undefined,
      pageTitle,
    ],
    "Instagram",
    { cleanTitle: cleanInstagramTitle, noiseTitles: instagram.noiseTitles },
  );
}

/**
 * Determine active slide index from Instagram's carousel pagination dots
 * (`aria-current="step"` or the single dot carrying an extra active class).
 */
export function getActiveDotIndex(dots) {
  const nodes = Array.from(dots || []);
  if (nodes.length < 2) return -1;

  for (let i = 0; i < nodes.length; i += 1) {
    const ariaCurrent =
      nodes[i]?.getAttribute?.("aria-current") || nodes[i]?.ariaCurrent || "";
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
      isEligibleInstagramImage,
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

  const scopeRect =
    typeof scope?.getBoundingClientRect === "function"
      ? scope.getBoundingClientRect()
      : null;
  if (!scopeRect || scopeRect.width <= 0) {
    return { node: slides[0], visibleIndex: 0, hasLayout: false };
  }

  let bestSlide = slides[0];
  let bestIndex = 0;
  let bestOverlap = -1;
  let hasLayout = false;
  for (let i = 0; i < slides.length; i += 1) {
    const rect =
      typeof slides[i].getBoundingClientRect === "function"
        ? slides[i].getBoundingClientRect()
        : null;
    if (!rect || rect.width <= 0 || rect.height <= 0) continue;
    hasLayout = true;
    const overlap =
      Math.min(rect.right, scopeRect.right) -
      Math.max(rect.left, scopeRect.left);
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
      '[aria-current="step"], [aria-current="true"]',
    );
    if (currentDot?.parentElement?.children) {
      mediaIndex = getActiveDotIndex(currentDot.parentElement.children);
    }
  }

  const visible = pickVisibleSlide(slides, scope);
  if (mediaIndex < 0) {
    mediaIndex = visible?.visibleIndex ?? 0;
  }

  const slideNode = visible?.hasLayout
    ? visible.node
    : slides[mediaIndex] || slides[0];

  return {
    slideNode,
    mediaIndex,
    isCarousel: slides.length > 1 || mediaIndex > 0,
  };
}

function findPrimaryImage(scope) {
  if (!scope || typeof scope.querySelectorAll !== "function") return null;
  let best = null;
  let bestArea = -1;

  for (const img of scope.querySelectorAll("img")) {
    if (!isEligibleInstagramImage(img)) continue;
    const rect =
      typeof img.getBoundingClientRect === "function"
        ? img.getBoundingClientRect()
        : null;
    const area =
      Math.max(rect?.width || 0, img.naturalWidth || 0) *
      Math.max(rect?.height || 0, img.naturalHeight || 0);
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
  const seen = new Set();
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
    video?.poster,
  ];
  for (const raw of candidates) {
    if (typeof raw !== "string" || !raw) continue;
    try {
      const segments = new URL(raw).pathname.split("/").filter(Boolean);
      const last = segments.at(-1);
      if (last) return `url:${last}`;
    } catch {
      // Ignore invalid URL.
    }
  }
  return null;
}

function extractIsoDateFromScope(scope) {
  const raw =
    scope?.querySelector?.("time[datetime]")?.getAttribute?.("datetime") || "";
  return /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10) : undefined;
}

function buildSlideMediaItem(
  scope,
  slideNode,
  mediaIndex,
  { isCarousel, permalink, sourceUrl, allowVideos, meta },
) {
  const video = slideNode.querySelector?.("video");
  if (video && allowVideos) {
    const directUrls = collectDirectVideoUrls(slideNode);
    const baseId =
      permalink?.shortcode ||
      permalink?.mediaId ||
      deriveFallbackVideoId(video, directUrls) ||
      (permalink?.kind === "story" && permalink.handle
        ? `story:${permalink.handle}`
        : null);
    if (!baseId) return null;

    const key =
      isCarousel || mediaIndex > 0
        ? `ig:video/${baseId}_${mediaIndex}`
        : `ig:video/${baseId}`;
    const title = getScopeTitle(scope, undefined, permalink);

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
          handle: permalink?.kind === "story" ? permalink.handle : undefined,
          mediaIndex,
          preferType: "video",
        };

        for (const node of [video, slideNode, scope]) {
          if (!node) continue;
          const fromReact = extractInstagramMediaFromReactTree(node, lookup);
          if (fromReact.length > 0) return fromReact;
        }

        if (typeof document !== "undefined" && document.scripts) {
          const fromScripts = extractInstagramMediaFromScripts(
            document.scripts,
            lookup,
          );
          if (fromScripts.length > 0) return fromScripts;
        }

        if (permalink?.mediaId) {
          const fromApi = await fetchInstagramMediaInfo(permalink.mediaId, {
            mediaIndex,
            preferType: "video",
          });
          if (fromApi.length > 0) return fromApi;
        }

        return [];
      },
      title,
      sourceUrl,
      meta,
    };
  }

  const img = findPrimaryImage(slideNode);
  if (!img) return null;
  const src = img.currentSrc || img.src || "";
  const candidates = instagramImageCandidates(
    src,
    img.getAttribute?.("srcset") || img.srcset,
  );
  if (candidates.length === 0) return null;

  return {
    type: "image",
    key: normalizeInstagramMediaUrl(src),
    candidates,
    title: getScopeTitle(scope, img.alt, permalink),
    sourceUrl,
    meta,
  };
}

function collectScopeMediaItems(
  scope,
  { allowVideos = true, allowLocationFallback = false, allSlides = false } = {},
) {
  const permalink = findScopePermalink(scope, { allowLocationFallback });
  const sourceUrl =
    permalink?.canonicalUrl ||
    (typeof location !== "undefined" ? location.href : "");
  const handle = findScopeHandle(scope, permalink);
  const meta = {
    site: "instagram",
    collection: handle,
    author: handle,
    id: permalink?.shortcode || permalink?.mediaId,
    date: extractIsoDateFromScope(scope),
  };

  if (allSlides) {
    const slides = findMediaSlides(scope);
    if (slides.length > 1) {
      const seen = new Set();
      const items = [];
      for (let i = 0; i < slides.length; i += 1) {
        const item = buildSlideMediaItem(scope, slides[i], i, {
          isCarousel: true,
          permalink,
          sourceUrl,
          allowVideos,
          meta,
        });
        if (!item || seen.has(item.key)) continue;
        seen.add(item.key);
        items.push(item);
      }
      if (items.length > 0) return items;
    }
  }

  const { slideNode, mediaIndex, isCarousel } = detectActiveSlide(scope, {
    useUrlIndex: allowLocationFallback,
  });
  const single = buildSlideMediaItem(scope, slideNode, mediaIndex, {
    isCarousel,
    permalink,
    sourceUrl,
    allowVideos,
    meta,
  });
  return single ? [single] : [];
}

function collectScopeImages(scope, { allowLocationFallback = false } = {}) {
  const { slideNode } = detectActiveSlide(scope, {
    useUrlIndex: allowLocationFallback,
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

  // Instagram's post Save control is always an icon button containing an <svg>;
  // requiring an <svg> avoids false triggers on form/settings "Save" buttons.
  const svg = button.querySelector?.("svg");
  if (!svg) return null;

  const aria = (button.getAttribute?.("aria-label") || "").trim();
  if (REMOVE_SAVE_LABEL_PATTERN.test(aria)) return null;
  if (SAVE_LABEL_PATTERN.test(aria)) return button;

  const svgAria = (svg.getAttribute?.("aria-label") || "").trim();
  if (REMOVE_SAVE_LABEL_PATTERN.test(svgAria)) return null;
  if (SAVE_LABEL_PATTERN.test(svgAria)) return button;

  // Locale-independent fallback: Instagram's unsaved bookmark icon uses an
  // outlined polygon (`fill="none"`), whereas the saved icon uses a filled path.
  const polygon = svg.querySelector?.(SAVE_OUTLINE_POLYGON);
  if (polygon) {
    const fill = (polygon.getAttribute?.("fill") || "").toLowerCase();
    if (!fill || fill === "none") return button;
  }

  return null;
}

export const instagram = {
  id: "instagram",
  label: "Instagram",
  description:
    "Add a save button to Instagram posts, reels, and stories (photos to Karakeep or local folder; videos/reels always save locally).",
  defaultListName: DEFAULT_INSTAGRAM_LIST_NAME,
  defaultListIcon: DEFAULT_INSTAGRAM_LIST_ICON,
  nativeSaveSyncLabel:
    'Also save post photos to Karakeep list "Instagram" when clicking Instagram\'s Save button',

  pageMatches: [
    "https://www.instagram.com/*",
    "https://instagram.com/*",
    "https://m.instagram.com/*",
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
    const seenContainers = new Set();
    const pathname =
      typeof location !== "undefined" ? location.pathname || "" : "";

    const addTarget = (
      scope,
      actionBar,
      { allowLocationFallback = false, colorOverride, variant = "ghost" } = {},
    ) => {
      if (!actionBar || seenContainers.has(actionBar)) return;
      const items = collectScopeMediaItems(scope, {
        ...options,
        allowLocationFallback,
      });
      if (items.length === 0) return;

      seenContainers.add(actionBar);
      targets.push({
        container: actionBar,
        getImages: () => collectScopeImages(scope, { allowLocationFallback }),
        getMediaItems: (opts) =>
          collectScopeMediaItems(scope, {
            ...(opts ?? options),
            allowLocationFallback,
          }),
        color: colorOverride || sampleActionIconColor(actionBar),
        variant,
      });
    };

    // 1. Stories & Highlights (`/stories/...`).
    if (pathname.startsWith("/stories/")) {
      for (const section of root.querySelectorAll("section")) {
        try {
          if (!section.querySelector?.("video, img")) continue;
          const actionBar = findStoryActionBar(section);
          addTarget(section, actionBar, {
            allowLocationFallback: true,
            colorOverride: "#ffffff",
          });
        } catch (error) {
          console.warn("[karakeep] skipped Instagram story during scan", error);
        }
      }
    }

    // 2. Post & reel lightbox modals (`div[role="dialog"]`).
    for (const dialog of root.querySelectorAll('div[role="dialog"]')) {
      try {
        const scope = dialog.querySelector("article") || dialog;
        const actionBar = findPostActionBar(scope);
        addTarget(scope, actionBar, { allowLocationFallback: true });
      } catch (error) {
        console.warn("[karakeep] skipped Instagram dialog during scan", error);
      }
    }

    // 3. Feed posts and post detail `<article>` containers.
    for (const article of root.querySelectorAll("article")) {
      try {
        const actionBar = findPostActionBar(article);
        const allowLocationFallback = Boolean(
          parseInstagramPostUrl(
            typeof location !== "undefined" ? location.href : "",
          ),
        );
        addTarget(article, actionBar, { allowLocationFallback });
      } catch (error) {
        console.warn("[karakeep] skipped Instagram article during scan", error);
      }
    }

    // 4. Reels feed (`/reels/...`) with multiple stacked video cards in `<main>`.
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
              error,
            );
          }
        }
      }
    }

    // 5. Standalone post/reel detail (`main` without `<article>`).
    if (
      /^\/(?:[^/]+\/)?(?:p|reel|tv)\//.test(pathname) &&
      targets.length === 0
    ) {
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
    const scope =
      img.closest?.("article") ||
      img.closest?.('div[role="dialog"]') ||
      img.closest?.('main[role="main"]');
    const permalink = findScopePermalink(scope, {
      allowLocationFallback: true,
    });
    const handle = findScopeHandle(scope, permalink);
    const idPart = permalink?.shortcode || permalink?.mediaId || "";
    const fallbackHandleTitle =
      handle && idPart
        ? `@${handle} ${idPart}`
        : handle
          ? `@${handle}`
          : idPart;

    return [
      img.alt,
      textOf(scope?.querySelector?.("h1")),
      fallbackHandleTitle || undefined,
      typeof document !== "undefined" ? document.title : undefined,
    ];
  },

  getSourcePageUrl(img) {
    const scope =
      img.closest?.("article") ||
      img.closest?.('div[role="dialog"]') ||
      img.closest?.('main[role="main"]');
    const permalink = findScopePermalink(scope, {
      allowLocationFallback: true,
    });
    if (permalink?.canonicalUrl) return permalink.canonicalUrl;
    return typeof location !== "undefined" ? location.href : "";
  },

  getImageCandidates(img) {
    return instagramImageCandidates(
      img.currentSrc || img.src || "",
      img.getAttribute?.("srcset") || img.srcset,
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
    "post",
  ],

  cleanTitle(raw) {
    return cleanInstagramTitle(raw);
  },

  observeNativeSave(onNativeSave) {
    const recentSaves = new Map();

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

      const saveBtn = isNativeSaveClick(target);
      if (!saveBtn) return;

      const scope =
        saveBtn.closest("article") ||
        saveBtn.closest('div[role="dialog"]') ||
        saveBtn.closest('main[role="main"]');
      if (!scope) return;

      const allowLocationFallback = Boolean(
        parseInstagramPostUrl(
          typeof location !== "undefined" ? location.href : "",
        ),
      );
      const images = collectScopeImages(scope, { allowLocationFallback });
      if (images.length === 0) return;

      const dedupeKey = images
        .map((img) =>
          normalizeInstagramMediaUrl(img.currentSrc || img.src || ""),
        )
        .filter(Boolean)
        .sort()
        .join("|");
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
        icon: DEFAULT_INSTAGRAM_LIST_ICON,
      });
    };

    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
    };
  },
};
