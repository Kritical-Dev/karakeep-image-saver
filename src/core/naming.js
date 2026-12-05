/**
 * Bookmark titles and file names. Pure functions, no DOM.
 */

export const MAX_TITLE_LENGTH = 200;

const NOISE_TITLES = new Set([
  "image",
  "images",
  "photo",
  "photos",
  "picture",
  "pictures",
  "pin",
  "pinterest",
  "saved",
  "untitled",
]);

const IMAGE_EXTENSIONS = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/gif": ".gif",
  "image/webp": ".webp",
};

/** Strip site UI noise from a raw title candidate and collapse whitespace. */
export function cleanTitle(raw) {
  if (!raw) return "";

  let title = String(raw).replace(/\s+/g, " ").trim();
  title = title.replace(/\s*\|\s*pinterest\s*$/i, "");
  title = title.replace(
    /^(?:this (?:pin )?(?:may )?contains?(?: an image of)?|image of|photo of|picture of)\s*:?\s*/i,
    "",
  );

  return title.slice(0, MAX_TITLE_LENGTH).trim();
}

/**
 * First meaningful candidate, or a timestamped fallback so automatically saved
 * images stay distinguishable.
 */
export function pickTitle(candidates, fallbackPrefix, now) {
  for (const candidate of candidates) {
    const title = cleanTitle(candidate);
    if (title.length >= 3 && !NOISE_TITLES.has(title.toLowerCase())) {
      return title;
    }
  }
  return `${fallbackPrefix} image ${formatTimestamp(now || new Date())}`;
}

export function slugify(title, maxLength) {
  return String(title)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, maxLength || 80)
    .replace(/-$/, "");
}

export function extensionForContentType(contentType) {
  return IMAGE_EXTENSIONS[contentType] || ".jpg";
}

export function buildFileName(title, contentType) {
  return `${slugify(title) || "image"}${extensionForContentType(contentType)}`;
}

export function formatTimestamp(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
