/**
 * Image eligibility sizing and HTTPS/CDN candidate filtering. Pure helpers
 * shared across plugins and core orchestration.
 */

export const MIN_IMAGE_SIZE = 120;

/**
 * Judge size by the larger of the rendered box and the image's intrinsic size,
 * so a large file shown as a thumbnail still counts. Both axes have to be
 * substantial, which filters out avatars, icons and thin banners.
 */
export function isLargeEnough(img, rect) {
  const width = Math.max(rect.width, img.naturalWidth || 0);
  const height = Math.max(rect.height, img.naturalHeight || 0);
  return width >= MIN_IMAGE_SIZE && height >= MIN_IMAGE_SIZE;
}

export function isHttpsUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl) return false;
  try {
    return new URL(rawUrl).protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Copies to try, best first. Enforces HTTPS and the plugin's URL allowlist on
 * every candidate so hostile `srcset` or DOM attributes cannot reach arbitrary
 * hosts through `GM_xmlhttpRequest`.
 */
export function buildImageCandidates(img, plugin) {
  const isAllowed = (url) => {
    if (!isHttpsUrl(url)) return false;
    if (typeof plugin.isAllowedImageUrl === "function") {
      return Boolean(plugin.isAllowedImageUrl(url));
    }
    return true;
  };

  const current = img.currentSrc || img.src;
  const raw = plugin.getImageCandidates?.(img) ?? [];
  const candidates = [];
  const seen = new Set();

  for (const url of [...raw, current]) {
    if (!isAllowed(url) || seen.has(url)) continue;
    seen.add(url);
    candidates.push(url);
  }

  return candidates;
}
