/**
 * Pointer targeting and image candidate selection. Pure / injectable DOM
 * helpers so hover resolution and URL gating can be unit tested in Node.
 */

export const MIN_IMAGE_SIZE = 120;

export function containsPoint(element, x, y) {
  const rect = element.getBoundingClientRect();
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
}

function isImageElement(element) {
  if (!element) return false;
  if (typeof HTMLImageElement !== "undefined") {
    return element instanceof HTMLImageElement;
  }
  return element.tagName === "IMG";
}

function isDomElement(element) {
  if (!element) return false;
  if (typeof Element !== "undefined") {
    return element instanceof Element;
  }
  return typeof element.closest === "function";
}

/**
 * Find the image under the pointer. Hover overlays often sit above the `<img>`,
 * so this also looks inside the nearest interactive wrapper.
 */
export function findImageAt(
  x,
  y,
  ownHost,
  elementsFromPoint = (px, py) => document.elementsFromPoint(px, py),
) {
  const elements = elementsFromPoint(x, y);

  for (const element of elements) {
    if (element === ownHost) continue;
    if (isImageElement(element)) return element;
  }

  for (const element of elements.slice(0, 8)) {
    if (!isDomElement(element) || element === ownHost) continue;
    const scope = element.closest("a, picture, figure, [role='link']");
    if (!scope) continue;
    for (const img of scope.querySelectorAll("img")) {
      if (containsPoint(img, x, y)) return img;
    }
  }

  return null;
}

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
