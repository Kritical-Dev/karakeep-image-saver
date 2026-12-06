/**
 * Karakeep API calls: asset upload, bookmark creation, lists.
 *
 *   POST {server}/api/assets                              multipart → assetId
 *   POST {server}/api/v1/bookmarks                        JSON asset bookmark
 *   GET  {server}/api/v1/users/me                         connection test
 *   GET  {server}/api/v1/bookmarks?limit=1                connection fallback
 *   GET  {server}/api/v1/lists                            list menu
 *   POST {server}/api/v1/lists                            create list
 *   PUT  {server}/api/v1/lists/{id}/bookmarks/{bookmark}  add to list
 */

import { getConfig } from "./config.js";
import {
  SaveError,
  apiJson,
  apiRequest,
  gmRequest,
  hasGmRequest,
  headerValue,
  httpError,
  parseErrorText,
} from "./http.js";

// Ask for formats Karakeep can store. Some CDNs otherwise negotiate AVIF, which
// the server rejects.
const IMAGE_ACCEPT = "image/jpeg,image/png,image/webp,image/gif";
const SUPPORTED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
]);

function requireConfig(candidate) {
  const config = candidate ?? getConfig();
  if (!config) throw new SaveError("auth", "Not configured");
  return config;
}

/**
 * Headers for requests to the user's Karakeep server only. Never used for
 * third-party image CDN downloads, and reserved headers cannot be overridden
 * by customHeaders.
 */
function apiHeaders(config, extra = {}) {
  return {
    ...config.customHeaders,
    ...extra,
    Authorization: `Bearer ${config.apiKey}`,
  };
}

export async function testConnection(candidate) {
  const config = requireConfig(candidate);

  try {
    const user = await apiJson({
      method: "GET",
      url: `${config.server}/api/v1/users/me`,
      headers: apiHeaders(config),
    });
    return user?.email || user?.name || user?.id || "connected";
  } catch (error) {
    // Keys without `users:read` can still save images. Fall back to the
    // bookmarks endpoint (covered by the required `bookmarks:readwrite` scope).
    if (
      error instanceof SaveError &&
      error.status === 403 &&
      /scope/i.test(error.detail)
    ) {
      await apiJson({
        method: "GET",
        url: `${config.server}/api/v1/bookmarks?limit=1`,
        headers: apiHeaders(config),
      });
      return "connected";
    }
    throw error;
  }
}

export function describeTestError(error) {
  if (error instanceof SaveError) {
    if (error.code === "grant_missing") return error.message;
    if (error.code === "auth") {
      if (error.status === 403 && error.detail) return error.detail;
      return "That API key was rejected.";
    }
    return `${error.message}${error.detail ? `: ${error.detail}` : ""}`;
  }
  console.warn("[karakeep] connection test failed", error);
  return "Couldn't reach the server. Check the URL and your network.";
}

function validateImage(blob, contentType) {
  const type = String(blob.type || contentType || "")
    .split(";")[0]
    .trim()
    .toLowerCase();

  if (type && !SUPPORTED_IMAGE_TYPES.has(type)) {
    throw new SaveError("unsupported", "Unsupported image format", type);
  }
  if (!blob.size) {
    throw new SaveError("network", "The image was empty");
  }
  return { blob, contentType: type };
}

/**
 * Download one copy of an image. Failures are marked retryable, because the
 * caller may have a smaller copy to fall back to.
 */
export async function downloadImage(imageUrl) {
  try {
    return await downloadImageOnce(imageUrl);
  } catch (error) {
    if (error instanceof SaveError && error.code !== "grant_missing") {
      error.retryable = true;
    }
    throw error;
  }
}

async function downloadImageOnce(imageUrl) {
  if (!hasGmRequest()) {
    throw new SaveError(
      "grant_missing",
      "This userscript manager isn't providing GM_xmlhttpRequest. Enable the grant and reload.",
    );
  }

  let response;
  try {
    // Deliberately sends only `Accept` — never `Authorization` or customHeaders.
    response = await gmRequest({
      url: imageUrl,
      headers: { Accept: IMAGE_ACCEPT },
      responseType: "blob",
    });
  } catch (error) {
    console.warn("[karakeep] image download failed", error);
    throw new SaveError("network", "Couldn't download the image");
  }
  if (response.status === 0) {
    throw new SaveError("network", "Couldn't download the image");
  }
  if (response.status < 200 || response.status >= 300) {
    throw new SaveError(
      "network",
      `Couldn't download the image (${response.status})`,
    );
  }

  const headerType = headerValue(response.responseHeaders, "content-type");
  if (response.response instanceof Blob) {
    return validateImage(response.response, headerType);
  }
  if (response.response instanceof ArrayBuffer) {
    return validateImage(
      new Blob([response.response], { type: headerType }),
      headerType,
    );
  }
  throw new SaveError("network", "Unexpected image response");
}

function randomBoundaryToken() {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.getRandomValues === "function"
  ) {
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  return `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 10)}`;
}

/**
 * `GM_xmlhttpRequest` can't take a FormData boundary, so the multipart body is
 * assembled by hand.
 */
export function buildMultipartBody(blob, fileName, contentType) {
  const boundary = `----karakeep${randomBoundaryToken()}`;
  const safeName = String(fileName).replace(/["\\\r\n]/g, "_");
  const rawType = String(contentType || "").trim();
  const safeType = /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i.test(rawType)
    ? rawType
    : "application/octet-stream";
  const head =
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="file"; filename="${safeName}"\r\n` +
    `Content-Type: ${safeType}\r\n\r\n`;
  const tail = `\r\n--${boundary}--\r\n`;

  return {
    body: new Blob([head, blob, tail]),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

export async function uploadAsset(blob, fileName, contentType, candidate) {
  const config = requireConfig(candidate);
  const multipart = buildMultipartBody(blob, fileName, contentType);

  let body;
  try {
    body = await apiJson({
      method: "POST",
      url: `${config.server}/api/assets`,
      headers: apiHeaders(config, { "Content-Type": multipart.contentType }),
      data: multipart.body,
    });
  } catch (error) {
    // A 400 on asset upload usually means the variant format (e.g. AVIF) is
    // unsupported; trying a smaller copy can still succeed.
    if (error instanceof SaveError && error.status === 400) {
      error.retryable = true;
    }
    throw error;
  }

  if (!body?.assetId) {
    throw new SaveError("other", "Upload returned no asset id");
  }
  return body;
}

export async function createBookmark(options, candidate) {
  const config = requireConfig(candidate);

  let body;
  try {
    body = await apiJson({
      method: "POST",
      url: `${config.server}/api/v1/bookmarks`,
      headers: apiHeaders(config, { "Content-Type": "application/json" }),
      data: JSON.stringify({
        type: "asset",
        assetType: "image",
        assetId: options.assetId,
        fileName: options.fileName,
        title: options.title,
        sourceUrl: options.sourceUrl,
        note: options.sourceUrl,
        source: "api",
      }),
    });
  } catch (error) {
    if (error instanceof SaveError && error.status === 400) {
      throw new SaveError(
        "unsupported",
        "This server rejected the image bookmark (asset bookmarks may not be supported)",
        error.detail,
        false,
        400,
      );
    }
    throw error;
  }

  if (!body?.id) {
    throw new SaveError("other", "Bookmark was created without an id");
  }
  return body;
}

/**
 * Lists a bookmark can be added to: manual lists the user can edit. Smart lists
 * are query-driven and reject manual membership.
 */
export async function fetchLists(candidate) {
  const config = requireConfig(candidate);

  let body;
  try {
    body = await apiJson({
      method: "GET",
      url: `${config.server}/api/v1/lists`,
      headers: apiHeaders(config),
    });
  } catch (error) {
    if (error instanceof SaveError && error.status === 404) {
      throw new SaveError(
        "not_found",
        "This Karakeep server doesn't support lists.",
        error.detail,
        false,
        404,
      );
    }
    throw error;
  }

  const lists = Array.isArray(body?.lists) ? body.lists : [];
  return lists
    .filter((list) => list && (list.type ?? "manual") === "manual")
    .filter((list) => {
      // Older Karakeep servers predate shared lists and omit `userRole`.
      const role = list.userRole ?? "owner";
      return role === "owner" || role === "editor";
    })
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

const LISTS_CACHE_TTL_MS = 60_000;
const MAX_LIST_NAME_LENGTH = 100;
let listsCache = null;

export function clearListsCache() {
  listsCache = null;
}

export function normalizeListName(raw) {
  if (typeof raw !== "string") return "";
  return raw.replace(/\s+/g, " ").trim().slice(0, MAX_LIST_NAME_LENGTH).trim();
}

export async function createList(options, candidate) {
  const config = requireConfig(candidate);
  const name = normalizeListName(options?.name);
  if (!name) {
    throw new SaveError("unsupported", "List name cannot be empty");
  }
  const icon =
    typeof options?.icon === "string" && options.icon.trim()
      ? options.icon.trim()
      : "📌";

  const body = await apiJson({
    method: "POST",
    url: `${config.server}/api/v1/lists`,
    headers: apiHeaders(config, { "Content-Type": "application/json" }),
    data: JSON.stringify({
      name,
      icon,
      type: "manual",
    }),
  });

  if (!body?.id) {
    throw new SaveError("other", "List was created without an id");
  }
  return body;
}

/**
 * Find an editable manual Karakeep list matching `rawName` (case-insensitive),
 * or create one with that name if it does not exist yet.
 */
export async function findOrCreateListByName(
  rawName,
  { icon = "📌", forceRefresh = false } = {},
  candidate,
) {
  const config = requireConfig(candidate);
  const name = normalizeListName(rawName);
  if (!name) {
    throw new SaveError("unsupported", "List name cannot be empty");
  }

  const cacheKey = `${config.server}\0${config.apiKey}`;
  const now = Date.now();
  let lists;
  if (
    !forceRefresh &&
    listsCache &&
    listsCache.key === cacheKey &&
    now - listsCache.fetchedAt < LISTS_CACHE_TTL_MS
  ) {
    lists = listsCache.lists;
  } else {
    lists = await fetchLists(config);
    listsCache = { key: cacheKey, fetchedAt: now, lists: [...lists] };
  }

  const targetLower = name.toLowerCase();
  const match = lists.find(
    (list) => normalizeListName(list?.name).toLowerCase() === targetLower,
  );
  if (match) {
    return { list: match, created: false };
  }

  const created = await createList({ name, icon }, config);
  if (listsCache && listsCache.key === cacheKey) {
    listsCache.lists.push(created);
  }
  return { list: created, created: true };
}

export async function addBookmarkToList(listId, bookmarkId, candidate) {
  const config = requireConfig(candidate);

  const { status, text } = await apiRequest({
    method: "PUT",
    url: `${config.server}/api/v1/lists/${encodeURIComponent(listId)}/bookmarks/${encodeURIComponent(bookmarkId)}`,
    headers: apiHeaders(config),
  });
  if (status < 200 || status >= 300) {
    throw httpError(status, parseErrorText(text));
  }
}

/**
 * Attach one or more tag names to an existing bookmark (`POST
 * /api/v1/bookmarks/:id/tags`). Karakeep auto-creates missing tags.
 */
export async function attachTagsToBookmark(bookmarkId, tagNames, candidate) {
  const cleanTags = (tagNames || [])
    .map((name) => String(name || "").trim())
    .filter(Boolean);
  if (cleanTags.length === 0) return;

  const config = requireConfig(candidate);
  const { status, text } = await apiRequest({
    method: "POST",
    url: `${config.server}/api/v1/bookmarks/${encodeURIComponent(bookmarkId)}/tags`,
    headers: apiHeaders(config, { "Content-Type": "application/json" }),
    data: JSON.stringify({
      tags: cleanTags.map((tagName) => ({ tagName, attachedBy: "human" })),
    }),
  });
  if (status < 200 || status >= 300) {
    throw httpError(status, parseErrorText(text));
  }
}
