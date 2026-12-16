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
const MEDIA_SLOT = '[slot="post-media-container"]';
const POST_SELECTOR = "shreddit-post, .thing.link";
const SKIP_MEDIA =
  "aside, nav, #left-sidebar-container, shreddit-ad-post, shreddit-promoted-post, .promoted, .promotedlink, [slot='credit-bar'], [slot='post-flair'], [data-testid='post-avatar']";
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
    img.getAttribute?.("data-src"),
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
    img.getAttribute?.("data-srcset") ||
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
  add(player?.currentSrc);
  add(player?.src);
  for (const source of player?.querySelectorAll?.("source") || [])
    add(source.src);
  const roots = [player || post];
  // Some userscript contexts cannot access the player shadow tree.
  try {
    if (player?.shadowRoot) roots.push(player.shadowRoot);
  } catch {
    // Light DOM and the post metadata are sufficient fallbacks.
  }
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
  for (const img of carousel.querySelectorAll("img")) {
    if (!isEligibleRedditImage(img)) continue;
    const key = normalizeRedditMediaUrl(getImgUrl(img));
    if (seen.has(key)) continue;
    seen.add(key);
    images.push(img);
  }
  return images;
}

// Prefer the displayed copy to a hidden full-size lightbox clone.
function findPrimaryShredditImage(post) {
  let best = null;
  let bestArea = -1;
  for (const img of post.querySelectorAll?.("img") || []) {
    if (img.closest?.(SKIP_MEDIA) || !isEligibleRedditImage(img)) continue;
    const rect = img.getBoundingClientRect?.();
    const area = rect
      ? rect.width * rect.height
      : (img.naturalWidth || 0) * (img.naturalHeight || 0);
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
    const player = post.matches?.(SHREDDIT_PLAYER_SELECTOR + ", video")
      ? post
      : post.querySelector?.(SHREDDIT_PLAYER_SELECTOR);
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
  const primaryImg = findPrimaryShredditImage(
    post.querySelector?.(MEDIA_SLOT) || post,
  );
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
  if (domain === "v.redd.it" || hasShredditVideo(thing, info.contentHref)) {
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

// The anchor is only a source of geometry. Nothing is inserted into the
// post, its shadow tree, the media player or the surrounding link.
function postMediaAnchor(post, isVideo) {
  const frame = post.querySelector?.(MEDIA_SLOT);
  const content = isVideo
    ? post.querySelector?.(SHREDDIT_PLAYER_SELECTOR) ||
      post.querySelector?.('video, shreddit-embed, iframe[src*="redgifs.com"]')
    : post.querySelector?.("gallery-carousel");
  for (const node of [frame, content]) {
    if (!node) continue;
    const rect = node.getBoundingClientRect?.();
    if (!rect || (rect.width && rect.height)) return node;
  }
  // Collapsed Old Reddit entries and posts still loading their player can
  // already have a usable media URL.
  const image = findPrimaryShredditImage(post);
  if (image) {
    const rect = image.getBoundingClientRect?.();
    if (!rect || (rect.width && rect.height)) return image;
  }
  return post.querySelector?.("a.thumbnail") || post;
}

function looseMediaItems(node, options) {
  const info = getImagePostInfo(node) || {
    sourceUrl: typeof location === "undefined" ? "" : location.href,
    title: node.alt || node.title || "",
  };
  const meta = buildRedditMeta(info);
  if (node.localName !== "img") {
    if (options.allowVideos === false) return [];
    return collectRedditVideoItems(
      node,
      { ...info, contentHref: "", postId: undefined },
      meta,
    );
  }
  const src = getImgUrl(node);
  if (!src) return [];
  return [
    {
      type: "image",
      key: normalizeRedditMediaUrl(src),
      candidates: redditImageCandidates(src, getImgSrcset(node)),
      title: formatPostTitle(info.title, info, node.alt),
      sourceUrl: info.sourceUrl,
      meta,
    },
  ];
}

function findRedditMediaTargets(root, options) {
  const targets = [];
  const covered = new Map();
  const anchors = new Set();
  function add(container, read, getImages) {
    if (anchors.has(container)) return;
    anchors.add(container);
    targets.push({
      container,
      variant: "media",
      getImages,
      getMediaItems: (opts) => read(opts ?? options),
    });
  }

  for (const [selector, read, images] of [
    ["shreddit-post", collectShredditMediaItems, collectShredditImages],
    [
      '.thing.link[data-fullname^="t3_"]',
      collectOldRedditMediaItems,
      (post) =>
        Array.from(post.querySelectorAll(".expando img")).filter(
          isEligibleRedditImage,
        ),
    ],
  ]) {
    for (const post of root.querySelectorAll(selector)) {
      try {
        if (post.closest?.(SKIP_MEDIA)) continue;
        const items = read(post, options);
        if (!items.length) continue;
        const video = items[0].type === "video";
        const anchor = postMediaAnchor(post, video);
        add(
          anchor,
          (opts) => read(post, opts),
          () => images(post),
        );
        covered.set(post, {
          video,
          keys: new Set(items.map((item) => item.key)),
        });
      } catch (error) {
        console.warn("[karakeep] could not read Reddit post", error);
      }
    }
  }

  // Also handle standalone images, inline pictures, detached lightboxes and
  // players that have no recognizable post markup. Never save a video poster.
  for (const node of root.querySelectorAll(
    `img, video, ${SHREDDIT_PLAYER_SELECTOR}`,
  )) {
    if (anchors.has(node) || node.closest?.(SKIP_MEDIA)) continue;
    const post = node.closest?.(POST_SELECTOR);
    const group = covered.get(post);
    const image = node.localName === "img";
    if (
      group &&
      (node.closest(MEDIA_SLOT) ||
        node.closest("gallery-carousel") ||
        (!image && group.video))
    )
      continue;
    if (image) {
      if (!isEligibleRedditImage(node)) continue;
      if (
        post &&
        hasShredditVideo(post, post.getAttribute("content-href")) &&
        !node.closest('[slot="text-body"]')
      )
        continue;
      if (group?.keys.has(normalizeRedditMediaUrl(getImgUrl(node)))) continue;
    } else if (
      node.localName === "video" &&
      node.closest(SHREDDIT_PLAYER_SELECTOR)
    ) {
      continue;
    }
    const read = (opts) => looseMediaItems(node, opts);
    if (read(options).length) add(node, read, () => (image ? [node] : []));
  }
  return targets;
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
  inlineEvents: ["load", "loadedmetadata"],
  inlineAttributes: [
    "content-href",
    "post-type",
    "data-url",
    "srcset",
    "data-lazy-src",
    "data-lazy-srcset",
    "data-src",
    "data-srcset",
    "poster",
    "slot",
    "hidden",
    "packaged-media-json",
  ],
  label: "Reddit",
  description:
    "Show a save icon over Reddit media. Photos and galleries use your selected destination. Videos save locally.",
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
    return findRedditMediaTargets(root, options);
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
