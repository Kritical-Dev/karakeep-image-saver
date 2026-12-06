/**
 * Per-site save destination settings (non-secret).
 *
 * Each site plugin can independently save to either:
 * - `"karakeep"`: upload as a Karakeep asset bookmark (images only)
 * - `"local"`:    download via `GM_download` into `Downloads/<folder>/...`
 *                 (images + videos/GIFs, no Karakeep server required)
 */

import { readStorage, writeStorage } from "./storage.js";

export const DESTINATIONS_KEY = "karakeep.destinations";

const UNSAFE_SEGMENT_CHARS = /[<>:"|?*]|\p{Cc}|\p{Cf}/gu;

/**
 * Sanitize a relative subfolder path for `GM_download`. Strips traversal
 * segments (`.`, `..`), leading/trailing slashes, backslashes, and unsafe
 * filesystem characters.
 */
export function sanitizeFolderPath(raw) {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/\\/g, "/")
    .split("/")
    .map((segment) =>
      segment
        .replace(UNSAFE_SEGMENT_CHARS, "")
        .trim()
        .replace(/^\.+|\.+$/g, ""),
    )
    .filter(
      (segment) => segment.length > 0 && segment !== "." && segment !== "..",
    )
    .join("/");
}

const UNSAFE_TEMPLATE_CHARS = /[<>:"|?*\\/]|\p{Cc}|\p{Cf}/gu;

export function sanitizeFilenameTemplate(raw) {
  if (typeof raw !== "string") return "";
  return raw
    .replace(UNSAFE_TEMPLATE_CHARS, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

export function normalizeDestination(raw, pluginId) {
  const defaultFolder = sanitizeFolderPath(pluginId || "");
  const defaults = {
    mode: "karakeep",
    folder: defaultFolder,
    filenameTemplate: "",
    gallerySubfolders: false,
    karakeepListMode: "default",
    autoTag: false,
    syncNativeSave: true,
  };
  if (!raw || typeof raw !== "object") {
    return defaults;
  }
  return {
    mode: raw.mode === "local" ? "local" : "karakeep",
    folder:
      typeof raw.folder === "string"
        ? sanitizeFolderPath(raw.folder)
        : defaultFolder,
    filenameTemplate: sanitizeFilenameTemplate(raw.filenameTemplate),
    gallerySubfolders: raw.gallerySubfolders === true,
    karakeepListMode:
      raw.karakeepListMode === "collection" ? "collection" : "default",
    autoTag: raw.autoTag === true,
    syncNativeSave: raw.syncNativeSave !== false,
  };
}

function loadAll() {
  const raw = readStorage(DESTINATIONS_KEY, {});
  return raw && typeof raw === "object" && !Array.isArray(raw)
    ? { ...raw }
    : {};
}

export function getDestination(pluginId) {
  if (!pluginId) {
    return normalizeDestination(null, "");
  }
  return normalizeDestination(loadAll()[pluginId], pluginId);
}

export function exportAllDestinations() {
  const all = loadAll();
  const clean = {};
  for (const [pluginId, raw] of Object.entries(all)) {
    if (!pluginId || !raw || typeof raw !== "object") continue;
    clean[pluginId] = normalizeDestination(raw, pluginId);
  }
  return clean;
}

export function importAllDestinations(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const current = loadAll();
  for (const [pluginId, entry] of Object.entries(raw)) {
    if (!pluginId || typeof pluginId !== "string") continue;
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    current[pluginId] = normalizeDestination(entry, pluginId);
  }
  writeStorage(DESTINATIONS_KEY, current);
  return true;
}

export function isLocalMode(pluginId) {
  return getDestination(pluginId).mode === "local";
}

/**
 * Persist a site's destination mode and/or subfolder. Merges with fresh
 * storage so changes from other tabs aren't lost.
 */
export function setDestination(pluginId, update) {
  if (!pluginId) return null;
  const all = loadAll();
  const current = normalizeDestination(all[pluginId], pluginId);
  const next = normalizeDestination({ ...current, ...update }, pluginId);
  all[pluginId] = next;
  writeStorage(DESTINATIONS_KEY, all);
  return next;
}
