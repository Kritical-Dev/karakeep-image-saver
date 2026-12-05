/**
 * Userscript storage: `GM_*` when the manager provides it, `localStorage`
 * otherwise.
 */

export function readStorage(key, fallback) {
  try {
    if (typeof GM_getValue === "function") {
      const value = GM_getValue(key, fallback);
      return value === undefined ? fallback : value;
    }
  } catch (error) {
    console.warn("[karakeep] GM_getValue failed", error);
  }
  try {
    const raw = window.localStorage.getItem(`karakeep:${key}`);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function writeStorage(key, value) {
  try {
    if (typeof GM_setValue === "function") {
      GM_setValue(key, value);
      return;
    }
  } catch (error) {
    console.warn("[karakeep] GM_setValue failed", error);
  }
  try {
    window.localStorage.setItem(`karakeep:${key}`, JSON.stringify(value));
  } catch (error) {
    console.warn("[karakeep] localStorage write failed", error);
  }
}
