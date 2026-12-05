/**
 * X video & animated GIF extraction (zero page-network monkey-patching):
 * 1. Reads React fiber props (`__reactFiber$` / `__reactProps$`) attached to
 *    the tweet's video player / article DOM node (using `wrappedJSObject` on
 *    Firefox) to find `video_info.variants` or `source.variants` without
 *    modifying any page prototype or breaking X's CSP/Xray sandbox.
 * 2. Falls back to X's public syndication endpoint (`cdn.syndication.twimg.com`)
 *    via `GM_xmlhttpRequest` if React props don't expose the variants.
 */

const MAX_FIBER_HOPS = 25;
const MAX_WALK_DEPTH = 10;
const MAX_VISITED_OBJECTS = 300;

/**
 * Only allow HTTPS URLs on `video.twimg.com` with no userinfo.
 */
export function isTwimgVideoUrl(rawUrl) {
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

/**
 * Filter a `variants` array to MP4 streams on `video.twimg.com`, sorted
 * highest bitrate first. Handles both `{ content_type, bitrate, url }`
 * (GraphQL/syndication) and `{ type, bitrate, src }` (X player props).
 */
export function selectBestMp4Urls(variants) {
  if (!Array.isArray(variants)) return [];
  const mp4s = variants
    .map((variant) => {
      try {
        if (!variant || typeof variant !== "object") return null;
        const mime = variant.content_type || variant.type || "";
        const url = variant.url || variant.src || "";
        if (mime !== "video/mp4" || !isTwimgVideoUrl(url)) return null;
        return { url, bitrate: Number(variant.bitrate) || 0 };
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => b.bitrate - a.bitrate);

  const seen = new Set();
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

/**
 * Recursively scan a plain React props object for `variants` arrays or direct
 * `video.twimg.com` `.mp4` URLs, bounded by depth and object budget so it
 * cannot hang or traverse into DOM trees.
 */
export function extractMp4UrlsFromObject(root) {
  if (!root || typeof root !== "object") return [];
  const visited = new WeakSet();
  const foundVariants = [];
  const directUrls = [];
  let count = 0;

  function walk(node, depth) {
    if (
      !node ||
      typeof node !== "object" ||
      depth > MAX_WALK_DEPTH ||
      count >= MAX_VISITED_OBJECTS
    ) {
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
      // Skip React internals and private fiber pointers when scanning props.
      if (
        key === "children" ||
        key === "_owner" ||
        key === "stateNode" ||
        key === "return" ||
        key === "alternate"
      ) {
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

/**
 * Read-only extraction of MP4 URLs from React's fiber tree attached to a DOM
 * element (e.g. `<video>`, `[data-testid="videoPlayer"]`, or `<article>`).
 * Uses `wrappedJSObject` on Firefox so no page code or prototypes are modified.
 */
export function extractVideosFromReactTree(element) {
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
    (key) => key.startsWith("__reactFiber$") || key.startsWith("__reactProps$"),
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
  const seenKeys = new Set();

  for (let i = 0; i < mediaList.length; i += 1) {
    const media = mediaList[i];
    if (!media || typeof media !== "object") continue;
    const urls = selectBestMp4Urls(media.video_info?.variants);
    if (urls.length === 0) continue;

    const mediaId =
      media.id_str ||
      (typeof media.media_key === "string" ? media.media_key : "") ||
      `${tweetId}_${i}`;
    const mediaKey = `x:video/${mediaId}`;
    if (seenKeys.has(mediaKey)) continue;
    seenKeys.add(mediaKey);
    results.push({ mediaKey, urls });
  }

  return results;
}

/**
 * Compute X's syndication token for a numeric tweet ID and return the
 * `cdn.syndication.twimg.com/tweet-result` lookup URL.
 */
export function buildSyndicationUrl(tweetId) {
  if (typeof tweetId !== "string" || !/^\d+$/.test(tweetId)) return null;
  const token = ((Number(tweetId) / 1e15) * Math.PI)
    .toString(36)
    .replace(/(0+|\.)/g, "");
  return `https://cdn.syndication.twimg.com/tweet-result?id=${encodeURIComponent(tweetId)}&lang=en&token=${encodeURIComponent(token)}`;
}

export function extractVideosFromSyndicationPayload(payload, tweetId) {
  if (!payload || typeof payload !== "object") return [];

  const fromDetails = collectMediaVideos(payload.mediaDetails, tweetId);
  if (fromDetails.length > 0) return fromDetails;

  const topUrls = selectBestMp4Urls(payload.video?.variants);
  if (topUrls.length > 0) {
    return [{ mediaKey: `x:video/${tweetId}`, urls: topUrls }];
  }

  return [];
}
