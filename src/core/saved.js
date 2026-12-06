/**
 * Local memory of images that were already saved.
 *
 * The server only deduplicates link bookmarks, so a second click on the same
 * image would upload it again. This is keyed by the plugin's `getImageKey`.
 *
 * Re-reads storage on access/write so multiple open tabs merge rather than
 * clobber each other's entries.
 */

import { readStorage, writeStorage } from "./storage.js";

export const SAVED_KEY = "karakeep.saved";
export const MAX_ENTRIES = 2000;

function load() {
  const raw = readStorage(SAVED_KEY, {});
  return raw && typeof raw === "object" && !Array.isArray(raw)
    ? { ...raw }
    : {};
}

function isLegacyLocalEntry(entry) {
  return typeof entry?.id === "string" && entry.id.startsWith("local:");
}

export function isSaved(key) {
  return Boolean(load()[key]);
}

/**
 * Check whether an item has been saved to a specific destination (`"karakeep"`
 * or `"local"`). Backward-compatible with legacy `{ id: "local:..." }` records.
 */
export function isSavedForMode(key, mode = "karakeep") {
  const entry = load()[key];
  if (!entry) return false;
  if (mode === "local") {
    return Boolean(entry.localPath || isLegacyLocalEntry(entry));
  }
  return Boolean(entry.id && !isLegacyLocalEntry(entry));
}

export function getSavedEntry(key) {
  return load()[key];
}

/** Return the Karakeep bookmark ID for `key`, ignoring local-only records. */
export function getKarakeepBookmarkId(key) {
  const entry = load()[key];
  if (!entry?.id || isLegacyLocalEntry(entry)) return undefined;
  return entry.id;
}

export function markSaved(key, ref, optionsOrNow = Date.now()) {
  const options =
    typeof optionsOrNow === "number"
      ? { now: optionsOrNow, mode: "karakeep" }
      : {
          now: optionsOrNow?.now ?? Date.now(),
          mode: optionsOrNow?.mode === "local" ? "local" : "karakeep",
        };

  const savedImages = load();
  const prev =
    savedImages[key] && typeof savedImages[key] === "object"
      ? { ...savedImages[key] }
      : {};
  if (isLegacyLocalEntry(prev)) {
    prev.localPath = prev.localPath || prev.id.slice("local:".length);
    delete prev.id;
  }

  if (options.mode === "local") {
    savedImages[key] = { ...prev, at: options.now, localPath: ref };
  } else {
    savedImages[key] = { ...prev, at: options.now, id: ref };
  }

  const keys = Object.keys(savedImages);
  if (keys.length > MAX_ENTRIES) {
    keys.sort((a, b) => (savedImages[a]?.at || 0) - (savedImages[b]?.at || 0));
    for (const stale of keys.slice(0, keys.length - MAX_ENTRIES)) {
      delete savedImages[stale];
    }
  }

  writeStorage(SAVED_KEY, savedImages);
}

export function resetSaved() {
  writeStorage(SAVED_KEY, {});
}

export function exportSaved() {
  return load();
}

export function importSaved(entries) {
  if (!entries || typeof entries !== "object" || Array.isArray(entries)) {
    return false;
  }
  const merged = load();
  for (const [key, entry] of Object.entries(entries)) {
    if (!key || !entry || typeof entry !== "object" || Array.isArray(entry)) {
      continue;
    }
    const clean = {};
    if (typeof entry.id === "string" && entry.id) clean.id = entry.id;
    if (typeof entry.localPath === "string" && entry.localPath) {
      clean.localPath = entry.localPath;
    }
    if (!clean.id && !clean.localPath) continue;
    clean.at =
      typeof entry.at === "number" && Number.isFinite(entry.at)
        ? entry.at
        : Date.now();
    merged[key] = { ...merged[key], ...clean };
  }

  const keys = Object.keys(merged);
  if (keys.length > MAX_ENTRIES) {
    keys.sort((a, b) => (merged[a]?.at || 0) - (merged[b]?.at || 0));
    for (const stale of keys.slice(0, keys.length - MAX_ENTRIES)) {
      delete merged[stale];
    }
  }
  writeStorage(SAVED_KEY, merged);
  return true;
}
