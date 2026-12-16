/**
 * Reddit (Shreddit & Old Reddit): injects a Karakeep/local Save button into
 * Reddit media posts (single images, multi-image galleries, GIFs, and
 * Reddit-hosted MP4 videos).
 *
 * - Photos & galleries save to Karakeep list "Reddit" (or local folder),
 *   upgrading `preview.redd.it` URLs to full-res `i.redd.it` with fallback.
 * - Videos always download locally as MP4, preferring Shreddit's muxed
 *   `packaged-media-json` MP4s (with audio) before falling back to direct
 *   `<video>` URLs and same-origin `/comments/<id>/.json`.
 * - Zero prototype monkey-patching, zero `innerHTML`, and zero DOM style
 *   mutations on Reddit's own elements.
 */

import { pickTitle } from "../core/naming.js";
import { createTtlDeduper } from "./shared/dedupe.js";
import {
  extractPackagedMp4Urls,
  extractRedgifsId,
  fetchRedditPostMedia,
  fetchRedgifsMp4Urls,
  isAllowedRedditMetadataUrl,
  isRedditHost,
  isRedditImageUrl,
  isRedditMediaUrl,
  isRedditVideoLink,
  isRedditVideoUrl,
  normalizeRedditMediaUrl,
  parseRedditPostUrl,
  parseRedditSrcset,
  redditImageCandidates,
} from "./reddit-media.js";

export const DEFAULT_REDDIT_LIST_NAME = "Reddit";
const DEFAULT_REDDIT_LIST_ICON = "🤖";
const NATIVE_SAVE_DEDUPE_MS = 3_000;
const MIN_MEDIA_DIMENSION = 150;

const SHREDDIT_PLAYER_SELECTOR =
  "shreddit-player-2, shreddit-player-static-hlsjs, shreddit-player";
const SHREDDIT_ACTION_ROW_SELECTOR = [
  '[data-testid="action-row"]',
  ".shreddit-post-action-row",
  '[slot="action-row"]',
].join(", ");
const SHREDDIT_ACTION_SELECTOR = [
  "shreddit-post-share-button",
  'a[data-post-click-location="comments-button"]',
  'button[data-post-click-location="comments-button"]',
  '[name="comments-action-button"]',
  'span[data-post-click-location="vote"]',
  "award-button",
].join(", ");
const AVATAR_ALT_PATTERN = /\b(?:avatar|icon|snoovatar)\s*$/i;
const SAVE_MENU_LABEL = /^save(?:\s+post)?$/i;
const UNSAVE_MENU_LABEL = /^(?:unsave|remove\s+from\s+saved)\b/i;

function textOf(element) {
  return element?.textContent?.trim() || undefined;
}

/** Strip Reddit-specific boilerplate from page titles. */
export function cleanRedditTitle(raw) {
  if (!raw) return "";
  return String(raw)
    .replace(/\s*[-|•]\s*Reddit\s*$/i, "")
    .replace(/\s*:\s*r\/[A-Za-z0-9_]+\s*$/i, "")
    .trim();
}

function getImgUrl(img) {
  if (!img || typeof img !== "object") return "";
  for (const url of [
    img.currentSrc,
    img.src,
    img.getAttribute?.("data-lazy-src"),
  ]) {
    if (isRedditImageUrl(url)) return url.trim();
  }
  // Lazy slides may have only a placeholder and a responsive source list.
  return (
    parseRedditSrcset(getImgSrcset(img)).find(({ url }) =>
      isRedditImageUrl(url),
    )?.url || ""
  );
}

function getImgSrcset(img) {
  if (!img || typeof img !== "object") return "";
  return (
    img.getAttribute?.("srcset") ||
    img.srcset ||
    img.getAttribute?.("data-lazy-srcset") ||
    ""
  );
}

export function isEligibleRedditImage(img) {
  if (!img || typeof img !== "object") return false;
  if (!getImgUrl(img)) return false;

  // Exclude blurred backdrop clones that Shreddit puts behind portrait images.
  const id = (img.id || img.getAttribute?.("id") || "").toLowerCase();
  if (id.includes("background") || id.includes("blur")) return false;
  const cls = typeof img.className === "string" ? img.className : "";
  if (/\b(?:post-background-image-filter|blur)\b/i.test(cls)) return false;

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

function getShredditPostInfo(post) {
  const rawPermalink =
    post.getAttribute?.("permalink") ||
    post
      .querySelector?.('a[slot="full-post-link"], a[href*="/comments/"]')
      ?.getAttribute?.("href") ||
    "";
  const parsedPermalink = parseRedditPostUrl(rawPermalink);

  const rawId = (post.getAttribute?.("id") || "").replace(/^t3_/i, "");
  const postId =
    parsedPermalink?.postId ||
    (/^[a-z0-9]+$/i.test(rawId) ? rawId.toLowerCase() : undefined);

  const subreddit =
    (post.getAttribute?.("subreddit-prefixed-name") || "").replace(
      /^r\//i,
      "",
    ) ||
    parsedPermalink?.subreddit ||
    textOf(post.querySelector?.('a[data-testid="subreddit-name"]'))?.replace(
      /^r\//i,
      "",
    ) ||
    undefined;

  const title =
    (post.getAttribute?.("post-title") || "").trim() ||
    textOf(
      post.querySelector?.(
        'a[slot="title"], h1[slot="title"], [id^="post-title-"]',
      ),
    ) ||
    "";

  const rawAuthor =
    (post.getAttribute?.("author") || "").trim() ||
    textOf(post.querySelector?.('a[href*="/user/"]')) ||
    "";
  const author = rawAuthor.replace(/^u\//i, "") || undefined;
  const rawDate =
    post.querySelector?.("time[datetime]")?.getAttribute?.("datetime") || "";
  const date = /^\d{4}-\d{2}-\d{2}/.test(rawDate)
    ? rawDate.slice(0, 10)
    : undefined;

  const contentHref = (post.getAttribute?.("content-href") || "").trim();
  const sourceUrl =
    parsedPermalink?.canonicalUrl ||
    (postId
      ? subreddit
        ? `https://www.reddit.com/r/${subreddit}/comments/${postId}/`
        : `https://www.reddit.com/comments/${postId}/`
      : typeof location !== "undefined"
        ? location.href
        : "");

  return { postId, subreddit, author, date, title, contentHref, sourceUrl };
}

function getOldRedditPostInfo(thing) {
  const rawPermalink =
    thing.getAttribute?.("data-permalink") ||
    thing.querySelector?.("a.comments")?.getAttribute?.("href") ||
    "";
  const parsedPermalink = parseRedditPostUrl(rawPermalink);
  const rawId = (thing.getAttribute?.("data-fullname") || "").replace(
    /^t3_/i,
    "",
  );
  const postId =
    parsedPermalink?.postId ||
    (/^[a-z0-9]+$/i.test(rawId) ? rawId.toLowerCase() : undefined);
  const subreddit =
    (thing.getAttribute?.("data-subreddit") || "").trim() ||
    parsedPermalink?.subreddit ||
    undefined;
  const author =
    (thing.getAttribute?.("data-author") || "").trim() || undefined;
  const rawDate =
    thing.querySelector?.("time[datetime]")?.getAttribute?.("datetime") || "";
  const date = /^\d{4}-\d{2}-\d{2}/.test(rawDate)
    ? rawDate.slice(0, 10)
    : undefined;
  const title = textOf(thing.querySelector?.("a.title")) || "";
  const contentHref = (thing.getAttribute?.("data-url") || "").trim();
  const sourceUrl =
    parsedPermalink?.canonicalUrl ||
    (postId
      ? subreddit
        ? `https://www.reddit.com/r/${subreddit}/comments/${postId}/`
        : `https://www.reddit.com/comments/${postId}/`
      : typeof location !== "undefined"
        ? location.href
        : "");

  return { postId, subreddit, author, date, title, contentHref, sourceUrl };
}

function getImagePostInfo(img) {
  const post = img.closest?.("shreddit-post");
  if (post) return getShredditPostInfo(post);
  const thing = img.closest?.(".thing.link");
  return thing ? getOldRedditPostInfo(thing) : null;
}

function buildRedditMeta(info) {
  return {
    site: "reddit",
    collection: info.subreddit,
    author: info.author,
    id: info.postId,
    date: info.date,
  };
}

function formatPostTitle(rawTitle, { subreddit, postId }, imgAlt) {
  const fallback =
    subreddit && postId
      ? `r/${subreddit} ${postId}`
      : postId || (subreddit ? `r/${subreddit}` : undefined);
  const pageTitle = typeof document !== "undefined" ? document.title : "";
  return pickTitle([rawTitle, imgAlt, fallback, pageTitle], "Reddit", {
    cleanTitle: cleanRedditTitle,
    noiseTitles: reddit.noiseTitles,
  });
}

function findActionRowInRoot(searchRoot) {
  if (!searchRoot || typeof searchRoot.querySelector !== "function") {
    return null;
  }
  const row = searchRoot.querySelector(SHREDDIT_ACTION_ROW_SELECTOR);
  if (row) return row;
  const match = searchRoot.querySelector(SHREDDIT_ACTION_SELECTOR);
  if (!match) return null;
  const parent = match.parentElement;
  if (parent && parent.parentElement && parent.children?.length === 1) {
    return parent.parentElement;
  }
  return parent || null;
}

// Document observers cannot see Reddit hydrating or replacing a shadow row.
// Ignore routine vote/count updates while our control is still in the row.
function observeShredditMount(post, host, rescan) {
  let observer;
  let stopped = false;
  const watch = () => {
    const root = post.shadowRoot;
    if (stopped || !root || typeof MutationObserver !== "function") return;
    const check = () => {
      if (
        !host.isConnected ||
        (host.getRootNode() !== root && findActionRowInRoot(root))
      ) {
        rescan();
      }
    };
    observer = new MutationObserver(check);
    observer.observe(root, { childList: true, subtree: true });
    check();
  };
  if (post.shadowRoot) {
    watch();
  } else {
    globalThis.customElements?.whenDefined("shreddit-post").then(watch);
  }
  return () => {
    stopped = true;
    observer?.disconnect();
  };
}

function findShredditActionBar(post) {
  // 1. Shreddit renders its action row inside an open shadowRoot.
  const fromShadow = findActionRowInRoot(post.shadowRoot);
  if (fromShadow) return { container: fromShadow, variant: "ghost" };

  // 2. Fallback to light DOM action row if present.
  const fromLight = findActionRowInRoot(post);
  if (fromLight) return { container: fromLight, variant: "ghost" };

  // 3. Credit bar or post root fallback.
  const creditBar = post.querySelector?.('[slot="credit-bar"]');
  if (creditBar) return { container: creditBar, variant: "ghost" };

  return { container: post, variant: "pill" };
}

function findShredditMount(post) {
  // The comments page has a stable, slotted header outside the action row.
  // Use the menu group so the author's name can still truncate on small screens.
  const header = post.querySelector?.(':scope > [slot="credit-bar"]');
  if (
    header &&
    (header.id === "pdp-credit-bar" ||
      post.querySelector?.(':scope > h1[slot="title"]'))
  ) {
    const menu = header.querySelector?.("shreddit-post-overflow-menu");
    return {
      container: menu?.parentElement || header,
      before: menu,
      variant: "compact",
    };
  }

  const { container, variant } = findShredditActionBar(post);
  return {
    container,
    variant,
    before: container.querySelector?.(
      ':scope > slot[name="share-button"], :scope > shreddit-post-share-button',
    ),
    observeMount: (host, rescan) => observeShredditMount(post, host, rescan),
  };
}

function sampleActionIconColor(actionBar) {
  try {
    const ref =
      actionBar.querySelector?.("button svg") ||
      actionBar.querySelector?.("button") ||
      actionBar.querySelector?.("a");
    if (ref && typeof getComputedStyle === "function") {
      return getComputedStyle(ref).color || undefined;
    }
  } catch {
    // Ignore computed-style errors in non-browser environments.
  }
  return undefined;
}

function collectPlayerDirectVideoUrls(player, post) {
  const urls = [];
  const seen = new Set();
  const add = (url) => {
    if (isRedditVideoUrl(url) && !seen.has(url)) {
      seen.add(url);
      urls.push(url);
    }
  };

  // 1. Shreddit `packaged-media-json` provides muxed MP4s with audio.
  for (const url of extractPackagedMp4Urls(
    player?.getAttribute?.("packaged-media-json") || "",
  )) {
    add(url);
  }

  // 2. Direct MP4 `src` on the player or nested `<video>` / `<source>` (light or shadow DOM).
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
  const seen = new Set();
  const slides = carousel.querySelectorAll?.("ul li") || [];
  for (const li of slides) {
    // Prefer the primary `<figure> img` over blurred background images.
    const img =
      li.querySelector?.("figure img") ||
      Array.from(li.querySelectorAll?.("img") || []).find(
        isEligibleRedditImage,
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
    "shreddit-media-lightbox-listener .lightboxed-content img",
  );
  if (lightboxImg && isEligibleRedditImage(lightboxImg)) {
    return lightboxImg;
  }

  const lightboxFallback = post.querySelector?.(
    "shreddit-media-lightbox-listener img",
  );
  if (lightboxFallback && isEligibleRedditImage(lightboxFallback)) {
    return lightboxFallback;
  }

  let best = null;
  let bestArea = -1;
  for (const img of post.querySelectorAll?.("img") || []) {
    if (!isEligibleRedditImage(img)) continue;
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

function findRedgifsIdInPost(scope, contentHref) {
  const fromHref = extractRedgifsId(contentHref);
  if (fromHref) return fromHref;

  const embed = scope?.querySelector?.(
    'shreddit-embed[providername="RedGIFs"], shreddit-embed[html*="redgifs.com"]',
  );
  if (embed) {
    const fromEmbed = extractRedgifsId(embed.getAttribute?.("html") || "");
    if (fromEmbed) return fromEmbed;
  }

  const iframe = scope?.querySelector?.('iframe[src*="redgifs.com"]');
  if (iframe) {
    const fromIframe = extractRedgifsId(
      iframe.getAttribute?.("src") || iframe.src || "",
    );
    if (fromIframe) return fromIframe;
  }

  const link = scope?.querySelector?.('a[href*="redgifs.com"]');
  if (link) {
    const fromLink = extractRedgifsId(
      link.getAttribute?.("href") || link.href || "",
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
    resolveCandidates: async (fetchJson) =>
      fetchRedgifsMp4Urls(redgifsId, fetchJson),
    title,
    sourceUrl: info.sourceUrl,
    meta,
  };
}

function hasShredditVideo(post, href) {
  return (
    isRedditVideoLink(href) ||
    post.getAttribute?.("post-type") === "video" ||
    post.querySelector?.(SHREDDIT_PLAYER_SELECTOR) ||
    post.querySelector?.("video")
  );
}

function collectRedditVideoItems(post, info, meta) {
  const readUrls = () => {
    const player = post.querySelector?.(SHREDDIT_PLAYER_SELECTOR);
    const urls = collectPlayerDirectVideoUrls(player, post);
    if (
      isRedditVideoUrl(info.contentHref) &&
      !urls.includes(info.contentHref)
    ) {
      urls.push(info.contentHref);
    }
    return urls;
  };
  const candidates = readUrls();
  if (!info.postId && !candidates.length) return [];
  return [
    {
      type: "video",
      key: info.postId
        ? `reddit:video/${info.postId}`
        : normalizeRedditMediaUrl(candidates[0]),
      candidates,
      resolveCandidates: async (fetchJson) => {
        const fresh = readUrls();
        if (fresh.length) return fresh;
        const fetched = await fetchRedditPostMedia(info.postId);
        if (fetched?.type === "video") return fetched.urls;
        if (fetched?.type === "redgifs") {
          return fetchRedgifsMp4Urls(fetched.redgifsId, fetchJson);
        }
        return [];
      },
      title: formatPostTitle(info.title, info),
      sourceUrl: info.sourceUrl,
      meta,
    },
  ];
}

function collectShredditMediaItems(post, { allowVideos = true } = {}) {
  const info = getShredditPostInfo(post);
  const meta = buildRedditMeta(info);

  // 1. RedGIFs embeds & links (resolved via RedGIFs v2 direct MP4 API).
  const redgifsId = findRedgifsIdInPost(post, info.contentHref);
  if (redgifsId) {
    if (!allowVideos) return [];
    return [buildRedgifsVideoItem(redgifsId, info, meta)];
  }

  // 2. A video post can show only its poster until the player loads.
  if (hasShredditVideo(post, info.contentHref)) {
    return allowVideos ? collectRedditVideoItems(post, info, meta) : [];
  }

  // 3. Gallery posts (`gallery-carousel`): save all images in the gallery.
  const galleryImgs = collectShredditGalleryImages(post);
  if (galleryImgs.length > 0) {
    return galleryImgs
      .map((img) => {
        const src = getImgUrl(img);
        const candidates = redditImageCandidates(src, getImgSrcset(img));
        if (candidates.length === 0) return null;
        return {
          type: "image",
          key: normalizeRedditMediaUrl(src),
          candidates,
          title: formatPostTitle(info.title, info, img.alt),
          sourceUrl: info.sourceUrl,
          meta,
        };
      })
      .filter(Boolean);
  }

  // 4. Single image posts (`shreddit-media-lightbox-listener` / `content-href`).
  const primaryImg = findPrimaryShredditImage(post);
  const extraUrls = isRedditMediaUrl(info.contentHref)
    ? [info.contentHref]
    : [];
  const mainUrl = primaryImg ? getImgUrl(primaryImg) : info.contentHref;
  if (!mainUrl || !isRedditMediaUrl(mainUrl)) return [];

  const candidates = redditImageCandidates(
    mainUrl,
    primaryImg ? getImgSrcset(primaryImg) : "",
    extraUrls,
  );
  if (candidates.length === 0) return [];

  return [
    {
      type: "image",
      key: normalizeRedditMediaUrl(candidates[0] || mainUrl),
      candidates,
      title: formatPostTitle(info.title, info, primaryImg?.alt),
      sourceUrl: info.sourceUrl,
      meta,
    },
  ];
}

function collectShredditImages(post) {
  const href = post.getAttribute?.("content-href");
  if (hasShredditVideo(post, href) || findRedgifsIdInPost(post, href)) {
    return [];
  }
  const gallery = collectShredditGalleryImages(post);
  if (gallery.length > 0) return gallery;
  const single = findPrimaryShredditImage(post);
  return single ? [single] : [];
}

function collectOldRedditMediaItems(thing, { allowVideos = true } = {}) {
  const info = getOldRedditPostInfo(thing);
  const meta = buildRedditMeta(info);
  const domain = (thing.getAttribute?.("data-domain") || "").toLowerCase();

  // 1. RedGIFs links/embeds.
  const redgifsId = findRedgifsIdInPost(thing, info.contentHref);
  if (redgifsId) {
    if (!allowVideos) return [];
    return [buildRedgifsVideoItem(redgifsId, info, meta)];
  }

  // 2. Reddit-hosted video.
  if (domain === "v.redd.it" || isRedditVideoLink(info.contentHref)) {
    return allowVideos ? collectRedditVideoItems(thing, info, meta) : [];
  }

  // 3. Direct `i.redd.it` / `preview.redd.it` image post.
  if (isRedditMediaUrl(info.contentHref)) {
    const candidates = redditImageCandidates(info.contentHref);
    if (candidates.length > 0) {
      return [
        {
          type: "image",
          key: normalizeRedditMediaUrl(info.contentHref),
          candidates,
          title: formatPostTitle(info.title, info),
          sourceUrl: info.sourceUrl,
          meta,
        },
      ];
    }
  }

  // 4. Expanded gallery/image inside `.expando`.
  const imgs = Array.from(
    thing.querySelectorAll?.(".expando img") || [],
  ).filter(isEligibleRedditImage);
  if (imgs.length > 0) {
    const seen = new Set();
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
        meta,
      });
    }
    return items;
  }

  return [];
}

function findNativeSavePost(event) {
  const path =
    typeof event.composedPath === "function"
      ? event.composedPath()
      : [event.target];

  // Never react to clicks inside our own inline button.
  if (
    path.some(
      (node) =>
        node?.nodeType === 1 && node.hasAttribute?.("data-karakeep-inline"),
    )
  ) {
    return null;
  }

  // 1. Old Reddit `.link-save-button a` ("save" only, never "unsave").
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

  // 2. Shreddit overflow menu Save item inside open Shadow DOM.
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
    const isInteractive =
      tag === "button" ||
      tag === "li" ||
      role === "menuitem" ||
      role === "button" ||
      node.hasAttribute?.("data-testid");
    if (!isInteractive) continue;

    const testId = (node.getAttribute?.("data-testid") || "").toLowerCase();
    const aria = (node.getAttribute?.("aria-label") || "").trim();
    const text = (node.textContent || "").trim();

    if (
      testId.includes("unsave") ||
      UNSAVE_MENU_LABEL.test(aria) ||
      UNSAVE_MENU_LABEL.test(text)
    ) {
      return null;
    }
    if (
      testId === "save-post-button" ||
      SAVE_MENU_LABEL.test(aria) ||
      (role === "menuitem" && SAVE_MENU_LABEL.test(text))
    ) {
      matchedSaveControl = true;
    }
  }

  if (matchedSaveControl && shredditPost) {
    return { kind: "shreddit", node: shredditPost };
  }
  return null;
}

export const reddit = {
  id: "reddit",
  inlineAttributes: [
    "content-href",
    "post-type",
    "data-url",
    "srcset",
    "data-lazy-src",
    "data-lazy-srcset",
    "packaged-media-json",
  ],
  label: "Reddit",
  description:
    "Add a save button to Reddit posts (photos and galleries to Karakeep or local folder; videos always save locally).",
  defaultListName: DEFAULT_REDDIT_LIST_NAME,
  defaultListIcon: DEFAULT_REDDIT_LIST_ICON,
  nativeSaveSyncLabel:
    'Also save post photos to Karakeep list "Reddit" when clicking Reddit\'s Save button',

  pageMatches: [
    "https://www.reddit.com/*",
    "https://old.reddit.com/*",
    "https://new.reddit.com/*",
    "https://sh.reddit.com/*",
    "https://reddit.com/*",
  ],
  imageHosts: [
    "https://i.redd.it/*",
    "https://preview.redd.it/*",
    "https://v.redd.it/*",
    "https://packaged-media.redd.it/*",
    "https://*.redgifs.com/*",
  ],

  matchesHost(hostname) {
    return isRedditHost(hostname);
  },

  isAllowedImageUrl(mediaUrl) {
    return isRedditImageUrl(mediaUrl) || isRedditVideoUrl(mediaUrl);
  },

  isAllowedMetadataUrl(url) {
    return isAllowedRedditMetadataUrl(url);
  },

  isEligibleImage(img) {
    return isEligibleRedditImage(img);
  },

  findInlineTargets(root, options = {}) {
    const targets = [];
    const seenContainers = new Set();

    // 1. Shreddit (`www.reddit.com`, `sh.reddit.com`, `new.reddit.com`).
    for (const post of root.querySelectorAll("shreddit-post")) {
      try {
        const items = collectShredditMediaItems(post, options);
        if (items.length === 0) continue;

        const mount = findShredditMount(post);
        if (seenContainers.has(mount.container)) continue;
        seenContainers.add(mount.container);

        targets.push({
          ...mount,
          getImages: () => collectShredditImages(post),
          getMediaItems: (opts) =>
            collectShredditMediaItems(post, opts ?? options),
          // Vote icons can be white on a colored button in light mode.
          color: "currentColor",
        });
      } catch (error) {
        console.warn(
          "[karakeep] skipped Reddit shreddit-post during scan",
          error,
        );
      }
    }

    // 2. Old Reddit (`old.reddit.com`).
    for (const thing of root.querySelectorAll(
      '.thing.link[data-fullname^="t3_"]',
    )) {
      try {
        const actionBar = thing.querySelector("ul.flat-list.buttons");
        if (!actionBar || seenContainers.has(actionBar)) continue;
        const items = collectOldRedditMediaItems(thing, options);
        if (items.length === 0) continue;

        seenContainers.add(actionBar);
        targets.push({
          container: actionBar,
          getImages: () =>
            Array.from(thing.querySelectorAll?.(".expando img") || []).filter(
              isEligibleRedditImage,
            ),
          getMediaItems: (opts) =>
            collectOldRedditMediaItems(thing, opts ?? options),
          color: sampleActionIconColor(actionBar),
          variant: "ghost",
        });
      } catch (error) {
        console.warn("[karakeep] skipped Old Reddit post during scan", error);
      }
    }

    return targets;
  },

  getTitleCandidates(img) {
    const info = getImagePostInfo(img);
    const pageTitle =
      typeof document !== "undefined" ? document.title : undefined;
    if (!info) return [img.alt, pageTitle];
    return [
      info.title,
      img.alt,
      info.subreddit && info.postId
        ? `r/${info.subreddit} ${info.postId}`
        : info.postId,
      pageTitle,
    ];
  },

  getSourcePageUrl(img) {
    return (
      getImagePostInfo(img)?.sourceUrl ??
      (typeof location !== "undefined" ? location.href : "")
    );
  },

  getItemMeta(img) {
    const info = getImagePostInfo(img);
    return info ? buildRedditMeta(info) : { site: "reddit" };
  },

  getImageCandidates(img) {
    const shredditPost = img.closest?.("shreddit-post");
    const extra = [];
    if (shredditPost) {
      const href = (shredditPost.getAttribute?.("content-href") || "").trim();
      if (
        isRedditMediaUrl(href) &&
        !shredditPost.querySelector?.("gallery-carousel")
      ) {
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
    const allowSave = createTtlDeduper(NATIVE_SAVE_DEDUPE_MS);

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

      const match = findNativeSavePost(event);
      if (!match) return;

      if (match.kind === "old") {
        const href = match.node.getAttribute?.("data-url");
        if (
          match.node.getAttribute?.("data-domain") === "v.redd.it" ||
          isRedditVideoLink(href) ||
          findRedgifsIdInPost(match.node, href)
        )
          return;
      }

      const images =
        match.kind === "shreddit"
          ? collectShredditImages(match.node).filter((img) =>
              isRedditImageUrl(img.currentSrc || img.src),
            )
          : Array.from(
              match.node.querySelectorAll?.(".expando img") || [],
            ).filter(
              (img) =>
                isRedditImageUrl(img.currentSrc || img.src) &&
                isEligibleRedditImage(img),
            );
      if (images.length === 0) return;

      const dedupeKey = images
        .map((img) => normalizeRedditMediaUrl(img.currentSrc || img.src || ""))
        .filter(Boolean)
        .sort()
        .join("|");
      if (!allowSave(dedupeKey)) return;

      onNativeSave({
        images,
        listName: DEFAULT_REDDIT_LIST_NAME,
        icon: DEFAULT_REDDIT_LIST_ICON,
      });
    };

    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
    };
  },
};
