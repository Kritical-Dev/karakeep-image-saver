/**
 * Userscript storage.
 *
 * Two policies:
 * - `readSecret` / `writeSecret` are for credentials and only ever use the
 *   manager's storage. Falling back to `localStorage` would put the API key
 *   where the page (and any script on it) can read it.
 * - `readStorage` / `writeStorage` are for non-secret data (the saved-image
 *   memory) and fall back to `localStorage` so the script still works when a
 *   manager strips grants.
 */

/** Whether the manager gives us persistent storage for credentials. */
export function hasGmStorage() {
  return typeof GM_getValue === "function" && typeof GM_setValue === "function";
}

export function readSecret(key, fallback) {
  if (typeof GM_getValue !== "function") return fallback;
  try {
    const value = GM_getValue(key, fallback);
    return value === undefined ? fallback : value;
  } catch (error) {
    console.warn("[karakeep] GM_getValue failed", error);
    return fallback;
  }
}

export function writeSecret(key, value) {
  if (typeof GM_setValue !== "function") return false;
  try {
    GM_setValue(key, value);
    return true;
  } catch (error) {
    console.warn("[karakeep] GM_setValue failed", error);
    return false;
  }
}

export function readStorage(key, fallback) {
  // When the manager provides storage it is the only source of truth; falling
  // through to localStorage would resurrect a stale copy (e.g. one written
  // before grants were granted).
  if (hasGmStorage()) return readSecret(key, fallback);

  try {
    const raw = window.localStorage.getItem(`karakeep:${key}`);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function writeStorage(key, value) {
  if (writeSecret(key, value)) return;

  try {
    window.localStorage.setItem(`karakeep:${key}`, JSON.stringify(value));
  } catch (error) {
    console.warn("[karakeep] localStorage write failed", error);
  }
}
