/**
 * X video & animated GIF extraction (zero page-network monkey-patching):
 * 1. Reads React fiber props (`__reactFiber$` / `__reactProps$`) attached to
 *    the tweet's video player / article DOM node (using `wrappedJSObject` on
 *    Firefox) to find `video_info.variants` or `source.variants` without
 *    modifying any page prototype or breaking X's CSP/Xray sandbox.
 * 2. Falls back to X's public syndication endpoint (`cdn.syndication.twimg.com`)
 *    via `GM_xmlhttpRequest` if React props don't expose the variants.
 */

const MAX_FIBER_HOPS = 80;
const MAX_WALK_DEPTH = 14;
const MAX_VISITED_OBJECTS = 800;
const MAX_ARRAY_LENGTH = 200;
const MAX_HOOK_NODES = 24;

const PRIORITY_KEYS = new Set([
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
  "value",
]);

const SKIP_KEYS = new Set([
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
  "quotedStatus",
]);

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

function isTwimgMp4Url(rawUrl) {
  if (!isTwimgVideoUrl(rawUrl)) return false;
  try {
    return new URL(rawUrl).pathname.toLowerCase().endsWith(".mp4");
  } catch {
    return false;
  }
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

/**
 * Read MP4 variant entries using only indexed property access (no `.map()`,
 * `for..of`, or spread) so Firefox `wrappedJSObject` page-compartment arrays
 * never throw Xray permission errors when called from the userscript sandbox.
 */
function extractMp4VariantRecords(variants) {
  if (!safeIsArray(variants)) return [];
  const len = safeArrayLength(variants);
  const records = [];

  for (let i = 0; i < len; i += 1) {
    let variant;
    try {
      variant = variants[i];
      if (!variant || typeof variant !== "object") continue;
      const rawMime = variant.content_type || variant.type || "";
      const rawUrl = variant.url || variant.src || "";
      const mime =
        typeof rawMime === "string" ? rawMime.trim().toLowerCase() : "";
      const url = typeof rawUrl === "string" ? rawUrl : "";
      const isMp4 = mime
        ? mime.startsWith("video/mp4") && isTwimgVideoUrl(url)
        : isTwimgMp4Url(url);
      if (!isMp4) continue;
      records.push({ url, bitrate: Number(variant.bitrate) || 0 });
    } catch {
      // Skip unreadable cross-compartment entry.
    }
  }

  return records;
}

function rankMp4VariantRecords(records) {
  if (records.length === 0) return [];
  const sorted = [...records].sort((a, b) => b.bitrate - a.bitrate);
  const seen = new Set();
  const urls = [];
  for (const variant of sorted) {
    if (seen.has(variant.url)) continue;
    seen.add(variant.url);
    urls.push(variant.url);
  }
  return urls;
}

/**
 * Filter a `variants` array to MP4 streams on `video.twimg.com`, sorted
 * highest bitrate first. Handles both `{ content_type, bitrate, url }`
 * (GraphQL/syndication) and `{ type, bitrate, src }` (X player props).
 */
export function selectBestMp4Urls(variants) {
  return rankMp4VariantRecords(extractMp4VariantRecords(variants));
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
      value && typeof value === "object" && value.$$typeof != null,
    );
  } catch {
    return true;
  }
}

/**
 * Recursively scan a plain React props object for `variants` arrays or direct
 * `video.twimg.com` `.mp4` URLs, bounded by depth and object budget so it
 * cannot hang or traverse into DOM trees. Uses only indexed reads and plain
 * property lookups so Firefox `wrappedJSObject` objects never throw.
 */
export function extractMp4UrlsFromObject(root) {
  if (!root || typeof root !== "object") return [];
  const visited = new WeakSet();
  const foundVariants = [];
  const directUrls = [];
  let count = 0;

  function inspectKey(node, key, depth) {
    if (SKIP_KEYS.has(key) || count >= MAX_VISITED_OBJECTS) return;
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
    if (
      !node ||
      typeof node !== "object" ||
      depth > MAX_WALK_DEPTH ||
      count >= MAX_VISITED_OBJECTS
    ) {
      return;
    }
    if (isDomOrWindowObject(node)) return;
    if (depth > 0 && isReactElement(node)) return;

    try {
      if (visited.has(node)) return;
      visited.add(node);
    } catch {
      return;
    }
    count += 1;

    if (safeIsArray(node)) {
      const records = extractMp4VariantRecords(node);
      if (records.length > 0) {
        for (const rec of records) foundVariants.push(rec);
        return;
      }
      const len = safeArrayLength(node);
      for (let i = 0; i < len && count < MAX_VISITED_OBJECTS; i += 1) {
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

    // Visit video/media keys before generic keys so large tweet/player objects
    // don't exhaust the visit budget before reaching `video_info.variants`.
    for (const key of keys) {
      if (PRIORITY_KEYS.has(key)) inspectKey(node, key, depth);
    }
    for (const key of keys) {
      if (!PRIORITY_KEYS.has(key)) inspectKey(node, key, depth);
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
  for (
    let i = 0;
    i < MAX_HOOK_NODES && cursor && typeof cursor === "object";
    i += 1
  ) {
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

/**
 * Read-only extraction of MP4 URLs from React's fiber tree attached to a DOM
 * element (e.g. `<video>`, `[data-testid="videoPlayer"]`, or `<article>`).
 * Uses `wrappedJSObject` on Firefox so no page code or prototypes are modified.
 */
export function extractVideosFromReactTree(element) {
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
        // Continue to fiber walk below.
      }
    }

    const fiberKey = keys.find(
      (key) =>
        key.startsWith("__reactFiber$") ||
        key.startsWith("__reactInternalInstance$"),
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
