/**
 * Local memory of images that were already saved.
 *
 * The server only deduplicates link bookmarks, so a second click on the same
 * image would upload it again. This is keyed by the plugin's `getImageKey`.
 */

import { readStorage, writeStorage } from "./storage.js";

export const SAVED_KEY = "karakeep.saved";

const MAX_ENTRIES = 2000;

let savedImages = load();

function load() {
  const raw = readStorage(SAVED_KEY, {});
  return raw && typeof raw === "object" ? raw : {};
}

export function isSaved(key) {
  return Boolean(savedImages[key]);
}

export function getSavedEntry(key) {
  return savedImages[key];
}

export function markSaved(key, bookmarkId) {
  savedImages[key] = { at: Date.now(), id: bookmarkId };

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
  savedImages = {};
  writeStorage(SAVED_KEY, savedImages);
}
