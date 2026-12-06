/**
 * Reddit media URL validation, preview-to-original upgrading, packaged MP4
 * extraction, and same-origin post JSON fallback (`/comments/<id>/.json`).
 *
 * Strictly scoped to Reddit-hosted media (`i.redd.it`, `preview.redd.it`,
 * `v.redd.it`, `packaged-media.redd.it`) — zero prototype monkey-patching and
 * zero external binary dependencies.
 */

const REDDIT_HOST = /^(?:(?:www|old|new|sh|np|m)\.)?reddit\.com$/i;
const REDGIFS_MEDIA_HOST = /^(?:media|files|thumbs\d*)\.redgifs\.com$/i;
const ALLOWED_MEDIA_HOSTS = new Set([
  "i.redd.it",
  "preview.redd.it",
  "v.redd.it",
  "packaged-media.redd.it",
]);

const COMMENTS_PATH =
  /^\/(?:r\/([A-Za-z0-9_]+)\/|u(?:ser)?\/([A-Za-z0-9_-]+)\/)?comments\/([a-z0-9]+)/i;
const METADATA_JSON_PATH = /^\/comments\/[a-z0-9]+\/\.json$/i;
const REDGIFS_GIF_API_PATH = /^\/v2\/gifs\/[a-z0-9]+$/i;
const REDGIFS_ID_PATTERN = /^[a-z0-9]+$/i;
const SIMPLE_MEDIA_FILENAME = /^\/([A-Za-z0-9_-]+\.(?:jpe?g|png|gif|webp))$/i;

const POST_API_TIMEOUT_MS = 15_000;
const MAX_POST_CACHE = 100;
const REDGIFS_TOKEN_TTL_MS = 20 * 60_000;
const REDGIFS_MEDIA_TTL_MS = 10 * 60_000;

const postMediaCache = new Map();
const inFlightPostRequests = new Map();
const redgifsMediaCache = new Map();
let cachedRedgifsToken = null;
let inFlightRedgifsToken = null;

export function clearRedditPostCache() {
  postMediaCache.clear();
  inFlightPostRequests.clear();
  redgifsMediaCache.clear();
  cachedRedgifsToken = null;
  inFlightRedgifsToken = null;
}

export function isRedditHost(hostname) {
  return typeof hostname === "string" && REDDIT_HOST.test(hostname);
}

export function isRedgifsVideoUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl) return false;
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== "https:") return false;
    if (url.username || url.password) return false;
    if (!REDGIFS_MEDIA_HOST.test(url.hostname)) return false;
    const pathname = url.pathname.toLowerCase();
    return pathname.endsWith(".mp4") || pathname.endsWith(".webm");
  } catch {
    return false;
  }
}

/**
 * Only allow HTTPS URLs on Reddit's own media CDN hosts (and RedGIFs MP4 CDN
 * hosts for embedded RedGIFs posts) with no userinfo. Excludes subreddit icons
 * (`styles.redditmedia.com`), static assets (`www.redditstatic.com`), and
 * third-party/external-preview hosts.
 */
export function isRedditMediaUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl) return false;
  if (isRedgifsVideoUrl(rawUrl)) return true;
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== "https:") return false;
    if (url.username || url.password) return false;
    return ALLOWED_MEDIA_HOSTS.has(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function isRedditVideoUrl(rawUrl) {
  if (isRedgifsVideoUrl(rawUrl)) return true;
  if (!isRedditMediaUrl(rawUrl)) return false;
  try {
    const url = new URL(rawUrl);
    const host = url.hostname.toLowerCase();
    const pathname = url.pathname.toLowerCase();
    if (pathname.endsWith(".m3u8") || pathname.endsWith(".mpd")) return false;
    if (host === "v.redd.it" || host === "packaged-media.redd.it") {
      return pathname.endsWith(".mp4") || pathname.includes("/m2-res_");
    }
    // Animated GIFs served as MP4 on preview.redd.it (`?format=mp4`).
    const format = (url.searchParams.get("format") || "").toLowerCase();
    return pathname.endsWith(".mp4") || format === "mp4";
  } catch {
    return false;
  }
}

/**
 * Only allow HTTPS metadata lookups to:
 * - same-origin Reddit `/comments/<id>/.json`
 * - RedGIFs v2 guest auth (`/v2/auth/temporary`) and gif metadata (`/v2/gifs/<id>`)
 */
export function isAllowedRedditMetadataUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl) return false;
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== "https:" || url.username || url.password) {
      return false;
    }
    const host = url.hostname.toLowerCase();
    if (isRedditHost(host)) {
      return METADATA_JSON_PATH.test(url.pathname);
    }
    if (host === "api.redgifs.com") {
      return (
        url.pathname === "/v2/auth/temporary" ||
        REDGIFS_GIF_API_PATH.test(url.pathname)
      );
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Extract a RedGIFs alphanumeric media ID from a watch/embed URL or oEmbed HTML
 * snippet (e.g. `https://www.redgifs.com/watch/<id>` or `/ifr/<id>`).
 */
export function extractRedgifsId(raw) {
  if (typeof raw !== "string" || !raw) return null;
  const match =
    /https?:\/\/(?:[a-z0-9-]+\.)?redgifs\.com\/(?:watch|ifr)\/([a-z0-9]+)/i.exec(
      raw,
    );
  if (!match) return null;
  const id = match[1].toLowerCase();
  return REDGIFS_ID_PATTERN.test(id) ? id : null;
}

/**
 * Extract direct HD/SD MP4 URLs from a RedGIFs v2 `/v2/gifs/<id>` response
 * payload, strictly validated against `isRedgifsVideoUrl`.
 */
export function extractRedgifsMp4Urls(payload) {
  const urlsObj = payload?.gif?.urls;
  if (!urlsObj || typeof urlsObj !== "object") return [];
  const urls = [];
  const seen = new Set();
  for (const key of ["hd", "sd"]) {
    const candidate = urlsObj[key];
    if (
      typeof candidate === "string" &&
      isRedgifsVideoUrl(candidate) &&
      !seen.has(candidate)
    ) {
      seen.add(candidate);
      urls.push(candidate);
    }
  }
  return urls;
}

async function getRedgifsGuestToken(fetchJson, { forceRefresh = false } = {}) {
  const now = Date.now();
  if (
    !forceRefresh &&
    cachedRedgifsToken &&
    now < cachedRedgifsToken.expiresAt
  ) {
    return cachedRedgifsToken.value;
  }
  if (!forceRefresh && inFlightRedgifsToken) {
    return inFlightRedgifsToken;
  }

  const pending = (async () => {
    const data = await fetchJson("https://api.redgifs.com/v2/auth/temporary", {
      headers: { Accept: "application/json" },
    });
    const token = typeof data?.token === "string" ? data.token.trim() : "";
    if (!token) {
      throw new Error("Missing RedGIFs temporary token");
    }
    cachedRedgifsToken = {
      value: token,
      expiresAt: Date.now() + REDGIFS_TOKEN_TTL_MS,
    };
    return token;
  })();

  inFlightRedgifsToken = pending;
  try {
    return await pending;
  } finally {
    if (inFlightRedgifsToken === pending) {
      inFlightRedgifsToken = null;
    }
  }
}

/**
 * Resolve direct HD/SD MP4 URLs for a RedGIFs ID via the RedGIFs v2 API
 * (`GET /v2/auth/temporary` -> `GET /v2/gifs/<id>`), using the core's
 * allowlisted `fetchJson` (`GM_xmlhttpRequest`, `anonymous: true`).
 * Automatically refreshes the guest token once on HTTP 401.
 */
export async function fetchRedgifsMp4Urls(rawId, fetchJson) {
  if (typeof rawId !== "string" || typeof fetchJson !== "function") return [];
  const id = rawId.trim().toLowerCase();
  if (!REDGIFS_ID_PATTERN.test(id)) return [];

  const cached = redgifsMediaCache.get(id);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.urls;
  }

  const gifUrl = `https://api.redgifs.com/v2/gifs/${encodeURIComponent(id)}`;
  const queryWithToken = async (token) =>
    fetchJson(gifUrl, {
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
      },
    });

  let payload;
  try {
    const token = await getRedgifsGuestToken(fetchJson);
    payload = await queryWithToken(token);
  } catch (error) {
    if (error?.status === 401 || error?.status === 403) {
      const freshToken = await getRedgifsGuestToken(fetchJson, {
        forceRefresh: true,
      });
      payload = await queryWithToken(freshToken);
    } else {
      throw error;
    }
  }

  const urls = extractRedgifsMp4Urls(payload);
  if (urls.length > 0) {
    redgifsMediaCache.delete(id);
    redgifsMediaCache.set(id, {
      urls,
      expiresAt: Date.now() + REDGIFS_MEDIA_TTL_MS,
    });
    if (redgifsMediaCache.size > MAX_POST_CACHE) {
      const oldest = redgifsMediaCache.keys().next().value;
      redgifsMediaCache.delete(oldest);
    }
  }
  return urls;
}

/**
 * Dedupe identity: normalize `i.redd.it/<file>` and `preview.redd.it/<file>?...`
 * to a single `reddit:media/<stem>` key so preview, resized srcset, and
 * full-resolution copies share one saved entry.
 */
export function normalizeRedditMediaUrl(rawUrl) {
  if (!isRedditMediaUrl(rawUrl)) return rawUrl;
  try {
    const url = new URL(rawUrl);
    const host = url.hostname.toLowerCase();
    const segments = url.pathname.split("/").filter(Boolean);
    if (host === "v.redd.it" && segments[0]) {
      return `reddit:video/${segments[0]}`;
    }
    const last = segments.at(-1) || "";
    const dot = last.lastIndexOf(".");
    const rawStem = dot > 0 ? last.slice(0, dot) : last;
    if (!rawStem) return rawUrl;
    const v0Match = /-v0-([A-Za-z0-9]+)$/i.exec(rawStem);
    const stem = v0Match ? v0Match[1] : rawStem;
    return isRedditVideoUrl(rawUrl)
      ? `reddit:video/${stem}`
      : `reddit:media/${stem}`;
  } catch {
    return rawUrl;
  }
}

/**
 * Derive an uncompressed `https://i.redd.it/<file>` upgrade candidate from a
 * `preview.redd.it` URL when its pathname is a standard Reddit media filename
 * (excluding `-` prefixed award/gallery preview hashes that only exist on
 * `preview.redd.it`, which still fall back cleanly via the save ladder).
 */
export function upgradePreviewToIReddIt(rawUrl) {
  if (!isRedditMediaUrl(rawUrl)) return undefined;
  try {
    const url = new URL(rawUrl);
    if (url.hostname.toLowerCase() !== "preview.redd.it") return undefined;
    // Do not rewrite video/mp4 previews to i.redd.it.
    if ((url.searchParams.get("format") || "").toLowerCase() === "mp4") {
      return undefined;
    }
    const match = SIMPLE_MEDIA_FILENAME.exec(url.pathname);
    if (!match) return undefined;
    const filename = match[1];
    // Gallery preview paths look like `<slug>-v0-<id>.jpg` where the i.redd.it
    // original is `<id>.jpg` (last hyphen-delimited segment).
    const v0Match = /-v0-([A-Za-z0-9]+\.(?:jpe?g|png|gif|webp))$/i.exec(
      filename,
    );
    const targetName = v0Match ? v0Match[1] : filename;
    return `https://i.redd.it/${targetName}`;
  } catch {
    return undefined;
  }
}

/** Parse a `srcset` / `data-lazy-srcset` attribute into ranked candidates. */
export function parseRedditSrcset(srcset) {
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
 * Candidate URLs for one Reddit photo, best quality first:
 * 1. Explicit full-res `i.redd.it` URL (or upgraded from `preview.redd.it`)
 * 2. Widest `srcset` / `data-lazy-srcset` entries on allowed Reddit CDNs
 * 3. Displayed `src` / `data-lazy-src` (guaranteed fallback)
 */
export function redditImageCandidates(imageUrl, srcset, extraUrls = []) {
  const entries = [];
  const seen = new Set();
  const add = (url, rank) => {
    if (!isRedditMediaUrl(url) || isRedditVideoUrl(url) || seen.has(url)) {
      return;
    }
    seen.add(url);
    entries.push({ url, rank: rank ?? 0 });
  };

  for (const extra of extraUrls) {
    if (!isRedditMediaUrl(extra)) continue;
    const host = new URL(extra).hostname.toLowerCase();
    add(extra, host === "i.redd.it" ? Number.POSITIVE_INFINITY : 10_000);
    const upgraded = upgradePreviewToIReddIt(extra);
    if (upgraded) add(upgraded, Number.POSITIVE_INFINITY);
  }

  const upgradedFromMain = upgradePreviewToIReddIt(imageUrl);
  if (upgradedFromMain) {
    add(upgradedFromMain, Number.POSITIVE_INFINITY);
  }

  for (const candidate of parseRedditSrcset(srcset)) {
    const upgraded = upgradePreviewToIReddIt(candidate.url);
    if (upgraded) add(upgraded, Number.POSITIVE_INFINITY);
    add(candidate.url, candidate.width ?? candidate.density ?? 0);
  }

  if (isRedditMediaUrl(imageUrl)) {
    const host = new URL(imageUrl).hostname.toLowerCase();
    add(imageUrl, host === "i.redd.it" ? Number.POSITIVE_INFINITY : 0);
  }

  return entries.sort((a, b) => b.rank - a.rank).map((entry) => entry.url);
}

/**
 * Parse a Reddit post permalink (`/r/<sub>/comments/<id>/...`,
 * `/user/<name>/comments/<id>/...`, or `/comments/<id>/...`).
 */
export function parseRedditPostUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl) return null;
  try {
    const url = new URL(rawUrl, "https://www.reddit.com");
    if (!isRedditHost(url.hostname)) return null;
    const match = COMMENTS_PATH.exec(url.pathname);
    if (!match) return null;
    const subreddit = match[1] || undefined;
    const user = match[2] || undefined;
    const postId = match[3].toLowerCase();
    const canonicalUrl = subreddit
      ? `https://www.reddit.com/r/${subreddit}/comments/${postId}/`
      : user
        ? `https://www.reddit.com/user/${user}/comments/${postId}/`
        : `https://www.reddit.com/comments/${postId}/`;
    return {
      postId,
      subreddit,
      user,
      canonicalUrl,
    };
  } catch {
    return null;
  }
}

/**
 * Extract highest-resolution muxed MP4 URLs from Shreddit's
 * `packaged-media-json` attribute (`playbackMp4s.permutations`).
 */
export function extractPackagedMp4Urls(rawJson) {
  if (typeof rawJson !== "string" || !rawJson) return [];
  let parsed;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return [];
  }

  const permutations = parsed?.playbackMp4s?.permutations;
  if (!Array.isArray(permutations)) return [];

  const records = [];
  for (let i = 0; i < permutations.length; i += 1) {
    const source = permutations[i]?.source;
    const url = typeof source?.url === "string" ? source.url : "";
    if (!isRedditVideoUrl(url)) continue;
    const width = Number(source?.dimensions?.width) || 0;
    const height = Number(source?.dimensions?.height) || 0;
    records.push({ url, area: width * height, order: i });
  }

  records.sort((a, b) => b.area - a.area || a.order - b.order);
  const seen = new Set();
  const urls = [];
  for (const rec of records) {
    if (seen.has(rec.url)) continue;
    seen.add(rec.url);
    urls.push(rec.url);
  }
  return urls;
}

/**
 * Extract normalized media descriptors from a Reddit `/comments/<id>/.json`
 * post payload (following `crosspost_parent_list[0]` when present).
 */
export function extractMediaFromRedditPostJson(postData) {
  if (!postData || typeof postData !== "object") return null;

  // Crossposts wrap the actual media on the original parent post.
  const source =
    Array.isArray(postData.crosspost_parent_list) &&
    postData.crosspost_parent_list[0] &&
    typeof postData.crosspost_parent_list[0] === "object"
      ? postData.crosspost_parent_list[0]
      : postData;

  const videoUrls = [];
  const addVideo = (raw) => {
    if (typeof raw !== "string" || !raw) return;
    const unescaped = raw.replace(/&amp;/g, "&");
    if (isRedditVideoUrl(unescaped) && !videoUrls.includes(unescaped)) {
      videoUrls.push(unescaped);
    }
  };

  const redditVideo =
    source.secure_media?.reddit_video || source.media?.reddit_video;
  addVideo(redditVideo?.fallback_url);
  addVideo(source.preview?.reddit_video_preview?.fallback_url);
  if (videoUrls.length > 0) {
    return { type: "video", urls: videoUrls };
  }

  // RedGIFs embedded or linked posts.
  const oembedHtml =
    source.secure_media?.oembed?.html || source.media?.oembed?.html || "";
  const oembedProvider =
    source.secure_media?.oembed?.provider_name ||
    source.media?.oembed?.provider_name ||
    "";
  const domainLower = String(source.domain || "").toLowerCase();
  if (
    domainLower === "redgifs.com" ||
    domainLower.endsWith(".redgifs.com") ||
    oembedProvider === "RedGIFs"
  ) {
    const redgifsId =
      extractRedgifsId(oembedHtml) ||
      extractRedgifsId(source.url_overridden_by_dest || source.url || "");
    if (redgifsId) {
      return { type: "redgifs", redgifsId };
    }
  }

  if (
    source.is_gallery &&
    source.media_metadata &&
    Array.isArray(source.gallery_data?.items)
  ) {
    const items = [];
    for (const entry of source.gallery_data.items) {
      const meta = source.media_metadata?.[entry?.media_id]?.s;
      const rawUrl = meta?.u || meta?.gif || "";
      if (!rawUrl) continue;
      const unescaped = String(rawUrl).replace(/&amp;/g, "&");
      const candidates = redditImageCandidates(unescaped);
      if (candidates.length > 0) {
        items.push({
          mediaId: String(entry.media_id),
          candidates,
        });
      }
    }
    if (items.length > 0) {
      return { type: "gallery", items };
    }
  }

  const directUrl =
    typeof source.url_overridden_by_dest === "string"
      ? source.url_overridden_by_dest
      : typeof source.url === "string"
        ? source.url
        : "";
  if (directUrl) {
    const unescaped = directUrl.replace(/&amp;/g, "&");
    if (isRedditVideoUrl(unescaped)) {
      return { type: "video", urls: [unescaped] };
    }
    const imageCandidates = redditImageCandidates(unescaped);
    if (imageCandidates.length > 0) {
      return { type: "image", urls: imageCandidates };
    }
  }

  return null;
}

/**
 * Same-origin fallback to Reddit's `/comments/<postId>/.json?raw_json=1`
 * endpoint (never sends Karakeep credentials and never leaves `reddit.com`).
 * Deduplicates in-flight calls, caches minimal normalized media records (max
 * 100 entries), and enforces a 15-second timeout.
 */
export async function fetchRedditPostMedia(
  postId,
  {
    fetchImpl = typeof fetch === "function" ? fetch : null,
    origin = typeof location !== "undefined" ? location.origin : "",
  } = {},
) {
  if (typeof postId !== "string" || !fetchImpl) return null;

  const cleanId = postId.trim().replace(/^t3_/i, "").toLowerCase();
  if (!/^[a-z0-9]+$/.test(cleanId)) return null;

  let requestUrl;
  try {
    const parsedOrigin = new URL(origin);
    requestUrl = `${parsedOrigin.origin}/comments/${encodeURIComponent(cleanId)}/.json?raw_json=1`;
  } catch {
    return null;
  }
  if (!isAllowedRedditMetadataUrl(requestUrl)) return null;

  if (postMediaCache.has(cleanId)) {
    return postMediaCache.get(cleanId);
  }

  let pending = inFlightPostRequests.get(cleanId);
  if (!pending) {
    pending = (async () => {
      const controller =
        typeof AbortController === "function" ? new AbortController() : null;
      const timer =
        controller && typeof setTimeout === "function"
          ? setTimeout(() => controller.abort(), POST_API_TIMEOUT_MS)
          : undefined;

      try {
        const response = await fetchImpl(requestUrl, {
          method: "GET",
          credentials: "same-origin",
          headers: { Accept: "application/json" },
          signal: controller?.signal,
        });
        const contentType = response?.headers?.get?.("content-type") || "";
        if (!response?.ok || (contentType && !contentType.includes("json"))) {
          return null;
        }
        const json = await response.json();
        const postData = json?.[0]?.data?.children?.[0]?.data;
        const normalized = extractMediaFromRedditPostJson(postData);
        if (!normalized) return null;

        postMediaCache.delete(cleanId);
        postMediaCache.set(cleanId, normalized);
        if (postMediaCache.size > MAX_POST_CACHE) {
          const oldest = postMediaCache.keys().next().value;
          postMediaCache.delete(oldest);
        }
        return normalized;
      } catch {
        return null;
      } finally {
        if (timer !== undefined && typeof clearTimeout === "function") {
          clearTimeout(timer);
        }
        inFlightPostRequests.delete(cleanId);
      }
    })();
    inFlightPostRequests.set(cleanId, pending);
  }

  return pending;
}
