import { asURL, siteOf, kindOf } from "./sites.js";
import { item, dedupe, pathFor, xMedia } from "./media.js";

const active = new Map();
const pending = new Map();
let writes = Promise.resolve();

// Only Firefox can supply this explicit context-menu selection. Never accept
// arbitrary hosts through the content-script download message.
const menuId = "save-direct-media";
browser.runtime.onInstalled.addListener(() => {
  browser.menus.create({
    id: menuId,
    title: "Save media with Social Downloads…",
    contexts: ["image", "video"],
    documentUrlPatterns: ["https://*/*"],
    targetUrlPatterns: ["https://*/*"],
  });
});
browser.menus.onClicked.addListener(async (info) => {
  if (
    info.menuItemId !== menuId ||
    !["image", "video"].includes(info.mediaType)
  )
    return;
  const src = asURL(info.srcUrl);
  if (!src || !asURL(info.pageUrl)) return;
  // Let Firefox select the filename and ask where to save this one file.
  await browser.downloads.download({ url: src.href, saveAs: true });
});

async function json(url, headers = {}) {
  const res = await fetch(url, {
    credentials: "omit",
    redirect: "error",
    headers,
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error("Media service returned HTTP " + res.status);
  return res.json();
}
async function remote(post) {
  if (post.site === "reddit" && /^[a-z0-9]{2,100}$/i.test(post.redgifs || "")) {
    const { token } = await json("https://api.redgifs.com/v2/auth/temporary");
    if (!token) throw new Error("RedGIFs is unavailable.");
    const { gif } = await json(
      "https://api.redgifs.com/v2/gifs/" + post.redgifs,
      { Authorization: "Bearer " + token },
    );
    return [item("reddit", "video", [gif?.urls?.hd, gif?.urls?.sd])];
  }
  if (post.site === "x" && post.needsVideo && /^\d{5,24}$/.test(post.id)) {
    const token = ((Number(post.id) / 1e15) * Math.PI)
      .toString(6)
      .replace(/(0+|\.)/g, "");
    const data = await json(
      "https://cdn.syndication.twimg.com/tweet-result?id=" +
        post.id +
        "&lang=en&token=" +
        token,
    );
    return xMedia(data);
  }
  return [];
}

async function probe(url, kind) {
  // Check a candidate without buffering the whole file or following redirects.
  const response = await fetch(url, {
    credentials: "omit",
    redirect: "error",
    headers: { Range: "bytes=0-511" },
    signal: AbortSignal.timeout(12000),
  });
  const type = response.headers
    .get("Content-Type")
    ?.split(";")[0]
    .trim()
    .toLowerCase();
  await response.body?.cancel();
  if (!response.ok) throw new Error("Media returned HTTP " + response.status);
  if (
    type &&
    type !== "application/octet-stream" &&
    (!type.startsWith(kind + "/") || type === "image/svg+xml")
  )
    throw new Error("Unexpected media format.");
  return type;
}
function finish(id, state, err) {
  const job = pending.get(id);
  if (!job || state === "in_progress") return;
  pending.delete(id);
  if (state === "complete") job.resolve();
  else job.reject(new Error(err || "Download interrupted."));
}
browser.downloads.onChanged.addListener((change) => {
  if (change.state)
    finish(change.id, change.state.current, change.error?.current);
});
browser.downloads.onErased.addListener((id) =>
  finish(id, "interrupted", "Download removed."),
);
async function download(url, filename) {
  const id = await browser.downloads.download({
    url,
    filename,
    conflictAction: "uniquify",
    saveAs: false,
  });
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    // A small file may have finished between starting and recording its id.
    browser.downloads.search({ id }).then(
      ([d]) => finish(id, d?.state, d?.error),
      (err) => finish(id, "interrupted", err.message),
    );
  });
}
async function fingerprint(key) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(key),
  );
  return Array.from(new Uint8Array(bytes).slice(0, 16), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
function remember(key) {
  const update = async () => {
    const { recent = [] } = await browser.storage.local.get("recent");
    await browser.storage.local.set({
      recent: [key, ...recent.filter((v) => v !== key)].slice(0, 2000),
    });
  };
  writes = writes.then(update, update);
  return writes;
}
async function saveOne(post, asset, idx, count, folder, force) {
  const key = await fingerprint(post.site + "/" + asset.key);
  if (active.has(key)) {
    await active.get(key);
    return "skipped";
  }
  const work = (async () => {
    const { recent = [] } = await browser.storage.local.get("recent");
    if (!force && recent.includes(key)) return "skipped";
    let failure;
    for (const url of asset.urls) {
      let mime;
      try {
        mime = await probe(url, asset.kind);
      } catch (err) {
        failure = err;
        continue;
      }
      await download(url, pathFor(folder, post, idx, count, url, mime));
      await remember(key);
      return "saved";
    }
    throw failure || new Error("No downloadable file found.");
  })();
  active.set(key, work);
  try {
    return await work;
  } finally {
    active.delete(key);
  }
}
async function save(post, force) {
  let extra = [],
    error;
  try {
    extra = await remote(post);
  } catch (e) {
    error = e.message;
  }
  const assets = dedupe([...post.items, ...extra]);
  const { folders = {} } = await browser.storage.local.get("folders");
  const result = { saved: 0, skipped: 0, failed: 0 };
  if (!assets.length)
    throw new Error(
      error ||
        "No direct media found. Open the post or play the video and try again.",
    );
  for (const [idx, asset] of assets.entries()) {
    try {
      const status = await saveOne(
        post,
        asset,
        idx,
        assets.length,
        folders[post.site],
        force,
      );
      result[status]++;
    } catch (e) {
      result.failed++;
      result.error = e.message;
      if (/cancel/i.test(e.message)) break;
    }
  }
  if (post.needsVideo && !assets.some((a) => a.kind === "video"))
    result.error = error || "No downloadable video found.";
  return result;
}
export function sanitizePost(post, sender) {
  const site = siteOf(sender.url);
  if (
    !site ||
    sender.frameId !== 0 ||
    !sender.tab ||
    site !== post?.site ||
    !Array.isArray(post.items) ||
    post.items.length > 100
  )
    throw new Error("Unsupported download request.");
  const items = post.items.map((asset) => {
    if (!["video", "image"].includes(asset.kind) || !Array.isArray(asset.urls))
      return;
    const urls = asset.urls
      .slice(0, 16)
      .filter(
        (v) =>
          typeof v === "string" &&
          v.length < 8192 &&
          kindOf(site, v) === asset.kind,
      );
    return item(site, asset.kind, urls);
  });
  return {
    site,
    id: String(post.id || "").slice(0, 50),
    title: String(post.title || "").slice(0, 180),
    items: dedupe(items),
    redgifs: String(post.redgifs || ""),
    needsVideo: Boolean(post.needsVideo),
  };
}
browser.runtime.onMessage.addListener((message, sender) => {
  if (message?.type !== "download") return;
  return Promise.resolve()
    .then(() =>
      save(sanitizePost(message.post, sender), message.force === true),
    )
    .catch((e) => ({ error: e.message }));
});
