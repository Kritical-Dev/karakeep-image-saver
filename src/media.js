import { asURL, kindOf } from "./sites.js";

export function unique(list) {
  return [...new Set(list.filter(Boolean))];
}
export function unescapeUrl(value) {
  return String(value || "")
    .replace(/&amp;|\\u0026/g, "&")
    .replace(/\\\//g, "/");
}

export function variants(site, value) {
  const src = unescapeUrl(value);
  const url = asURL(src);
  const kind = kindOf(site, url);
  return kind ? expand(site, src, url, kind) : [];
}
function expand(site, src, url, kind) {
  if (
    site === "reddit" &&
    url.hostname === "preview.redd.it" &&
    kind === "image"
  ) {
    const name = url.pathname.match(
      /^\/(?:[\w-]+-v0-)?([\w-]+\.(?:png|jpe?g|gif|webp))$/i,
    )?.[1];
    if (name) return unique(["https://i.redd.it/" + name, src]);
  }
  if (
    site === "pinterest" &&
    /^\/\d+x(?:\d+)?(?:_[a-z]+)?\//i.test(url.pathname)
  ) {
    return unique([
      ...["originals", "1200x", "736x", "474x"].map((size) =>
        src.replace(url.pathname, url.pathname.replace(/^\/[^/]+/, "/" + size)),
      ),
      src,
    ]);
  }
  if (site === "x" && url.hostname === "pbs.twimg.com") {
    const ext = url.pathname.match(/\.(png|jpe?g|webp|gif)$/i)?.[1];
    if (ext) {
      url.pathname = url.pathname.slice(0, -ext.length - 1);
      url.searchParams.set("format", ext);
    }
    return unique([
      ...["orig", "4096x4096", "large"].map((size) => {
        url.searchParams.set("name", size);
        return url.href;
      }),
      src,
    ]);
  }
  return [src];
}
export function item(site, kind, sources) {
  // Parse each candidate once. Only the first eligible URL generates
  // quality variants. Keep the remaining signed links intact as fallbacks.
  const choices = new Set();
  let first;
  for (const src of unique(sources.map(unescapeUrl))) {
    const url = asURL(src);
    if (!url || kindOf(site, url) !== kind) continue;
    if (!first) {
      const options = expand(site, src, url, kind);
      first = options[0] === src ? url : asURL(options[0]);
      for (const option of options) choices.add(option);
    } else choices.add(src);
    if (choices.size >= 16) break;
  }
  if (!first) return;
  const urls = [...choices];
  return { kind, urls, key: first.hostname + first.pathname };
}
export function dedupe(items) {
  const map = new Map();
  for (const it of items) {
    if (!it) continue;
    if (!map.has(it.key)) map.set(it.key, it);
    else {
      const old = map.get(it.key);
      old.urls = unique([...old.urls, ...it.urls]).slice(0, 16);
    }
  }
  return [...map.values()];
}
export function imageItem(site, img) {
  const formats = ["srcset", "data-srcset", "data-lazy-srcset"].flatMap(
    (key) => {
      const attr = img.getAttribute(key);
      if (!attr) return [];
      return attr.split(/,(?=\s|https?:\/\/)/i).map((v) => {
        const [url, width] = v.trim().split(/\s+/);
        return { url, width: parseFloat(width) || 0 };
      });
    },
  );
  const ordered = formats.sort((a, b) => b.width - a.width).map((v) => v.url);
  return item(site, "image", [
    ...ordered,
    img.currentSrc,
    img.src,
    img.getAttribute("data-lazy-src"),
    img.getAttribute("data-src"),
  ]);
}
export function videoItem(site, scope) {
  const urls = [];
  for (const video of scope.querySelectorAll("video,source")) {
    urls.push(video.currentSrc, video.src);
  }
  return item(site, "video", urls);
}
export function bestVideo(site, records) {
  const selected = records
    .map((v) => v?.source ?? v)
    .filter(Boolean)
    .map((v) => ({
      url: v.url || v.src,
      score:
        Number(v.bitrate) ||
        Number(v.dimensions?.height || v.height || 0) *
          Number(v.dimensions?.width || v.width || 0),
    }))
    .sort((a, b) => b.score - a.score);
  return item(
    site,
    "video",
    selected.map((v) => v.url),
  );
}
export function redditListing(json) {
  const post = json?.[0]?.data?.children?.[0]?.data;
  if (!post) return [];
  const source = post.crosspost_parent_list?.[0] || post;
  const stream =
    source.secure_media?.reddit_video ||
    source.media?.reddit_video ||
    source.preview?.reddit_video_preview;
  if (stream) return dedupe([item("reddit", "video", [stream.fallback_url])]);
  if (source.gallery_data?.items) {
    return dedupe(
      source.gallery_data.items.map(({ media_id: id }) => {
        const asset = source.media_metadata?.[id]?.s;
        return asset?.mp4
          ? item("reddit", "video", [asset.mp4])
          : item("reddit", "image", [asset?.u, asset?.gif]);
      }),
    );
  }
  return dedupe([
    item("reddit", "image", [source.url_overridden_by_dest, source.url]),
  ]);
}

export function instagramMedia(info) {
  const media = info?.items?.[0] || info;
  if (!media) return [];
  return dedupe(
    (media.carousel_media || [media]).map((slide) => {
      const videos = slide.video_versions || slide.video_resources || [];
      if (videos.length || slide.video_url)
        return bestVideo("instagram", [...videos, { url: slide.video_url }]);
      const candidates =
        slide.image_versions2?.candidates || slide.display_resources || [];
      return item("instagram", "image", [
        ...candidates
          .slice()
          .sort(
            (a, b) => (b.width || b.config_width) - (a.width || a.config_width),
          )
          .map((v) => v.url || v.src),
        slide.display_url,
      ]);
    }),
  );
}

// Instagram only mounts a few slides at a time. The initial page can include
// the entire carousel alongside unrelated recommendations. Never mix posts.
export function instagramGallery(code, scripts) {
  if (!/^[\w-]{5,16}$/.test(code || "")) return [];
  for (const script of scripts) {
    const text = script.textContent;
    if (
      text.length > 5_000_000 ||
      !text.includes(code) ||
      !text.includes('"carousel_media"')
    )
      continue;
    try {
      const stack = [JSON.parse(text)];
      while (stack.length) {
        const value = stack.pop();
        if (
          value.code === code &&
          Array.isArray(value.carousel_media) &&
          value.carousel_media.length > 1 &&
          value.carousel_media.length <= 100
        ) {
          const files = instagramMedia(value);
          if (files.length === value.carousel_media.length) return files;
        }
        for (const child of Object.values(value)) {
          if (child && typeof child === "object") stack.push(child);
        }
      }
    } catch {
      // Ignore malformed or incomplete page data and try the regular lookup.
    }
  }
  return [];
}
export function instagramId(code) {
  const chars =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  if (!/^[\w-]{5,16}$/.test(code)) return;
  let n = 0n;
  for (const c of code) n = n * 64n + BigInt(chars.indexOf(c));
  return String(n);
}
export function xMedia(json) {
  return dedupe(
    (json?.mediaDetails || []).map((media) =>
      media.type === "photo"
        ? item("x", "image", [media.media_url_https])
        : bestVideo("x", media.video_info?.variants || []),
    ),
  );
}
export function cleanName(value, limit = 96) {
  const name = String(value ?? "")
    .normalize("NFKC")
    .replace(/[<>:"/\\|?*\p{Cc}\p{Cf}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[. ]+/, "");
  // Avoid splitting surrogate pairs or exceeding the filesystem byte limit.
  const encoder = new TextEncoder();
  let bytes = 0;
  return [...name]
    .slice(0, limit)
    .filter((c) => (bytes += encoder.encode(c).length) <= limit * 1.75)
    .join("")
    .replace(/[. ]+$/, "")
    .replace(/^(con|aux|nul|prn|com\d|lpt\d)(\.|$)/i, "_$1$2");
}
export function pathFor(folder, post, idx, count, url, mime) {
  const src = asURL(url);
  const suffix =
    src.pathname.match(/\.(png|jpe?g|gif|webp|avif|mov|webm|mp4|m4v)$/i)?.[1] ||
    src.searchParams.get("format");
  const known = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/gif": "gif",
    "image/webp": "webp",
    "image/avif": "avif",
    "video/mp4": "mp4",
    "video/webm": "webm",
    "video/quicktime": "mov",
  };
  const ext =
    known[mime] ||
    (/^(png|jpe?g|gif|webp|avif|mov|webm|mp4|m4v)$/i.test(suffix)
      ? suffix.toLowerCase()
      : kindOf(post.site, url) === "video"
        ? "mp4"
        : "jpg");
  const stem = cleanName(post.title) || post.site;
  const id = cleanName(post.id, 32);
  const seq = count > 1 ? "-" + String(idx + 1).padStart(2, "0") : "";
  return [
    cleanName(folder, 48) || post.site,
    stem + (id ? " - " + id : "") + seq + "." + ext,
  ].join("/");
}
