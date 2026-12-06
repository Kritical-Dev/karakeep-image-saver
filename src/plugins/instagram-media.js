/**
 * Instagram media URL validation, shortcode decoding, and zero-monkey-patch
 * extraction from React fibers (`wrappedJSObject`-safe on Firefox), embedded
 * Relay `<script type="application/json">` payloads, and same-origin
 * `/api/v1/media/<id>/info/` fallback.
 */

const INSTAGRAM_HOST = /^(?:(?:www|m)\.)?instagram\.com$/i;
const FBCDN_MEDIA_HOST =
  /^(?:scontent|video|instagram)(?:[.-][a-z0-9-]+)*\.fbcdn\.net$/i;
const SHORTCODE_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const SHORTCODE_PATTERN = /^[A-Za-z0-9_-]{1,39}$/;
const POST_PATH =
  /^\/(?:([A-Za-z0-9._]+)\/)?(p|reel|reels|tv)\/([A-Za-z0-9_-]+)/;
const STORY_PATH = /^\/stories\/([A-Za-z0-9._]+)(?:\/(\d+))?\/?$/;
const HIGHLIGHT_PATH = /^\/stories\/highlights\/(\d+)/;
const METADATA_INFO_PATH = /^\/api\/v1\/media\/\d+\/info\/$/;

const DEFAULT_IG_APP_ID = "936619743392459";
const INFO_API_TIMEOUT_MS = 15_000;
const MAX_INFO_CACHE = 100;

const MAX_FIBER_HOPS = 80;
const MAX_WALK_DEPTH = 14;
const MAX_VISITED_OBJECTS = 800;
const MAX_ARRAY_LENGTH = 200;
const MAX_HOOK_NODES = 24;
const MAX_SCRIPTS_TO_SCAN = 120;
const MAX_SCRIPT_CHARS = 2_000_000;

const PRIORITY_KEYS = new Set([
  "video_versions",
  "image_versions2",
  "carousel_media",
  "candidates",
  "video_url",
  "display_url",
  "media",
  "items",
  "node",
  "edges",
  "reels_media",
  "post",
  "item",
  "data",
  "props",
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
  "user",
  "owner",
  "caption",
  "comments",
  "likers",
]);

const mediaInfoCache = new Map();
const inFlightInfoRequests = new Map();

export function clearInstagramInfoCache() {
  mediaInfoCache.clear();
  inFlightInfoRequests.clear();
}

export function isInstagramHost(hostname) {
  return typeof hostname === "string" && INSTAGRAM_HOST.test(hostname);
}

/**
 * Only allow same-origin HTTPS Instagram `/api/v1/media/<digits>/info/`
 * metadata lookups with no userinfo.
 */
export function isAllowedInstagramMetadataUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl) return false;
  try {
    const url = new URL(rawUrl);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      isInstagramHost(url.hostname) &&
      METADATA_INFO_PATH.test(url.pathname)
    );
  } catch {
    return false;
  }
}

/**
 * Only allow HTTPS URLs on Instagram's media CDNs (`*.cdninstagram.com`,
 * excluding static assets, and `scontent*`/`video*`/`instagram*` `*.fbcdn.net`
 * edges) with no userinfo. Prevents untrusted DOM/script URLs from steering
 * `GM_xmlhttpRequest` or `GM_download` to arbitrary or private hosts.
 */
export function isInstagramMediaUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl) return false;
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== "https:") return false;
    if (url.username || url.password) return false;
    const host = url.hostname.toLowerCase();
    if (host === "static.cdninstagram.com" || host === "i.cdninstagram.com") {
      return false;
    }
    if (host.endsWith(".cdninstagram.com")) {
      return host.length > ".cdninstagram.com".length;
    }
    return FBCDN_MEDIA_HOST.test(host);
  } catch {
    return false;
  }
}

export function isInstagramVideoUrl(rawUrl) {
  if (!isInstagramMediaUrl(rawUrl)) return false;
  try {
    const pathname = new URL(rawUrl).pathname.toLowerCase();
    return pathname.endsWith(".mp4") || pathname.endsWith(".webm");
  } catch {
    return false;
  }
}

/**
 * Dedupe identity: extract the stable CDN filename stem so rotating regional
 * hosts (`scontent-dfw5-1` vs `scontent-iad3-2`) and expiring query signatures
 * (`oh`, `oe`, `stp`) for the same asset collapse to one key.
 */
export function normalizeInstagramMediaUrl(rawUrl) {
  if (!isInstagramMediaUrl(rawUrl)) return rawUrl;
  try {
    const url = new URL(rawUrl);
    const segments = url.pathname.split("/").filter(Boolean);
    const last = segments.at(-1) || "";
    const dot = last.lastIndexOf(".");
    const stem = dot > 0 ? last.slice(0, dot) : last;
    return stem ? `ig:media/${stem}` : rawUrl;
  } catch {
    return rawUrl;
  }
}

/**
 * Parse a `srcset` attribute into candidate URLs and width/density descriptors.
 */
export function parseInstagramSrcset(srcset) {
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
 * Candidate URLs for one Instagram photo, highest resolution first: widest
 * `srcset` entries, then the displayed `src` (guaranteed to exist).
 */
export function instagramImageCandidates(imageUrl, srcset) {
  const entries = [];
  const seen = new Set();
  const add = (url, rank) => {
    if (!isInstagramMediaUrl(url) || seen.has(url)) return;
    seen.add(url);
    entries.push({ url, rank: rank ?? 0 });
  };

  for (const candidate of parseInstagramSrcset(srcset)) {
    add(candidate.url, candidate.width ?? candidate.density ?? 0);
  }
  add(imageUrl, 0);

  return entries.sort((a, b) => b.rank - a.rank).map((entry) => entry.url);
}

/**
 * Parse an Instagram post, reel, TV, story, or highlight URL on instagram.com.
 */
export function parseInstagramPostUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl) return null;
  try {
    const url = new URL(rawUrl, "https://www.instagram.com");
    if (!isInstagramHost(url.hostname)) return null;

    const highlight = HIGHLIGHT_PATH.exec(url.pathname);
    if (highlight) {
      return {
        kind: "highlight",
        handle: undefined,
        shortcode: undefined,
        mediaId: highlight[1],
        canonicalUrl: `https://www.instagram.com/stories/highlights/${highlight[1]}/`,
      };
    }

    const story = STORY_PATH.exec(url.pathname);
    if (story && story[1].toLowerCase() !== "highlights") {
      const mediaId = story[2] || undefined;
      return {
        kind: "story",
        handle: story[1],
        shortcode: undefined,
        mediaId,
        canonicalUrl: mediaId
          ? `https://www.instagram.com/stories/${story[1]}/${mediaId}/`
          : `https://www.instagram.com/stories/${story[1]}/`,
      };
    }

    const post = POST_PATH.exec(url.pathname);
    if (post) {
      const handle = post[1] || undefined;
      const type = post[2] === "reels" ? "reel" : post[2];
      const shortcode = post[3];
      return {
        kind: type,
        handle,
        shortcode,
        mediaId: shortcodeToMediaId(shortcode) || undefined,
        canonicalUrl: `https://www.instagram.com/${type}/${shortcode}/`,
      };
    }

    return null;
  } catch {
    return null;
  }
}

/**
 * Decode a standard Instagram base64url post/reel shortcode (`<= 11` chars)
 * into its numeric media ID using BigInt. Returns `null` for extended private
 * shortcodes (`> 11` chars) or invalid inputs so we never construct a wrong ID.
 */
export function shortcodeToMediaId(shortcode) {
  if (
    typeof shortcode !== "string" ||
    !shortcode ||
    shortcode.length > 11 ||
    !SHORTCODE_PATTERN.test(shortcode)
  ) {
    return null;
  }
  let id = 0n;
  for (let i = 0; i < shortcode.length; i += 1) {
    const idx = SHORTCODE_ALPHABET.indexOf(shortcode[i]);
    if (idx === -1) return null;
    id = id * 64n + BigInt(idx);
  }
  return id > 0n ? id.toString() : null;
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
 * Extract highest-resolution URLs from an Instagram `video_versions` or
 * `image_versions2.candidates` array using plain indexed reads (Firefox
 * `wrappedJSObject` safe).
 */
function selectBestVersionUrls(versions) {
  if (!safeIsArray(versions)) return [];
  const len = safeArrayLength(versions);
  const records = [];

  for (let i = 0; i < len; i += 1) {
    try {
      const entry = versions[i];
      if (!entry || typeof entry !== "object") continue;
      const url = typeof entry.url === "string" ? entry.url : "";
      if (!isInstagramMediaUrl(url)) continue;
      const width = Number(entry.width) || 0;
      const height = Number(entry.height) || 0;
      const area = width > 0 && height > 0 ? width * height : width || height;
      records.push({ url, area, order: i });
    } catch {
      // Ignore unreadable cross-compartment entry.
    }
  }

  records.sort((a, b) => b.area - a.area || a.order - b.order);
  const seen = new Set();
  const urls = [];
  for (const record of records) {
    if (seen.has(record.url)) continue;
    seen.add(record.url);
    urls.push(record.url);
  }
  return urls;
}

export function selectBestInstagramVideoUrls(videoVersions) {
  return selectBestVersionUrls(videoVersions);
}

export function selectBestInstagramImageUrls(candidates) {
  return selectBestVersionUrls(candidates);
}

/**
 * Extract normalized media item(s) from one Instagram media node (single post,
 * reel, story item, or carousel item). Safe on Firefox `wrappedJSObject`.
 */
export function extractMediaFromInstagramNode(node, mediaIndex) {
  if (!node || typeof node !== "object") return null;

  try {
    const carousel = node.carousel_media;
    if (safeIsArray(carousel)) {
      const len = safeArrayLength(carousel);
      if (len > 0) {
        const idx =
          typeof mediaIndex === "number" && mediaIndex >= 0 && mediaIndex < len
            ? mediaIndex
            : 0;
        const slide = carousel[idx];
        const extracted = extractSingleMediaItem(slide);
        if (extracted) return extracted;
      }
    }
  } catch {
    // Fall through to single-item extraction.
  }

  return extractSingleMediaItem(node);
}

function extractSingleMediaItem(item) {
  if (!item || typeof item !== "object") return null;

  try {
    const videoUrls = selectBestVersionUrls(item.video_versions);
    if (videoUrls.length > 0) {
      return { type: "video", urls: videoUrls };
    }
  } catch {
    // Ignore cross-compartment error.
  }

  try {
    const directVideo = item.video_url;
    if (typeof directVideo === "string" && isInstagramMediaUrl(directVideo)) {
      return { type: "video", urls: [directVideo] };
    }
  } catch {
    // Ignore cross-compartment error.
  }

  try {
    const imageUrls = selectBestVersionUrls(item.image_versions2?.candidates);
    if (imageUrls.length > 0) {
      return { type: "image", urls: imageUrls };
    }
  } catch {
    // Ignore cross-compartment error.
  }

  try {
    const displayUrl = item.display_url;
    if (typeof displayUrl === "string" && isInstagramMediaUrl(displayUrl)) {
      return { type: "image", urls: [displayUrl] };
    }
  } catch {
    // Ignore cross-compartment error.
  }

  return null;
}

/**
 * Extract compact, normalized media descriptor (`{ single, carousel }`) from
 * an Instagram media node so we never retain raw API user/comment payloads.
 */
function normalizeInstagramMediaRecord(node) {
  if (!node || typeof node !== "object") return null;

  const carousel = [];
  try {
    const rawCarousel = node.carousel_media;
    if (safeIsArray(rawCarousel)) {
      const len = safeArrayLength(rawCarousel);
      for (let i = 0; i < len; i += 1) {
        const extracted = extractSingleMediaItem(rawCarousel[i]);
        if (extracted) carousel.push(extracted);
      }
    }
  } catch {
    // Ignore cross-compartment error.
  }

  const single = extractSingleMediaItem(node);
  if (carousel.length === 0 && !single) return null;
  return { single, carousel };
}

function pickFromNormalizedRecord(record, mediaIndex) {
  if (!record) return null;
  if (record.carousel.length > 0) {
    const idx =
      typeof mediaIndex === "number" &&
      mediaIndex >= 0 &&
      mediaIndex < record.carousel.length
        ? mediaIndex
        : 0;
    return record.carousel[idx] || record.single;
  }
  return record.single;
}

function matchesTargetIdentity(node, { shortcode, mediaId, handle }) {
  if (!shortcode && !mediaId && !handle) return true;
  try {
    const code = typeof node.code === "string" ? node.code : "";
    if (shortcode && code && code === shortcode) return true;
    const pk =
      typeof node.pk === "string" || typeof node.pk === "number"
        ? String(node.pk)
        : "";
    const id =
      typeof node.id === "string" || typeof node.id === "number"
        ? String(node.id).split("_")[0]
        : "";
    if (mediaId && (pk === mediaId || id === mediaId)) return true;
    const username =
      typeof node.user?.username === "string"
        ? node.user.username.toLowerCase()
        : "";
    if (handle && !shortcode && !mediaId && username === handle.toLowerCase()) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

function hasAnyIdentity(node) {
  try {
    return Boolean(
      typeof node.code === "string" ||
      typeof node.pk === "string" ||
      typeof node.pk === "number" ||
      typeof node.id === "string" ||
      typeof node.id === "number",
    );
  } catch {
    return false;
  }
}

/**
 * Scan a plain or `wrappedJSObject` object graph for Instagram media matching
 * the optional `{ shortcode, mediaId, handle, mediaIndex, preferType }`.
 */
export function extractInstagramMediaFromObject(
  root,
  {
    shortcode,
    mediaId,
    handle,
    mediaIndex = 0,
    preferType,
    allowUnkeyedFallback = true,
  } = {},
) {
  if (!root || typeof root !== "object") return [];
  const visited = new WeakSet();
  let count = 0;
  let fallbackUrls = [];

  function walk(node, depth) {
    if (
      !node ||
      typeof node !== "object" ||
      depth > MAX_WALK_DEPTH ||
      count >= MAX_VISITED_OBJECTS
    ) {
      return null;
    }
    if (isDomOrWindowObject(node)) return null;
    if (depth > 0 && isReactElement(node)) return null;

    try {
      if (visited.has(node)) return null;
      visited.add(node);
    } catch {
      return null;
    }
    count += 1;

    if (safeIsArray(node)) {
      const len = safeArrayLength(node);
      for (let i = 0; i < len && count < MAX_VISITED_OBJECTS; i += 1) {
        let item;
        try {
          item = node[i];
        } catch {
          continue;
        }
        if (item && typeof item === "object") {
          const hit = walk(item, depth + 1);
          if (hit) return hit;
        }
      }
      return null;
    }

    // Handle story reel container `{ user: { username }, items: [...] }`.
    if (handle && !shortcode && !mediaId) {
      try {
        const username =
          typeof node.user?.username === "string"
            ? node.user.username.toLowerCase()
            : "";
        if (username === handle.toLowerCase() && safeIsArray(node.items)) {
          const len = safeArrayLength(node.items);
          const idx = mediaIndex >= 0 && mediaIndex < len ? mediaIndex : 0;
          const storyItem = extractSingleMediaItem(node.items[idx]);
          if (storyItem && (!preferType || storyItem.type === preferType)) {
            return storyItem.urls;
          }
        }
      } catch {
        // Ignore cross-compartment error.
      }
    }

    const extracted = extractMediaFromInstagramNode(node, mediaIndex);
    if (extracted && (!preferType || extracted.type === preferType)) {
      const identityMatch = matchesTargetIdentity(node, {
        shortcode,
        mediaId,
        handle,
      });
      if (identityMatch) {
        return extracted.urls;
      }
      // Keep an un-keyed match (e.g. a scoped player prop with only
      // `video_versions`) only when unkeyed fallback is permitted.
      if (
        allowUnkeyedFallback &&
        !hasAnyIdentity(node) &&
        fallbackUrls.length === 0
      ) {
        fallbackUrls = extracted.urls;
      }
    }

    let keys;
    try {
      keys = Object.keys(node);
    } catch {
      return null;
    }

    const checkKey = (key) => {
      if (SKIP_KEYS.has(key) || count >= MAX_VISITED_OBJECTS) return null;
      let value;
      try {
        value = node[key];
      } catch {
        return null;
      }
      if (value && typeof value === "object") {
        return walk(value, depth + 1);
      }
      return null;
    };

    for (const key of keys) {
      if (PRIORITY_KEYS.has(key)) {
        const hit = checkKey(key);
        if (hit) return hit;
      }
    }
    for (const key of keys) {
      if (!PRIORITY_KEYS.has(key)) {
        const hit = checkKey(key);
        if (hit) return hit;
      }
    }

    return null;
  }

  return walk(root, 0) || fallbackUrls;
}

function extractFromMemoizedState(state, options) {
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
      const urls = extractInstagramMediaFromObject(value, options);
      if (urls.length > 0) return urls;
    }
    if (!hasHookShape) break;
    cursor = next;
  }
  return [];
}

/**
 * Read-only extraction of Instagram photo/video URLs from React's fiber tree
 * attached to a DOM node (Firefox `wrappedJSObject`-safe).
 */
export function extractInstagramMediaFromReactTree(element, options = {}) {
  if (!element || typeof element !== "object") return [];

  try {
    const raw = element.wrappedJSObject || element;
    const keys = Object.keys(raw);

    const propsKey = keys.find((key) => key.startsWith("__reactProps$"));
    if (propsKey) {
      try {
        const fromProps = extractInstagramMediaFromObject(
          raw[propsKey],
          options,
        );
        if (fromProps.length > 0) return fromProps;
      } catch {
        // Continue to fiber traversal.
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

      const fromMemoized = extractInstagramMediaFromObject(
        memoizedProps,
        options,
      );
      if (fromMemoized.length > 0) return fromMemoized;

      if (pendingProps && pendingProps !== memoizedProps) {
        const fromPending = extractInstagramMediaFromObject(
          pendingProps,
          options,
        );
        if (fromPending.length > 0) return fromPending;
      }

      if (memoizedState && typeof memoizedState === "object") {
        const fromState = extractFromMemoizedState(memoizedState, options);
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

/**
 * Scan embedded Instagram Relay `<script type="application/json">` payloads
 * in `document.scripts` for matching media URLs (read-only, zero network I/O).
 * Requires an explicit identity match (`allowUnkeyedFallback: false`) so
 * page-wide scripts never return an unrelated post's stream.
 */
export function extractInstagramMediaFromScripts(
  scripts,
  { shortcode, mediaId, handle, mediaIndex = 0, preferType } = {},
) {
  if (!scripts || (!shortcode && !mediaId && !handle)) return [];
  const list = Array.from(scripts).slice(0, MAX_SCRIPTS_TO_SCAN);

  for (const script of list) {
    try {
      const type = (script?.getAttribute?.("type") || script?.type || "")
        .trim()
        .toLowerCase();
      if (type && type !== "application/json") continue;
      const raw = script?.textContent || script?.text || "";
      if (!raw || raw.length > MAX_SCRIPT_CHARS) continue;
      const matchesHint =
        (shortcode && raw.includes(`"${shortcode}"`)) ||
        (mediaId && raw.includes(mediaId)) ||
        (handle && !shortcode && !mediaId && raw.includes(`"${handle}"`));
      if (!matchesHint) continue;
      if (
        !raw.includes("video_versions") &&
        !raw.includes("image_versions2") &&
        !raw.includes("video_url") &&
        !raw.includes("carousel_media")
      ) {
        continue;
      }
      const parsed = JSON.parse(raw);
      const urls = extractInstagramMediaFromObject(parsed, {
        shortcode,
        mediaId,
        handle,
        mediaIndex,
        preferType,
        allowUnkeyedFallback: false,
      });
      if (urls.length > 0) return urls;
    } catch {
      // Skip non-JSON or unrelated scripts.
    }
  }

  return [];
}

/** Extract Instagram Web's `X-IG-App-ID` from page `<script>` tags if present. */
export function extractAppIdFromScripts(scripts) {
  if (!scripts) return DEFAULT_IG_APP_ID;
  const list = Array.from(scripts).slice(0, MAX_SCRIPTS_TO_SCAN);
  for (const script of list) {
    const raw = script?.textContent || script?.text || "";
    if (!raw || raw.length > MAX_SCRIPT_CHARS) continue;
    const match = /"X-IG-App-ID"\s*:\s*"(\d+)"/.exec(raw);
    if (match) return match[1];
  }
  return DEFAULT_IG_APP_ID;
}

/**
 * Same-origin fallback to Instagram's `/api/v1/media/<mediaId>/info/` endpoint
 * using the browser's own same-origin session (never sends Karakeep credentials
 * and never leaves `instagram.com`). Deduplicates in-flight requests, caches
 * only minimal normalized media descriptors (max 100 entries), and enforces a
 * 15-second timeout.
 */
export async function fetchInstagramMediaInfo(
  mediaId,
  {
    mediaIndex = 0,
    preferType,
    fetchImpl = typeof fetch === "function" ? fetch : null,
    origin = typeof location !== "undefined" ? location.origin : "",
    scripts = typeof document !== "undefined" ? document.scripts : [],
  } = {},
) {
  if (typeof mediaId !== "string" || !/^\d+$/.test(mediaId)) return [];
  if (!fetchImpl) return [];

  let requestUrl;
  try {
    const parsedOrigin = new URL(origin);
    requestUrl = `${parsedOrigin.origin}/api/v1/media/${encodeURIComponent(mediaId)}/info/`;
  } catch {
    return [];
  }
  if (!isAllowedInstagramMetadataUrl(requestUrl)) return [];

  let record = mediaInfoCache.get(mediaId);
  if (!record) {
    let pending = inFlightInfoRequests.get(mediaId);
    if (!pending) {
      const appId = extractAppIdFromScripts(scripts);
      pending = (async () => {
        const controller =
          typeof AbortController === "function" ? new AbortController() : null;
        const timer =
          controller && typeof setTimeout === "function"
            ? setTimeout(() => controller.abort(), INFO_API_TIMEOUT_MS)
            : undefined;

        try {
          const response = await fetchImpl(requestUrl, {
            method: "GET",
            credentials: "same-origin",
            headers: {
              Accept: "application/json",
              "X-IG-App-ID": appId,
              "X-Requested-With": "XMLHttpRequest",
            },
            signal: controller?.signal,
          });
          if (!response?.ok) return null;
          const payload = await response.json();
          const rawItem = Array.isArray(payload?.items)
            ? payload.items[0]
            : null;
          const normalized = normalizeInstagramMediaRecord(rawItem);
          if (!normalized) return null;

          mediaInfoCache.delete(mediaId);
          mediaInfoCache.set(mediaId, normalized);
          if (mediaInfoCache.size > MAX_INFO_CACHE) {
            const oldestKey = mediaInfoCache.keys().next().value;
            mediaInfoCache.delete(oldestKey);
          }
          return normalized;
        } catch {
          return null;
        } finally {
          if (timer !== undefined && typeof clearTimeout === "function") {
            clearTimeout(timer);
          }
          inFlightInfoRequests.delete(mediaId);
        }
      })();
      inFlightInfoRequests.set(mediaId, pending);
    }
    record = await pending;
  }

  const extracted = pickFromNormalizedRecord(record, mediaIndex);
  if (!extracted) return [];
  if (preferType && extracted.type !== preferType) return [];
  return extracted.urls;
}
