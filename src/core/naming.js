/**
 * Bookmark titles and file names. Pure, site-agnostic functions; plugins can
 * supply optional `cleanTitle` and `noiseTitles` hooks for site-specific UI
 * boilerplate.
 */

export const MAX_TITLE_LENGTH = 200;

const NOISE_TITLES = new Set([
  "image",
  "images",
  "photo",
  "photos",
  "picture",
  "pictures",
  "saved",
  "untitled",
]);

const MEDIA_EXTENSIONS = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/gif": ".gif",
  "image/webp": ".webp",
  "video/mp4": ".mp4",
};

/** Collapse whitespace and strip generic image prefixes, plus optional plugin cleanup. */
export function cleanTitle(raw, pluginClean) {
  if (!raw) return "";

  let title = String(raw)
    .replace(/\s+/g, " ")
    .replace(/[\p{Cc}\p{Cf}]+/gu, "")
    .trim();
  if (typeof pluginClean === "function") {
    title = String(pluginClean(title) ?? "")
      .replace(/\s+/g, " ")
      .trim();
  }
  title = title.replace(/^(?:image of|photo of|picture of)\s*:?\s*/i, "");

  return title.slice(0, MAX_TITLE_LENGTH).trim();
}

/**
 * First meaningful candidate, or a timestamped fallback so automatically saved
 * images stay distinguishable.
 */
export function pickTitle(candidates, fallbackPrefix, optionsOrNow) {
  const options =
    optionsOrNow instanceof Date ? { now: optionsOrNow } : (optionsOrNow ?? {});
  const extraNoise = Array.isArray(options.noiseTitles)
    ? new Set(options.noiseTitles.map((entry) => String(entry).toLowerCase()))
    : null;

  for (const candidate of candidates) {
    const title = cleanTitle(candidate, options.cleanTitle);
    const lower = title.toLowerCase();
    if (
      title.length >= 3 &&
      !NOISE_TITLES.has(lower) &&
      !extraNoise?.has(lower)
    ) {
      return title;
    }
  }
  return `${fallbackPrefix} image ${formatTimestamp(options.now || new Date())}`;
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
  return MEDIA_EXTENSIONS[contentType] || ".jpg";
}

/**
 * Append `(1/N)`, `(2/N)`, ... when multiple items in one batch share the same
 * caption so their titles and filenames stay distinct.
 */
export function disambiguateTitles(titles) {
  if (titles.length <= 1) return titles;

  const counts = new Map();
  for (const title of titles) {
    counts.set(title, (counts.get(title) || 0) + 1);
  }
  const seen = new Map();
  return titles.map((title) => {
    const total = counts.get(title) || 1;
    if (total <= 1) return title;
    const index = (seen.get(title) || 0) + 1;
    seen.set(title, index);
    return `${title} (${index}/${total})`;
  });
}

export function buildFileName(title, contentType, fallbackBase = "image") {
  const raw = String(title ?? "");
  // Preserve trailing batch indices like "(1/3)" before slugify's 80-char
  // slice so long multi-photo captions never collapse to identical filenames.
  const indexMatch = /\s*\((\d+)\/(\d+)\)\s*$/.exec(raw);
  const suffix = indexMatch ? `-${indexMatch[1]}-of-${indexMatch[2]}` : "";
  const baseTitle = indexMatch ? raw.slice(0, indexMatch.index) : raw;
  const maxBase = Math.max(1, 80 - suffix.length);
  const baseSlug = slugify(baseTitle, maxBase) || fallbackBase;
  return `${baseSlug}${suffix}${extensionForContentType(contentType)}`;
}

export function formatTimestamp(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatIsoDate(date = new Date()) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function cleanTokenSegment(raw, maxLength = 64) {
  if (raw === undefined || raw === null) return "";
  return String(raw)
    .replace(/\s+/g, " ")
    .replace(/[\p{Cc}\p{Cf}]+/gu, "")
    .replace(/[<>:"|?*\\/]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+|\.+$/g, "")
    .slice(0, maxLength)
    .trim();
}

/**
 * Render a normalized path or filename template with tokens:
 * `{site}`, `{collection}` (aliases: `{subreddit}`, `{board}`),
 * `{author}` (alias: `{username}`), `{date}`, `{id}`, `{title}`, `{index}`.
 */
export function renderPathTemplate(
  template,
  context = {},
  { allowSlashes = false, maxLength = 80 } = {},
) {
  if (typeof template !== "string" || !template.trim()) return "";

  const collection = cleanTokenSegment(context.collection);
  const author = cleanTokenSegment(context.author);
  const values = {
    site: slugify(context.site || "", 32),
    collection,
    subreddit: collection,
    board: collection,
    author,
    username: author,
    date: cleanTokenSegment(context.date || formatIsoDate(), 20),
    id: cleanTokenSegment(context.id, 48),
    title: slugify(context.title || "", 60),
    index:
      typeof context.index === "number" && context.index > 0
        ? String(context.index)
        : "",
  };

  const replaced = template.replace(/\{([a-z_]+)\}/gi, (_match, rawKey) => {
    const key = String(rawKey).toLowerCase();
    return Object.hasOwn(values, key) ? values[key] : "";
  });

  if (allowSlashes) {
    return replaced
      .replace(/\\/g, "/")
      .split("/")
      .map((segment) =>
        segment
          .replace(/[<>:"|?*\p{Cc}\p{Cf}]+/gu, "")
          .replace(/\s+/g, " ")
          .replace(/^[-_\s.]+|[-_\s.]+$/g, "")
          .slice(0, 64),
      )
      .filter(
        (segment) => segment.length > 0 && segment !== "." && segment !== "..",
      )
      .join("/");
  }

  return replaced
    .replace(/[<>:"|?*\\/\p{Cc}\p{Cf}]+/gu, "-")
    .replace(/\s+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/_{2,}/g, "_")
    .replace(/^[-_.]+|[-_.]+$/g, "")
    .slice(0, maxLength)
    .replace(/[-_.]+$/, "");
}

/**
 * Build a deduplicated, clean list of Karakeep tag names from normalized item
 * metadata (`site`, `collection`, `author`).
 */
export function buildAutoTags(meta) {
  if (!meta || typeof meta !== "object") return [];
  const raw = [meta.site, meta.collection, meta.author];
  const seen = new Set();
  const tags = [];
  for (const entry of raw) {
    if (typeof entry !== "string") continue;
    const cleaned = entry
      .replace(/\s+/g, " ")
      .replace(/[\p{Cc}\p{Cf}]+/gu, "")
      .replace(/^[@#]+/, "")
      .trim()
      .slice(0, 40);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(cleaned);
    if (tags.length >= 6) break;
  }
  return tags;
}
