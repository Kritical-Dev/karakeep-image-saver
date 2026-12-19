import { siteOf } from "./sites.js";
import { item, dedupe, pathFor, xMedia } from "./media.js";

const active = new Map();
const timeout = 12000;

function request(url, method, headers = {}) {
  return new Promise((resolve, reject) => {
    GM_xmlhttpRequest({
      method,
      url,
      headers,
      anonymous: true,
      redirect: "error",
      timeout,
      onload: (response) => {
        if (response.status < 200 || response.status >= 300) {
          reject(new Error("Media returned HTTP " + response.status));
        } else resolve(response);
      },
      onerror: () => reject(new Error("Could not reach the media host.")),
      ontimeout: () => reject(new Error("The media request timed out.")),
      onabort: () => reject(new Error("Request cancelled.")),
    });
  });
}
async function json(url, headers) {
  const response = await request(url, "GET", headers);
  return JSON.parse(response.responseText);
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

// Probe only the headers. A range probe covers CDNs that reject HEAD.
async function probe(url, kind) {
  let response;
  try {
    response = await request(url, "HEAD");
  } catch (err) {
    if (!/HTTP (403|405|501)$/.test(err.message)) throw err;
    response = await request(url, "GET", { Range: "bytes=0-511" });
  }
  const type = response.responseHeaders
    ?.match(/^content-type:\s*([^;\s]+)/im)?.[1]
    .toLowerCase();
  if (
    !type ||
    (type !== "application/octet-stream" &&
      (!type.startsWith(kind + "/") || type === "image/svg+xml"))
  )
    throw new Error("Unexpected media format.");
  return type;
}
function transfer(url, name) {
  return new Promise((resolve, reject) => {
    GM_download({
      url,
      name,
      saveAs: false,
      conflictAction: "uniquify",
      anonymous: true,
      onload: () => resolve(),
      ontimeout: () => reject(new Error("Download timed out.")),
      onerror: (e) => {
        const help = {
          not_enabled: "Enable downloads in Tampermonkey settings.",
          not_permitted: "Allow Tampermonkey to download files.",
          not_supported: "Choose Browser API download mode in Tampermonkey.",
          not_whitelisted:
            "Allow ." +
            name.split(".").pop() +
            " in Tampermonkey’s file extension list.",
        };
        const cancelled = /cancel/i.test(JSON.stringify(e));
        reject(
          new Error(
            cancelled
              ? "Download cancelled."
              : help[e?.error] || "Download interrupted.",
          ),
        );
      },
    });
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
function recent() {
  const keys = GM_getValue("recent", []);
  return Array.isArray(keys) ? keys : [];
}
function remember(key) {
  GM_setValue(
    "recent",
    [key, ...recent().filter((k) => k !== key)].slice(0, 2000),
  );
}
// A single FIFO limit per tab, including clicks on different posts. Hand a
// free slot directly to the oldest waiter to avoid a burst on completion.
const limit = 3;
let running = 0;
const queue = [];
async function withSlot(task) {
  if (running < limit) running++;
  else await new Promise((resolve) => queue.push(resolve));
  try {
    return await task();
  } finally {
    if (queue.length) queue.shift()();
    else running--;
  }
}

async function saveOne(post, asset, idx, count, folder, force) {
  const key = await fingerprint(post.site + "/" + asset.key);
  if (active.has(key)) {
    await active.get(key);
    return "skipped";
  }
  const work = (async () => {
    if (!force && recent().includes(key)) return "skipped";
    let failure;
    for (const url of asset.urls) {
      let mime;
      try {
        mime = await probe(url, asset.kind);
      } catch (err) {
        failure = err;
        continue;
      }
      await transfer(url, pathFor(folder, post, idx, count, url, mime));
      remember(key);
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

function validate(post) {
  const site = siteOf(location.href);
  if (
    !site ||
    post?.site !== site ||
    !Array.isArray(post.items) ||
    post.items.length > 100
  )
    throw new Error("Unsupported download request.");
  // Always derive the key and filenames here, even for data from page metadata.
  const items = post.items.map((asset) => {
    if (!["video", "image"].includes(asset?.kind) || !Array.isArray(asset.urls))
      return;
    return item(
      site,
      asset.kind,
      asset.urls
        .slice(0, 16)
        .filter((url) => typeof url === "string" && url.length < 8192),
    );
  });
  return {
    site,
    items: dedupe(items),
    title: String(post.title || "").slice(0, 180),
    id: String(post.id || "").slice(0, 50),
    redgifs: String(post.redgifs || ""),
    needsVideo: !!post.needsVideo,
  };
}
export async function download(input, force = false, onProgress) {
  const post = validate(input);
  let extra = [],
    error;
  try {
    extra = await remote(post);
  } catch (e) {
    error = e.message;
  }
  const assets = dedupe([...post.items, ...extra]);
  const folder = GM_getValue("folder." + post.site, post.site);
  const result = { saved: 0, skipped: 0, failed: 0 };
  if (!assets.length)
    throw new Error(
      error ||
        "No direct media found. Open the post or play the video and try again.",
    );
  let next = 0,
    completed = 0,
    halted = false;
  async function worker(firstOnly = false) {
    while (!halted && next < assets.length) {
      const idx = next++;
      await withSlot(async () => {
        if (halted) return;
        try {
          const status = await saveOne(
            post,
            assets[idx],
            idx,
            assets.length,
            folder,
            force,
          );
          result[status]++;
        } catch (e) {
          result.failed++;
          if (!halted) result.error = e.message;
          if (/cancel|Tampermonkey/i.test(e.message)) halted = true;
        }
        completed++;
        if (assets.length > 1) onProgress?.(completed, assets.length);
      });
      if (firstOnly) return;
    }
  }
  // Resolve the first download before fanning out so a permission refusal
  // or an immediate cancel doesn't launch the rest of the gallery.
  await worker(true);
  if (!halted && next < assets.length) {
    const width = assets.some((a) => a.kind === "video")
      ? 1
      : Math.min(limit, assets.length - next);
    await Promise.all(Array.from({ length: width }, () => worker()));
  }
  if (post.needsVideo && !assets.some((a) => a.kind === "video"))
    result.error = error || "No downloadable video found.";
  return result;
}
