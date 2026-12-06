/**
 * X (formerly Twitter): injects a Karakeep/local Save button into each media
 * tweet's native action bar (and the photo lightbox modal), matching
 * TwitterMediaHarvest placement.
 *
 * - Photos follow the site's destination (Karakeep or Local folder), upgrading
 *   `pbs.twimg.com/media` URLs to `name=orig`.
 * - Videos & animated GIFs are always enabled and download locally as
 *   highest-bitrate `video.twimg.com` `.mp4` files via read-only React fiber
 *   inspection with a syndication API fallback (zero fetch/XHR patching).
 */

import { pickTitle } from "../core/naming.js";
import {
  buildSyndicationUrl,
  extractVideosFromReactTree,
  extractVideosFromSyndicationPayload,
  isTwimgVideoUrl,
} from "./x-video.js";

const X_HOST = /(^|\.)(?:x|twitter)\.com$/i;
export const DEFAULT_X_LIST_NAME = "X";
const DEFAULT_X_LIST_ICON = "𝕏";
const NATIVE_BOOKMARK_DEDUPE_MS = 3_000;
const STATUS_PATH = /\/([A-Za-z0-9_]+)\/status\/(\d+)/;
const PHOTO_PATH = /\/status\/(\d+)\/photo\/(\d+)/;

const SUPPORTED_FORMATS = new Set(["jpg", "jpeg", "png", "webp", "gif"]);
const X_UPGRADE_NAMES = ["orig", "4096x4096", "large", "medium"];
const X_SIZE_RANKS = {
  orig: Number.POSITIVE_INFINITY,
  "4096x4096": 4096,
  large: 2048,
  medium: 1200,
  "900x900": 900,
  small: 680,
  "360x360": 360,
  thumb: 150,
};

const ACTION_BAR_CHILD =
  '[data-testid="reply"], [data-testid="retweet"], [data-testid="unretweet"], [data-testid="like"], [data-testid="unlike"], [data-testid="bookmark"], [data-testid="removeBookmark"], [data-engagement-action]';
const VIDEO_SELECTOR =
  'video, [data-testid="videoPlayer"], [data-testid="videoComponent"], [data-testid="playButton"], img[src*="_video_thumb/"]';

function textOf(element) {
  return element?.textContent?.trim() || undefined;
}

/**
 * Only allow HTTPS image URLs on `pbs.twimg.com/media/...` with no userinfo.
 * Excludes avatars (`/profile_images/`), banners, and arbitrary hosts.
 */
export function isTwimgMediaUrl(rawUrl) {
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

export function isAllowedXMetadataUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl) return false;
  try {
    const url = new URL(rawUrl);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      url.hostname.toLowerCase() === "cdn.syndication.twimg.com" &&
      url.pathname === "/tweet-result"
    );
  } catch {
    return false;
  }
}

/**
 * Parse a `pbs.twimg.com/media/...` URL into its media ID, format, and size
 * name. Handles both query-string (`?format=jpg&name=small`) and legacy
 * extension/colon (`AbCd.jpg:large`) shapes.
 */
export function parseTwimgMediaUrl(imageUrl) {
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

/**
 * Dedupe identity: keyed solely by media ID so `small`, `large`, `orig`, and
 * `.webp`/`.jpg` variants of the same X photo share one key.
 */
export function normalizeTwimgMediaUrl(imageUrl) {
  const parsed = parseTwimgMediaUrl(imageUrl);
  if (!parsed) return imageUrl;
  return `x:media/${parsed.id}`;
}

/** Build a canonical `pbs.twimg.com/media/<id>?format=<fmt>&name=<size>` URL. */
export function twimgUrlWithName(imageUrl, name, formatOverride) {
  const parsed = parseTwimgMediaUrl(imageUrl);
  if (!parsed) return undefined;

  const format = (formatOverride || parsed.format || "jpg").toLowerCase();
  const safeFormat = SUPPORTED_FORMATS.has(format) ? format : "jpg";
  return `https://pbs.twimg.com/media/${encodeURIComponent(parsed.id)}?format=${encodeURIComponent(safeFormat)}&name=${encodeURIComponent(name)}`;
}

export function twimgSizeRank(name) {
  if (!name) return 0;
  const lower = String(name).toLowerCase();
  if (Object.hasOwn(X_SIZE_RANKS, lower)) return X_SIZE_RANKS[lower];
  const dims = /^(\d+)x(\d+)$/.exec(lower);
  if (dims) return Math.max(Number(dims[1]), Number(dims[2]));
  return 0;
}

/**
 * Candidate URLs for one X photo, largest first: `orig`, `4096x4096`, `large`,
 * `medium`, then the displayed URL (which is guaranteed to exist).
 */
export function twimgImageCandidates(imageUrl) {
  const parsed = parseTwimgMediaUrl(imageUrl);
  if (!parsed) return [];

  const currentRank = twimgSizeRank(parsed.name);
  const candidates = [];
  const seen = new Set();
  const add = (url) => {
    if (!url || !isTwimgMediaUrl(url) || seen.has(url)) return;
    seen.add(url);
    candidates.push(url);
  };

  for (const sizeName of X_UPGRADE_NAMES) {
    if (
      sizeName !== "orig" &&
      currentRank >= twimgSizeRank(sizeName) &&
      SUPPORTED_FORMATS.has(parsed.format)
    ) {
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

/** Strip X-specific UI boilerplate from page titles. */
export function cleanXTitle(raw) {
  if (!raw) return "";
  return String(raw)
    .replace(/\s*\/\s*(?:X|Twitter)\s*$/i, "")
    .replace(/^.+?\s+on\s+(?:X|Twitter)\s*:\s*/i, "")
    .replace(/^[""](.+)[""]$/, "$1")
    .trim();
}

/** Extract `{ handle, statusId, canonicalUrl }` from an X status URL. */
export function parseTweetStatusUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl) return null;
  try {
    const url = new URL(rawUrl, "https://x.com");
    if (!X_HOST.test(url.hostname)) return null;
    const match = STATUS_PATH.exec(url.pathname);
    if (!match) return null;
    return {
      handle: match[1],
      statusId: match[2],
      canonicalUrl: `${url.origin}/${match[1]}/status/${match[2]}`,
    };
  } catch {
    return null;
  }
}

function isInsideQuoteCard(element, article, ownStatus) {
  const roleLink = element.closest('div[role="link"]');
  if (!roleLink || (article && !article.contains(roleLink))) return false;
  // A quote-tweet card contains its own author header or status link.
  if (roleLink.querySelector('[data-testid="User-Name"]')) return true;
  if (ownStatus) {
    for (const link of roleLink.querySelectorAll("a[href*='/status/']")) {
      const parsed = parseTweetStatusUrl(
        link.getAttribute("href") || link.href,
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
  const ownText = article
    ? Array.from(article.querySelectorAll('[data-testid="tweetText"]')).find(
        (node) => !isInsideQuoteCard(node, article, permalink?.statusId),
      )
    : null;
  const pageTitle = typeof document !== "undefined" ? document.title : "";

  return pickTitle(
    [
      imgAlt,
      textOf(ownText),
      permalink ? `@${permalink.handle} ${permalink.statusId}` : undefined,
      pageTitle,
    ],
    "X",
    { cleanTitle: cleanXTitle, noiseTitles: x.noiseTitles },
  );
}

function findActionBar(scope) {
  const groups = Array.from(scope.querySelectorAll('div[role="group"]')).filter(
    (group) => !isNestedRoleLink(group, scope),
  );
  for (let i = groups.length - 1; i >= 0; i -= 1) {
    if (groups[i].querySelector(ACTION_BAR_CHILD)) {
      return groups[i];
    }
  }
  if (groups.length > 0) return groups.at(-1);

  // Fallback for newer X engagement bar layouts without `role="group"`.
  const engagement = scope.querySelector("[data-engagement-action]");
  if (engagement && !isNestedRoleLink(engagement, scope)) {
    return engagement.parentElement || null;
  }
  return null;
}

function collectArticleImages(article) {
  const ownStatus = getTweetPermalink(article)?.statusId;
  const images = [];
  const seen = new Set();

  for (const img of article.querySelectorAll("img")) {
    const src = img.currentSrc || img.src || "";
    if (!isTwimgMediaUrl(src)) continue;

    const photoLink = img.closest("a[href*='/status/']");
    const photoStatus = photoLink
      ? parseTweetStatusUrl(photoLink.getAttribute("href") || photoLink.href)
          ?.statusId
      : null;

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
  const seen = new Set();
  for (const video of scope.querySelectorAll("video")) {
    if (article && isInsideQuoteCard(video, article, ownStatus)) continue;
    const candidates = [
      video.currentSrc,
      video.src,
      ...Array.from(video.querySelectorAll("source")).map((s) => s.src),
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
    // Skip nested descendants (e.g. a <video> or playButton inside an already
    // collected [data-testid="videoPlayer"] wrapper).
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
    article.querySelector?.('img[src*="_video_thumb/"]')?.src,
  ];
  for (const raw of urlCandidates) {
    if (typeof raw !== "string" || !raw) continue;
    try {
      const pathname = new URL(raw).pathname.replace(/^\/+/, "");
      if (pathname) return `url:${pathname}`;
    } catch {
      // Ignore invalid URL.
    }
  }
  return null;
}

function collectVideoReactCandidates(videoNode) {
  const candidates = [];
  const seen = new Set();
  const add = (node) => {
    if (!node || seen.has(node)) return;
    seen.add(node);
    candidates.push(node);
  };
  if (typeof videoNode?.querySelectorAll === "function") {
    for (const el of videoNode.querySelectorAll(
      'video, [data-testid="videoPlayer"], [data-testid="videoComponent"]',
    )) {
      add(el);
    }
  }
  add(videoNode);
  return candidates;
}

function extractIsoDateFromScope(scope) {
  const raw =
    scope?.querySelector?.("time[datetime]")?.getAttribute?.("datetime") || "";
  return /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10) : undefined;
}

function buildArticleVideoItems(article, permalink) {
  const ownStatus = permalink?.statusId;
  const videoNodes = findOwnVideoNodes(article, ownStatus);
  if (videoNodes.length === 0) return [];

  const title = getArticleTitle(article, undefined, permalink);
  const sourceUrl =
    permalink?.canonicalUrl ||
    (typeof location !== "undefined" ? location.href : "");
  const meta = {
    site: "x",
    collection: permalink?.handle,
    author: permalink?.handle,
    id: ownStatus,
    date: extractIsoDateFromScope(article),
  };

  // 1. Direct <video> / <source> URL (Twitter animated GIFs).
  const directUrls = collectDirectVideoUrls(article, article, ownStatus);
  const baseVideoId =
    ownStatus || deriveFallbackVideoId(article, videoNodes[0], directUrls);
  if (!baseVideoId) return [];

  if (directUrls.length > 0) {
    return directUrls.map((url, idx) => ({
      type: "video",
      key:
        idx === 0 ? `x:video/${baseVideoId}` : `x:video/${baseVideoId}_${idx}`,
      candidates: [url],
      title,
      sourceUrl,
      meta,
    }));
  }

  // 2. Defer React fiber inspection + syndication fallback until click time so
  //    timeline scanning stays fast and can never fail on React internals.
  //    Supports multi-video tweets by emitting one item per top-level player.
  const syndicationUrl = ownStatus ? buildSyndicationUrl(ownStatus) : null;
  let sharedSyndicationPromise = null;
  const loadSyndication = (fetchJson) => {
    if (!syndicationUrl) return Promise.resolve([]);
    if (!sharedSyndicationPromise) {
      sharedSyndicationPromise = fetchJson(syndicationUrl).then((data) =>
        extractVideosFromSyndicationPayload(data, ownStatus),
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

      for (const candidateNode of collectVideoReactCandidates(videoNode)) {
        const fromNode = extractVideosFromReactTree(candidateNode);
        if (fromNode.length > 0) return fromNode;
      }

      if (idx === 0) {
        const fromArticle = extractVideosFromReactTree(article);
        if (fromArticle.length > 0) return fromArticle;
      }

      const extracted = await loadSyndication(fetchJson);
      return (
        extracted[idx]?.urls || (idx === 0 ? extracted[0]?.urls || [] : [])
      );
    },
    title,
    sourceUrl,
    meta,
  }));
}

function collectArticleMediaItems(article, { allowVideos = true } = {}) {
  const permalink = getTweetPermalink(article);
  const sourceUrl =
    permalink?.canonicalUrl ||
    (typeof location !== "undefined" ? location.href : "");
  const date = extractIsoDateFromScope(article);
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
        date,
      },
    });
  }

  if (allowVideos) {
    items.push(...buildArticleVideoItems(article, permalink));
  }

  return items;
}

function collectModalImages(modal) {
  const all = [];
  const seen = new Set();
  for (const img of modal.querySelectorAll("img")) {
    const src = img.currentSrc || img.src || "";
    if (!isTwimgMediaUrl(src)) continue;
    const key = normalizeTwimgMediaUrl(src);
    if (seen.has(key)) continue;
    seen.add(key);
    all.push(img);
  }
  if (all.length <= 1) return all;

  const photoMatch =
    typeof location !== "undefined" ? PHOTO_PATH.exec(location.pathname) : null;
  if (photoMatch) {
    const index = Number(photoMatch[2]) - 1;
    if (index >= 0 && index < all.length) {
      return [all[index]];
    }
  }

  const visible = all.find((img) => {
    const rect = img.getBoundingClientRect();
    return (
      rect.width > 0 &&
      rect.height > 0 &&
      rect.right > 0 &&
      rect.left < window.innerWidth
    );
  });
  return visible ? [visible] : [all[0]];
}

function collectModalMediaItems(modal) {
  const permalink =
    typeof location !== "undefined" ? parseTweetStatusUrl(location.href) : null;
  const sourceUrl =
    permalink?.canonicalUrl ||
    (typeof location !== "undefined" ? location.href : "");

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
        id: permalink?.statusId,
      },
    };
  });
}

function sampleActionIconColor(actionBar) {
  try {
    const ref =
      actionBar.querySelector('[data-testid="bookmark"] svg') ||
      actionBar.querySelector('[data-testid="like"] svg') ||
      actionBar.querySelector("button svg");
    if (ref && typeof getComputedStyle === "function") {
      return getComputedStyle(ref).color || undefined;
    }
  } catch {
    // Ignore computed-style errors in non-browser environments.
  }
  return undefined;
}

export const x = {
  id: "x",
  label: "X",
  description:
    "Add a save button to X's tweet action bar and media viewer (photos to Karakeep or local folder; videos/GIFs always save locally).",
  defaultListName: DEFAULT_X_LIST_NAME,
  defaultListIcon: DEFAULT_X_LIST_ICON,
  nativeSaveSyncLabel:
    'Also save tweet photos to Karakeep list "X" when clicking X\'s Bookmark button',

  pageMatches: [
    "https://x.com/*",
    "https://*.x.com/*",
    "https://twitter.com/*",
    "https://*.twitter.com/*",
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
      'article[data-testid="tweet"]',
    )) {
      try {
        const actionBar = findActionBar(article);
        if (!actionBar) continue;
        if (collectArticleMediaItems(article, options).length === 0) continue;

        targets.push({
          container: actionBar,
          getImages: () => collectArticleImages(article),
          getMediaItems: (opts) =>
            collectArticleMediaItems(article, opts ?? options),
          color: sampleActionIconColor(actionBar),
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
          color: sampleActionIconColor(actionBar),
        });
      } catch (error) {
        console.warn("[karakeep] skipped modal during scan", error);
      }
    }

    return targets;
  },

  getTitleCandidates(img) {
    const article = img.closest('article[data-testid="tweet"]');
    const permalink =
      getTweetPermalink(article) ||
      parseTweetStatusUrl(
        img.closest("a[href*='/status/']")?.getAttribute("href") || "",
      ) ||
      parseTweetStatusUrl(location.href);
    const ownText = article
      ? Array.from(article.querySelectorAll('[data-testid="tweetText"]')).find(
          (node) => !isInsideQuoteCard(node, article, permalink?.statusId),
        )
      : null;

    return [
      img.alt,
      textOf(ownText),
      permalink ? `@${permalink.handle} ${permalink.statusId}` : undefined,
      document.title,
    ];
  },

  getSourcePageUrl(img) {
    const article = img.closest('article[data-testid="tweet"]');
    const fromArticle = getTweetPermalink(article);
    if (fromArticle) return fromArticle.canonicalUrl;

    const photoLink = img.closest("a[href*='/status/']");
    const fromPhoto = parseTweetStatusUrl(
      photoLink?.getAttribute("href") || photoLink?.href || "",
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

      // X uses `data-testid="bookmark"` only when adding a bookmark (removing
      // uses `data-testid="removeBookmark"`), so unbookmarking is never synced.
      const bookmarkBtn = target.closest?.('[data-testid="bookmark"]');
      if (!bookmarkBtn) return;

      const modal = bookmarkBtn.closest('div[aria-modal="true"]');
      const article = bookmarkBtn.closest('article[data-testid="tweet"]');
      const images = modal
        ? collectModalImages(modal)
        : article
          ? collectArticleImages(article)
          : [];
      if (images.length === 0) return;

      const dedupeKey = images
        .map((img) => normalizeTwimgMediaUrl(img.currentSrc || img.src || ""))
        .filter(Boolean)
        .sort()
        .join("|");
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
        icon: DEFAULT_X_LIST_ICON,
      });
    };

    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
    };
  },
};
