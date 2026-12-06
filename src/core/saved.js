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

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const MAX_KEY_LENGTH = 512;
const MAX_ID_LENGTH = 256;
const MAX_PATH_LENGTH = 512;

function load() {
  const raw = readStorage(SAVED_KEY, {});
  return raw && typeof raw === "object" && !Array.isArray(raw)
    ? { ...raw }
    : {};
}

export function getSavedSnapshot() {
  return load();
}

function isLegacyLocalEntry(entry) {
  return typeof entry?.id === "string" && entry.id.startsWith("local:");
}

export function isSaved(key) {
  return Boolean(load()[key]);
}

/**
 * Check saved status against a pre-loaded snapshot (avoids repeated
 * `GM_getValue` reads when scanning many feed items at once).
 */
export function isSavedInSnapshot(snapshot, key, mode = "karakeep") {
  const entry = snapshot?.[key];
  if (!entry) return false;
  if (mode === "local") {
    return Boolean(entry.localPath || isLegacyLocalEntry(entry));
  }
  return Boolean(entry.id && !isLegacyLocalEntry(entry));
}

/**
 * Check whether an item has been saved to a specific destination (`"karakeep"`
 * or `"local"`). Backward-compatible with legacy `{ id: "local:..." }` records.
 */
export function isSavedForMode(key, mode = "karakeep") {
  return isSavedInSnapshot(load(), key, mode);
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

/**
 * Drop Karakeep bookmark IDs (e.g. when switching servers or rotating API keys)
 * while preserving independent local-folder download records.
 */
export function resetKarakeepSaved() {
  const current = load();
  const kept = {};
  for (const [key, entry] of Object.entries(current)) {
    if (!entry || typeof entry !== "object" || FORBIDDEN_KEYS.has(key)) {
      continue;
    }
    const localPath =
      typeof entry.localPath === "string" && entry.localPath
        ? entry.localPath
        : isLegacyLocalEntry(entry)
          ? entry.id.slice("local:".length)
          : "";
    if (localPath) {
      kept[key] = {
        at:
          typeof entry.at === "number" && Number.isFinite(entry.at)
            ? entry.at
            : Date.now(),
        localPath,
      };
    }
  }
  writeStorage(SAVED_KEY, kept);
}

export function exportSaved() {
  return load();
}

export function importSaved(entries) {
  if (!entries || typeof entries !== "object" || Array.isArray(entries)) {
    return false;
  }
  const merged = load();
  let importedCount = 0;
  for (const [key, entry] of Object.entries(entries)) {
    if (
      !key ||
      key.length > MAX_KEY_LENGTH ||
      FORBIDDEN_KEYS.has(key) ||
      !entry ||
      typeof entry !== "object" ||
      Array.isArray(entry)
    ) {
      continue;
    }
    const clean = {};
    if (
      typeof entry.id === "string" &&
      entry.id &&
      entry.id.length <= MAX_ID_LENGTH
    ) {
      clean.id = entry.id;
    }
    if (
      typeof entry.localPath === "string" &&
      entry.localPath &&
      entry.localPath.length <= MAX_PATH_LENGTH
    ) {
      clean.localPath = entry.localPath;
    }
    if (!clean.id && !clean.localPath) continue;
    clean.at =
      typeof entry.at === "number" && Number.isFinite(entry.at)
        ? entry.at
        : Date.now();
    const existing = Object.hasOwn(merged, key) ? merged[key] : undefined;
    merged[key] = { ...existing, ...clean };
    importedCount += 1;
  }

  if (importedCount === 0) return false;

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
