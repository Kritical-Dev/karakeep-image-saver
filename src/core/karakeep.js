/**
 * Karakeep API calls: asset upload, bookmark creation, lists.
 *
 *   POST {server}/api/assets                              multipart → assetId
 *   POST {server}/api/v1/bookmarks                        JSON asset bookmark
 *   GET  {server}/api/v1/users/me                         connection test
 *   GET  {server}/api/v1/lists                            list menu
 *   PUT  {server}/api/v1/lists/{id}/bookmarks/{bookmark}  add to list
 */

import { getConfig } from "./config.js";
import {
  FETCH_TIMEOUT_MS,
  SaveError,
  apiJson,
  apiRequest,
  gmRequest,
  hasGmRequest,
  headerValue,
  httpError,
  parseErrorText,
  timeoutSignal,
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

export async function testConnection() {
  const config = getConfig();
  if (!config) throw new SaveError("auth", "Not configured");

  const user = await apiJson({
    method: "GET",
    url: `${config.server}/api/v1/users/me`,
    headers: { Authorization: `Bearer ${config.apiKey}` },
  });
  return user?.email || user?.name || user?.id || "connected";
}

export function describeTestError(error) {
  if (error instanceof SaveError) {
    if (error.code === "auth") return "That API key was rejected.";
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
    if (error instanceof SaveError) {
      error.retryable = true;
    }
    throw error;
  }
}

async function downloadImageOnce(imageUrl) {
  if (hasGmRequest()) {
    let response;
    try {
      response = await gmRequest({
        url: imageUrl,
        headers: { Accept: IMAGE_ACCEPT },
        responseType: "blob",
      });
    } catch (error) {
      console.warn("[karakeep] image download failed", error);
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

  let response;
  try {
    response = await fetch(imageUrl, {
      headers: { Accept: IMAGE_ACCEPT },
      credentials: "omit",
      signal: timeoutSignal(FETCH_TIMEOUT_MS),
    });
  } catch (error) {
    console.warn("[karakeep] image download failed", error);
    throw new SaveError("network", "Couldn't download the image");
  }
  if (!response.ok) {
    throw new SaveError(
      "network",
      `Couldn't download the image (${response.status})`,
    );
  }
  return validateImage(
    await response.blob(),
    response.headers.get("content-type") || "",
  );
}

/**
 * `GM_xmlhttpRequest` can't take a FormData boundary, so the multipart body is
 * assembled by hand.
 */
function buildMultipartBody(blob, fileName, contentType) {
  const boundary = `----karakeep${Date.now().toString(16)}${Math.random()
    .toString(16)
    .slice(2, 10)}`;
  const safeName = fileName.replace(/["\r\n]/g, "_");
  const head =
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="file"; filename="${safeName}"\r\n` +
    `Content-Type: ${contentType || "application/octet-stream"}\r\n\r\n`;
  const tail = `\r\n--${boundary}--\r\n`;

  return {
    body: new Blob([head, blob, tail]),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

export async function uploadAsset(blob, fileName, contentType) {
  const config = getConfig();
  const multipart = buildMultipartBody(blob, fileName, contentType);

  const body = await apiJson({
    method: "POST",
    url: `${config.server}/api/assets`,
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": multipart.contentType,
    },
    data: multipart.body,
  });
  if (!body?.assetId) {
    throw new SaveError("other", "Upload returned no asset id");
  }
  return body;
}

export async function createBookmark(options) {
  const config = getConfig();

  const body = await apiJson({
    method: "POST",
    url: `${config.server}/api/v1/bookmarks`,
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json",
    },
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
  if (!body?.id) {
    throw new SaveError("other", "Bookmark was created without an id");
  }
  return body;
}

/**
 * Lists a bookmark can be added to: manual lists the user can edit. Smart lists
 * are query-driven and reject manual membership.
 */
export async function fetchLists() {
  const config = getConfig();
  if (!config) throw new SaveError("auth", "Not configured");

  const body = await apiJson({
    method: "GET",
    url: `${config.server}/api/v1/lists`,
    headers: { Authorization: `Bearer ${config.apiKey}` },
  });

  const lists = Array.isArray(body?.lists) ? body.lists : [];
  return lists
    .filter((list) => list && (list.type ?? "manual") === "manual")
    .filter((list) => list.userRole === "owner" || list.userRole === "editor")
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

export async function addBookmarkToList(listId, bookmarkId) {
  const config = getConfig();

  const { status, text } = await apiRequest({
    method: "PUT",
    url: `${config.server}/api/v1/lists/${encodeURIComponent(listId)}/bookmarks/${encodeURIComponent(bookmarkId)}`,
    headers: { Authorization: `Bearer ${config.apiKey}` },
  });
  if (status < 200 || status >= 300) {
    throw httpError(status, parseErrorText(text));
  }
}
