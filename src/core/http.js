/**
 * Transport and error mapping.
 *
 * All requests go through `GM_xmlhttpRequest`: sites like Pinterest restrict
 * `connect-src` in their CSP, and falling back to page `fetch()` would expose
 * API keys to page-scoped transport and fail CORS preflight on custom headers.
 */

export const FETCH_TIMEOUT_MS = 30_000;

export class SaveError extends Error {
  constructor(code, message, detail, retryable, status) {
    super(message);
    this.name = "SaveError";
    this.code = code;
    this.detail = detail || "";
    // Set when trying a smaller copy of the image could succeed.
    this.retryable = retryable === true;
    this.status = status;
  }
}

export function headerValue(rawHeaders, name) {
  if (!rawHeaders) return "";
  const target = name.toLowerCase();
  for (const line of String(rawHeaders).split(/\r?\n/)) {
    const separator = line.indexOf(":");
    if (separator === -1) continue;
    if (line.slice(0, separator).trim().toLowerCase() === target) {
      return line.slice(separator + 1).trim();
    }
  }
  return "";
}

export function parseErrorText(text) {
  if (!text) return "";
  try {
    const parsed = JSON.parse(text);
    const candidates = [parsed?.error, parsed?.error?.message, parsed?.message];
    for (const candidate of candidates) {
      if (typeof candidate === "string" && candidate) {
        return candidate.slice(0, 300);
      }
    }
  } catch {
    // Not JSON.
  }
  return String(text).slice(0, 300);
}

export function httpError(status, detail) {
  if (status === 0) {
    return new SaveError(
      "network",
      "Couldn't reach Karakeep",
      detail,
      false,
      0,
    );
  }
  if (status === 401) {
    return new SaveError("auth", "Sign in to Karakeep", detail, false, 401);
  }
  if (status === 403) {
    return /scope/i.test(detail)
      ? new SaveError("auth", "API key is missing a scope", detail, false, 403)
      : new SaveError(
          "other",
          "Karakeep refused the request",
          detail,
          false,
          403,
        );
  }
  if (status === 404) {
    return new SaveError(
      "not_found",
      "Karakeep endpoint or item was not found",
      detail,
      false,
      404,
    );
  }
  if (status === 413) {
    return new SaveError(
      "too_large",
      "Image is too large for Karakeep",
      detail,
      true,
      413,
    );
  }
  if (status === 429) {
    return new SaveError("rate_limited", "Too many saves", detail, false, 429);
  }
  if (status === 400) {
    // Non-retryable by default: only image asset uploads opt in to trying a
    // smaller variant, so bookmark validation errors never upload duplicates.
    return new SaveError(
      "unsupported",
      "Karakeep rejected the request",
      detail,
      false,
      400,
    );
  }
  return new SaveError(
    "other",
    "Karakeep request failed",
    detail,
    false,
    status,
  );
}

export function hasGmRequest() {
  return typeof GM_xmlhttpRequest === "function";
}

export function gmRequest(options) {
  return new Promise((resolve, reject) => {
    try {
      GM_xmlhttpRequest({
        method: options.method || "GET",
        url: options.url,
        headers: options.headers || {},
        data: options.data,
        responseType: options.responseType || "text",
        anonymous: true,
        timeout: FETCH_TIMEOUT_MS,
        onload: resolve,
        onerror: () =>
          reject(new SaveError("network", "Couldn't reach Karakeep")),
        ontimeout: () =>
          reject(new SaveError("network", "The request timed out")),
        onabort: () =>
          reject(new SaveError("network", "The request was aborted")),
      });
    } catch (error) {
      reject(
        new SaveError("network", error?.message || "Couldn't reach Karakeep"),
      );
    }
  });
}

export async function apiRequest(options) {
  if (!hasGmRequest()) {
    throw new SaveError(
      "grant_missing",
      "This userscript manager isn't providing GM_xmlhttpRequest. Enable the grant and reload.",
    );
  }

  const response = await gmRequest(options);
  return { status: response.status, text: response.responseText || "" };
}

export async function apiJson(options) {
  const { status, text } = await apiRequest(options);
  if (status < 200 || status >= 300) {
    throw httpError(status, parseErrorText(text));
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new SaveError("other", "Karakeep returned an unexpected response");
  }
}
