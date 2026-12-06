/**
 * Configuration: which Karakeep server to talk to, the API key, optional custom
 * headers for auth proxies, and the default list per site.
 *
 * Lists are keyed by plugin id, so Pinterest and X can each save into their own
 * Karakeep list. A site without an entry saves to the inbox.
 */

import { resetKarakeepSaved } from "./saved.js";
import { hasGmStorage, readSecret, writeSecret } from "./storage.js";

export const CONFIG_KEY = "karakeep.config";

const HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const RESERVED_HEADERS = new Set([
  "authorization",
  "content-type",
  "content-length",
  "host",
]);
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

function readStoredConfig() {
  return normalizeConfig(readSecret(CONFIG_KEY, null));
}

let config = readStoredConfig();

export function getConfig() {
  if (hasGmStorage()) {
    config = readStoredConfig();
  }
  return config;
}

/** The list new saves from this site go into, if one is explicitly set. */
export function getDefaultList(pluginId) {
  const entry = getConfig()?.lists?.[pluginId];
  return entry?.id ? entry : undefined;
}

/** True when the user explicitly chose "No list (inbox)" for this site. */
export function isExplicitInbox(pluginId) {
  return Boolean(getConfig()?.lists?.[pluginId]?.inbox);
}

/**
 * Set (or clear, with `null`) the default list for one site. Passing `null`
 * records an explicit inbox preference unless `{ clear: true }` is set (e.g.
 * when a deleted list returns 404). Returns false when the configuration isn't
 * usable yet.
 */
export function setDefaultList(pluginId, list, { clear = false } = {}) {
  if (!pluginId) return false;

  const current = getConfig();
  const lists = { ...current?.lists };
  if (list?.id) {
    lists[pluginId] = { id: list.id, name: list.name ?? "" };
  } else if (clear) {
    delete lists[pluginId];
  } else {
    lists[pluginId] = { inbox: true };
  }

  return saveConfig({ lists });
}

/**
 * Validate and normalize a Karakeep server URL. Rejects userinfo, query
 * strings, fragments, and non-HTTP(S) schemes while preserving subpaths.
 */
export function normalizeServerUrl(raw) {
  if (typeof raw !== "string") return "";
  let url;
  try {
    url = new URL(raw.trim());
  } catch {
    return "";
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return "";
  if (!url.hostname || url.username || url.password || url.search || url.hash) {
    return "";
  }
  const path = url.pathname.replace(/\/+$/, "");
  return `${url.origin}${path}`;
}

/** True when the server uses unencrypted HTTP to a non-localhost host. */
export function isInsecureRemoteServer(server) {
  try {
    const url = new URL(server);
    return (
      url.protocol === "http:" && !LOCAL_HOSTS.has(url.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
}

export function normalizeCustomHeaders(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};

  const headers = {};
  for (const [rawName, rawValue] of Object.entries(raw)) {
    const name = rawName.trim();
    if (!name || !HEADER_NAME.test(name)) continue;
    if (RESERVED_HEADERS.has(name.toLowerCase())) continue;
    if (typeof rawValue !== "string") continue;
    if (/[\r\n\0]/.test(rawValue)) continue;
    const value = rawValue.trim();
    if (!value) continue;
    headers[name] = value;
  }
  return headers;
}

/**
 * Parse a JSON object of custom headers from the settings UI. Rejects invalid
 * JSON, non-object values, reserved headers, and CR/LF injection.
 */
export function parseCustomHeadersJson(text) {
  const trimmed = typeof text === "string" ? text.trim() : "";
  if (!trimmed) return { ok: true, headers: {} };

  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return {
      ok: false,
      error:
        'Extra headers must be valid JSON (e.g. {"CF-Access-Client-Id": "..."}).',
    };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "Extra headers must be a JSON object." };
  }

  const headers = {};
  for (const [rawName, rawValue] of Object.entries(parsed)) {
    const name = rawName.trim();
    if (!name || !HEADER_NAME.test(name)) {
      return { ok: false, error: `Invalid header name: "${rawName}".` };
    }
    if (RESERVED_HEADERS.has(name.toLowerCase())) {
      return {
        ok: false,
        error: `Header "${name}" is managed automatically and cannot be overridden.`,
      };
    }
    if (typeof rawValue !== "string" || /[\r\n\0]/.test(rawValue)) {
      return {
        ok: false,
        error: `Header "${name}" must have a single-line string value.`,
      };
    }
    const value = rawValue.trim();
    if (!value) {
      return { ok: false, error: `Header "${name}" cannot be empty.` };
    }
    headers[name] = value;
  }

  return { ok: true, headers };
}

export function normalizeConfig(raw) {
  if (!raw || typeof raw !== "object") return null;

  const server = normalizeServerUrl(raw.server);
  const apiKey = typeof raw.apiKey === "string" ? raw.apiKey.trim() : "";
  if (!server || !apiKey) return null;

  return {
    server,
    apiKey,
    lists: normalizeLists(raw.lists),
    customHeaders: normalizeCustomHeaders(raw.customHeaders),
  };
}

function normalizeLists(raw) {
  if (!raw || typeof raw !== "object") return {};

  const lists = {};
  for (const [pluginId, entry] of Object.entries(raw)) {
    if (!pluginId || !entry || typeof entry !== "object") continue;
    if (entry.inbox === true) {
      lists[pluginId] = { inbox: true };
      continue;
    }
    if (typeof entry.id !== "string" || !entry.id) continue;
    lists[pluginId] = {
      id: entry.id,
      name: typeof entry.name === "string" ? entry.name : "",
    };
  }
  return lists;
}

/**
 * Merge a partial update into the stored configuration. Returns false when the
 * result is not a usable configuration, or when the key can't be persisted
 * safely.
 */
export function saveConfig(partial) {
  const latest = hasGmStorage() ? readStoredConfig() : config;
  const normalized = normalizeConfig({ ...latest, ...partial });
  if (!normalized) return false;

  // Saved-image keys and list IDs belong to one account on one server; drop
  // both when either changes so stale entries don't carry over.
  const contextChanged =
    !latest ||
    latest.server !== normalized.server ||
    latest.apiKey !== normalized.apiKey;
  if (contextChanged && partial.lists === undefined) {
    normalized.lists = {};
  }

  const previous = config;
  if (!writeSecret(CONFIG_KEY, normalized)) {
    // No safe storage: refuse instead of keeping a key that would silently
    // disappear on reload.
    config = previous;
    return false;
  }

  config = normalized;

  if (contextChanged) {
    resetKarakeepSaved();
  }

  return true;
}
