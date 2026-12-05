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

const UNSAFE_SEGMENT_CHARS = /[<>:"|?*]|\p{Cc}/gu;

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

export function normalizeDestination(raw, pluginId) {
  const defaultFolder = sanitizeFolderPath(pluginId || "");
  if (!raw || typeof raw !== "object") {
    return { mode: "karakeep", folder: defaultFolder, syncNativeSave: true };
  }
  const mode = raw.mode === "local" ? "local" : "karakeep";
  const folder =
    typeof raw.folder === "string"
      ? sanitizeFolderPath(raw.folder)
      : defaultFolder;
  const syncNativeSave = raw.syncNativeSave !== false;
  return { mode, folder, syncNativeSave };
}

function loadAll() {
  const raw = readStorage(DESTINATIONS_KEY, {});
  return raw && typeof raw === "object" && !Array.isArray(raw)
    ? { ...raw }
    : {};
}

export function getDestination(pluginId) {
  if (!pluginId) return { mode: "karakeep", folder: "", syncNativeSave: true };
  return normalizeDestination(loadAll()[pluginId], pluginId);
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
