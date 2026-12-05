/**
 * Transport and error mapping.
 *
 * `GM_xmlhttpRequest` is used when available: sites like Pinterest restrict
 * `connect-src` in their CSP, which blocks a plain `fetch()` from the page
 * context. The manager's request runs outside that policy.
 */

export const FETCH_TIMEOUT_MS = 30_000;

export class SaveError extends Error {
  constructor(code, message, detail, retryable) {
    super(message);
    this.name = "SaveError";
    this.code = code;
    this.detail = detail || "";
    // Set when trying a smaller copy of the image could succeed.
    this.retryable = retryable === true;
  }
}

export function timeoutSignal(ms) {
  if (
    typeof AbortSignal !== "undefined" &&
    typeof AbortSignal.timeout === "function"
  ) {
    return AbortSignal.timeout(ms);
  }
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}

export function headerValue(rawHeaders, name) {
  if (!rawHeaders) return "";
  for (const line of String(rawHeaders).split(/\r?\n/)) {
    const separator = line.indexOf(":");
    if (separator === -1) continue;
    if (line.slice(0, separator).trim().toLowerCase() === name) {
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
  if (status === 401) {
    return new SaveError("auth", "Sign in to Karakeep", detail);
  }
  if (status === 403) {
    return /scope/i.test(detail)
      ? new SaveError("auth", "API key is missing a scope", detail)
      : new SaveError("other", "Karakeep refused the request", detail);
  }
  if (status === 413) {
    return new SaveError(
      "too_large",
      "Image is too large for Karakeep",
      detail,
      true,
    );
  }
  if (status === 429) {
    return new SaveError("rate_limited", "Too many saves", detail);
  }
  if (status === 400) {
    return new SaveError(
      "unsupported",
      "Karakeep rejected the image",
      detail,
      true,
    );
  }
  return new SaveError("other", "Karakeep request failed", detail);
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
  if (hasGmRequest()) {
    const response = await gmRequest(options);
    return { status: response.status, text: response.responseText || "" };
  }

  let response;
  try {
    response = await fetch(options.url, {
      method: options.method,
      headers: options.headers,
      body: options.data,
      credentials: "omit",
      signal: timeoutSignal(FETCH_TIMEOUT_MS),
    });
  } catch (error) {
    console.warn("[karakeep] request failed", error);
    throw new SaveError("network", "Couldn't reach Karakeep");
  }
  return { status: response.status, text: await response.text() };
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
