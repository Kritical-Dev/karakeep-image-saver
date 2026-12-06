/**
 * Bounded TTL deduplicator for rapid native-save click events.
 */
export function createTtlDeduper(ttlMs, maxEntries = 40) {
  const recent = new Map();

  return function shouldAllow(key, now = Date.now()) {
    if (!key) return false;
    const prev = recent.get(key);
    if (prev !== undefined && now - prev < ttlMs) return false;
    recent.set(key, now);
    if (recent.size > maxEntries) {
      for (const [entryKey, ts] of recent) {
        if (now - ts >= ttlMs) recent.delete(entryKey);
      }
    }
    return true;
  };
}
