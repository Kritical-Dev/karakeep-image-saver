// ==UserScript==
// @name         Social Downloads
// @namespace    kritical-dev.social-downloads
// @version      2.1.0
// @description  Download photos, galleries and videos from Reddit, X, Instagram and Pinterest.
// @license      AGPL-3.0-or-later
// @run-at       document-idle
// @noframes
// @match        https://*.reddit.com/*
// @match        https://*.x.com/*
// @match        https://*.twitter.com/*
// @match        https://*.instagram.com/*
// @match        https://*.pinterest.com/*
// @match        https://*.pinterest.ca/*
// @match        https://*.pinterest.co.uk/*
// @match        https://*.pinterest.com.au/*
// @match        https://*.pinterest.de/*
// @match        https://*.pinterest.fr/*
// @match        https://*.pinterest.es/*
// @match        https://*.pinterest.it/*
// @match        https://*.pinterest.jp/*
// @match        https://*.pinterest.co.kr/*
// @match        https://*.pinterest.ch/*
// @match        https://*.pinterest.co.nz/*
// @match        https://*.pinterest.pt/*
// @match        https://*.pinterest.se/*
// @match        https://*.pinterest.at/*
// @match        https://*.pinterest.ph/*
// @match        https://*.pinterest.co.in/*
// @match        https://*.pinterest.cl/*
// @match        https://*.pinterest.com.mx/*
// @match        https://*.pinterest.com.br/*
// @connect      api.redgifs.com
// @connect      cdn.syndication.twimg.com
// @connect      cdninstagram.com
// @connect      fbcdn.net
// @connect      files.redgifs.com
// @connect      i.redd.it
// @connect      media.redgifs.com
// @connect      packaged-media.redd.it
// @connect      pbs.twimg.com
// @connect      pinimg.com
// @connect      preview.redd.it
// @connect      v.redd.it
// @connect      video.twimg.com
// @grant        GM_download
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// ==/UserScript==
// Generated from src/ by npm run build.
"use strict";
(() => {
  // src/feed.js
  function within(root, selector) {
    const children = root.querySelectorAll(selector);
    return root === document || !root.matches(selector) ? children : [root, ...children];
  }
  var redditCard = 'shreddit-post,.thing.link[data-fullname^="t3_"]';
  var pinCard = '[data-test-id="pin"],[data-test-id="pinWrapper"],[data-test-id="closeup-container"],[data-test-id="pin-closeup-image"],[data-grid-item],a[href*="/pin/"]';
  var instagramLink = 'main a[href*="/p/"],main a[href*="/reel/"]';
  var cards = {
    reddit: redditCard,
    x: 'article,[role="dialog"]',
    instagram: "article," + instagramLink,
    pinterest: pinCard
  };
  function observeFeed(site2, scan2) {
    const selector = cards[site2];
    const pending = /* @__PURE__ */ new Set();
    let full = false, scheduled = null, url = location.href;
    function flush() {
      scheduled = null;
      const roots = full || url !== location.href ? null : [...pending].filter((n) => n.isConnected);
      pending.clear();
      full = false;
      url = location.href;
      scan2(roots);
    }
    function schedule() {
      if (scheduled === null) scheduled = requestAnimationFrame(flush);
    }
    function refresh() {
      full = true;
      schedule();
    }
    function mark(node) {
      if (full || !node.isConnected) return;
      let card = node.closest(selector);
      if (site2 === "instagram" && card) card = card.closest("article") || card;
      if (card) pending.add(card);
      else if (site2 === "instagram" || site2 === "pinterest") {
        if (node.matches("img,video,source,svg,[role=button]") || node.querySelector("img,video,svg"))
          full = true;
      }
      if (card || full) schedule();
    }
    function changes(records) {
      if (url !== location.href) return refresh();
      for (const r of records) {
        if (full) return;
        if (r.type === "attributes") {
          mark(r.target);
          continue;
        }
        if (r.removedNodes.length && [...r.removedNodes].some((n) => n.nodeType === 1)) {
          schedule();
          if (r.target.closest(selector)) mark(r.target);
          else if (site2 === "instagram" || site2 === "pinterest") {
            for (const node of r.removedNodes) {
              if (node.nodeType === 1 && (node.matches("img,video,svg,[data-social-download]") || node.querySelector("img,video,svg")))
                return refresh();
            }
          }
        }
        for (const node of r.addedNodes) {
          if (node.nodeType !== 1 || node.hasAttribute("data-social-download"))
            continue;
          if (node.closest(selector)) mark(node);
          else if (node.querySelector(selector)) {
            pending.add(node);
            schedule();
          } else if (site2 === "instagram" || site2 === "pinterest") mark(node);
        }
      }
    }
    const observer = new MutationObserver(changes);
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        "src",
        "srcset",
        "href",
        "hidden",
        "view-type",
        "post-type",
        "content-href",
        "data-lazy-src",
        "data-src",
        "data-srcset",
        "data-lazy-srcset",
        "packaged-media-json",
        "permalink",
        "data-testid",
        "data-test-id",
        "aria-label",
        "slot",
        "post-title",
        "data-url",
        "role"
      ]
    });
    for (const event of ["loadedmetadata", "load"])
      window.addEventListener(
        event,
        (e) => {
          if (e.target.matches?.("img,video,source")) mark(e.target);
        },
        true
      );
    for (const event of ["popstate", "resize", "hashchange"])
      window.addEventListener(event, refresh);
    window.addEventListener("pageshow", (e) => {
      if (e.persisted) refresh();
    });
    window.addEventListener(
      "scroll",
      () => {
        if (url !== location.href) refresh();
      },
      { passive: true }
    );
    return (force = false) => {
      changes(observer.takeRecords());
      if (scheduled !== null) cancelAnimationFrame(scheduled);
      if (force) full = true;
      if (full || scheduled !== null) flush();
    };
  }

  // src/control.css
  var control_default = `/* Keep page styles out of the button but inherit the site's palette. */
:host {
  display: inline-flex;
  position: relative;
  flex: none;
  align-self: center;
  vertical-align: middle;
  margin: 0;
  padding: 0;
  line-height: 0;
  color: inherit;
  pointer-events: auto;
  z-index: 1;
}
button {
  --size: 32px;
  --icon: 18px;
  --hover: color-mix(in srgb, currentColor 10%, transparent);
  display: grid;
  place-items: center;
  box-sizing: border-box;
  width: var(--size);
  height: var(--size);
  border: 0;
  border-radius: 50%;
  padding: 0;
  color: inherit;
  background: transparent;
  cursor: pointer;
  transition:
    background-color 120ms,
    color 120ms,
    opacity 120ms;
}
svg {
  width: var(--icon);
  height: var(--icon);
  display: block;
}
button:enabled:hover {
  background: var(--hover);
}
button:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: 1px;
}

/* The two Reddit slots live at opposite ends of a flex row with its own gap. */
:host([data-social-download="reddit"]) {
  order: -1;
  z-index: 4;
}
:host([data-social-download="reddit"]) button {
  --hover: var(--color-secondary-background-hover, #dde3e6);
  color: var(--color-secondary-onBackground, #0f1a1c);
  background-color: var(--color-secondary-background, #e5ebee);
}
:host([data-social-download="reddit"]) button:enabled:hover {
  background-color: var(--hover);
}
:host([data-social-download="old-reddit"]) button {
  --size: 18px;
  --icon: 14px;
  color: #888;
}
:host([data-social-download="old-reddit"]) button:enabled:hover {
  color: #369;
}

/* X mixes top-aligned and centered icons. Keep the full hit area centered
   without letting the 36px button increase the action row's line height. */
:host([data-social-download="x"]) {
  height: min(1em, 19px);
  align-items: center;
  overflow: visible;
}
:host([data-social-download="x"]) button {
  --size: 36px;
  --icon: 19px;
  color: var(--x-fg-secondary, #788692);
}
:host([data-social-download="x"]) button:enabled:hover {
  color: #1d9bf0;
  background: rgb(29 155 240 / 12%);
}

:host([data-social-download="instagram"]) button {
  --size: 40px;
  --icon: 24px;
  --hover: transparent;
}
:host([data-social-download="instagram"]) button:enabled:hover {
  opacity: 0.65;
}
:host([data-social-download="pinterest"]) button {
  --size: 48px;
  --icon: 24px;
  border-radius: 16px;
  color: var(--color-text-default, inherit);
}
:host([data-social-download="pinterest"]) path {
  stroke-width: 2.3;
}

/* These controls are out of flow. They cannot add a row to a grid card. */
:host([data-corner]) {
  position: absolute;
  inset: 8px auto auto 8px;
  z-index: 4;
}
/* Align the visible glyph with Instagram's carousel badge, 8px from the edge. */
:host([data-corner][data-social-download="instagram"]) {
  inset: 0 auto auto 0;
}
:host([data-corner][data-social-download="instagram"]) button {
  --size: 36px;
  --icon: 20px;
  color: white;
}
:host([data-corner][data-social-download="instagram"]) button:enabled:hover {
  opacity: 1;
  background: rgb(0 0 0 / 40%);
}
:host([data-corner][data-social-download="pinterest"]) button {
  --size: 36px;
  --icon: 20px;
  border-radius: 12px;
  color: #191919;
  background: rgb(255 255 255 / 94%);
}
:host([data-corner][data-social-download="pinterest"]) button:enabled:hover {
  background: #e9e9e9;
}
button[data-state="done"] svg {
  color: light-dark(#08754c, #59d7a6);
}
button[data-state="error"] svg {
  color: light-dark(#bd261b, #ff8279);
}
:host([data-corner][data-social-download="instagram"]) svg {
  color-scheme: dark;
  filter: drop-shadow(0 1px 2px rgb(0 0 0 / 85%));
}
:host([data-corner][data-social-download="pinterest"]) svg {
  color-scheme: light;
}
button:disabled {
  cursor: progress;
}
@media (prefers-reduced-motion: no-preference) {
  button:disabled svg {
    animation: rotate 1s linear infinite;
  }
  @keyframes rotate {
    to {
      transform: rotate(360deg);
    }
  }
}
`;

  // src/icon.js
  var glyphs = {
    ready: "M12 3v12m-5-5 5 5 5-5M3 15v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4",
    busy: "M20 12a8 8 0 1 1-8-8",
    done: "m4 12 5 5L20 6",
    error: "M12 4v10m0 5v1"
  };
  function icon(state = "ready") {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(svg.namespaceURI, "path");
    for (const [key, value] of Object.entries({
      d: glyphs[state],
      fill: "none",
      stroke: "currentColor",
      "stroke-width": 2,
      "stroke-linecap": "round",
      "stroke-linejoin": "round"
    }))
      path.setAttribute(key, value);
    svg.append(path);
    return svg;
  }

  // src/sites.js
  var domains = {
    reddit: ["reddit.com"],
    x: ["x.com", "twitter.com"],
    instagram: ["instagram.com"],
    pinterest: [
      "pinterest.com",
      "pinterest.ca",
      "pinterest.co.uk",
      "pinterest.com.au",
      "pinterest.de",
      "pinterest.fr",
      "pinterest.es",
      "pinterest.it",
      "pinterest.jp",
      "pinterest.co.kr",
      "pinterest.ch",
      "pinterest.co.nz",
      "pinterest.pt",
      "pinterest.se",
      "pinterest.at",
      "pinterest.ph",
      "pinterest.co.in",
      "pinterest.cl",
      "pinterest.com.mx",
      "pinterest.com.br"
    ]
  };
  var names = {
    reddit: "Reddit",
    x: "X",
    instagram: "Instagram",
    pinterest: "Pinterest"
  };
  function asURL(value) {
    if (!value) return;
    try {
      const url = value instanceof URL ? value : new URL(value);
      if (url.protocol === "https:" && !url.username && !url.password && !url.port)
        return url;
    } catch {
    }
  }
  function siteOf(value) {
    const host = asURL(value)?.hostname;
    if (!host) return;
    return Object.keys(domains).find(
      (site2) => domains[site2].some((d) => host === d || host.endsWith("." + d))
    );
  }
  var cdns = {
    reddit: [
      "i.redd.it",
      "preview.redd.it",
      "v.redd.it",
      "packaged-media.redd.it",
      "media.redgifs.com",
      "files.redgifs.com"
    ],
    pinterest: ["*.pinimg.com"],
    instagram: ["*.cdninstagram.com", "*.fbcdn.net"],
    x: ["pbs.twimg.com", "video.twimg.com"]
  };
  var matches = Object.values(domains).flat().map((host) => "https://*." + host + "/*");
  function kindOf(site2, value) {
    const url = asURL(value);
    if (!url || !Object.hasOwn(cdns, site2)) return;
    const { hostname: host, pathname: path } = url;
    if (!cdns[site2].some(
      (d) => d.startsWith("*.") ? host.endsWith(d.slice(1)) : host === d
    ))
      return;
    if (host.endsWith(".fbcdn.net") && !/^(?:scontent|video|instagram)/.test(host))
      return;
    if (site2 === "x" && host === "pbs.twimg.com" && !path.startsWith("/media/"))
      return;
    if (/\.(?:m3u8|mpd|m4s|ts)$/i.test(path)) return;
    if (/\.(?:mp4|webm|m4v|mov)$/i.test(path) || url.searchParams.get("format") === "mp4" || /\/m2-res_/.test(path))
      return "video";
    if (["v.redd.it", "packaged-media.redd.it", "video.twimg.com"].includes(host) || host.endsWith(".redgifs.com"))
      return;
    if (/\.(?:jpe?g|avif|png|webp|gif)$/i.test(path) || host === "pbs.twimg.com" && /^\/media\/[\w-]+$/.test(path))
      return "image";
  }

  // src/media.js
  function unique(list) {
    return [...new Set(list.filter(Boolean))];
  }
  function unescapeUrl(value) {
    return String(value || "").replace(/&amp;|\\u0026/g, "&").replace(/\\\//g, "/");
  }
  function expand(site2, src, url, kind) {
    if (site2 === "reddit" && url.hostname === "preview.redd.it" && kind === "image") {
      const name = url.pathname.match(
        /^\/(?:[\w-]+-v0-)?([\w-]+\.(?:png|jpe?g|gif|webp))$/i
      )?.[1];
      if (name) return unique(["https://i.redd.it/" + name, src]);
    }
    if (site2 === "pinterest" && /^\/\d+x(?:\d+)?(?:_[a-z]+)?\//i.test(url.pathname)) {
      return unique([
        ...["originals", "1200x", "736x", "474x"].map(
          (size) => src.replace(url.pathname, url.pathname.replace(/^\/[^/]+/, "/" + size))
        ),
        src
      ]);
    }
    if (site2 === "x" && url.hostname === "pbs.twimg.com") {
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
        src
      ]);
    }
    return [src];
  }
  function item(site2, kind, sources) {
    const choices = /* @__PURE__ */ new Set();
    let first;
    for (const src of unique(sources.map(unescapeUrl))) {
      const url = asURL(src);
      if (!url || kindOf(site2, url) !== kind) continue;
      if (!first) {
        const options = expand(site2, src, url, kind);
        first = options[0] === src ? url : asURL(options[0]);
        for (const option of options) choices.add(option);
      } else choices.add(src);
      if (choices.size >= 16) break;
    }
    if (!first) return;
    const urls = [...choices];
    return { kind, urls, key: first.hostname + first.pathname };
  }
  function dedupe(items) {
    const map = /* @__PURE__ */ new Map();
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
  function imageItem(site2, img) {
    const formats = ["srcset", "data-srcset", "data-lazy-srcset"].flatMap(
      (key) => {
        const attr = img.getAttribute(key);
        if (!attr) return [];
        return attr.split(/,(?=\s|https?:\/\/)/i).map((v) => {
          const [url, width] = v.trim().split(/\s+/);
          return { url, width: parseFloat(width) || 0 };
        });
      }
    );
    const ordered = formats.sort((a, b) => b.width - a.width).map((v) => v.url);
    return item(site2, "image", [
      ...ordered,
      img.currentSrc,
      img.src,
      img.getAttribute("data-lazy-src"),
      img.getAttribute("data-src")
    ]);
  }
  function videoItem(site2, scope) {
    const urls = [];
    for (const video2 of scope.querySelectorAll("video,source")) {
      urls.push(video2.currentSrc, video2.src);
    }
    return item(site2, "video", urls);
  }
  function bestVideo(site2, records) {
    const selected = records.map((v) => v?.source ?? v).filter(Boolean).map((v) => ({
      url: v.url || v.src,
      score: Number(v.bitrate) || Number(v.dimensions?.height || v.height || 0) * Number(v.dimensions?.width || v.width || 0)
    })).sort((a, b) => b.score - a.score);
    return item(
      site2,
      "video",
      selected.map((v) => v.url)
    );
  }
  function redditListing(json2) {
    const post = json2?.[0]?.data?.children?.[0]?.data;
    if (!post) return [];
    const source = post.crosspost_parent_list?.[0] || post;
    const stream = source.secure_media?.reddit_video || source.media?.reddit_video || source.preview?.reddit_video_preview;
    if (stream) return dedupe([item("reddit", "video", [stream.fallback_url])]);
    if (source.gallery_data?.items) {
      return dedupe(
        source.gallery_data.items.map(({ media_id: id }) => {
          const asset = source.media_metadata?.[id]?.s;
          return asset?.mp4 ? item("reddit", "video", [asset.mp4]) : item("reddit", "image", [asset?.u, asset?.gif]);
        })
      );
    }
    return dedupe([
      item("reddit", "image", [source.url_overridden_by_dest, source.url])
    ]);
  }
  function instagramMedia(info) {
    const media = info?.items?.[0] || info;
    if (!media) return [];
    return dedupe(
      (media.carousel_media || [media]).map((slide) => {
        const videos = slide.video_versions || slide.video_resources || [];
        if (videos.length || slide.video_url)
          return bestVideo("instagram", [...videos, { url: slide.video_url }]);
        const candidates = slide.image_versions2?.candidates || slide.display_resources || [];
        return item("instagram", "image", [
          ...candidates.slice().sort(
            (a, b) => (b.width || b.config_width) - (a.width || a.config_width)
          ).map((v) => v.url || v.src),
          slide.display_url
        ]);
      })
    );
  }
  function instagramGallery(code, scripts) {
    if (!/^[\w-]{5,16}$/.test(code || "")) return [];
    for (const script of scripts) {
      const text = script.textContent;
      if (text.length > 5e6 || !text.includes(code) || !text.includes('"carousel_media"'))
        continue;
      try {
        const stack = [JSON.parse(text)];
        while (stack.length) {
          const value = stack.pop();
          if (value.code === code && Array.isArray(value.carousel_media) && value.carousel_media.length > 1 && value.carousel_media.length <= 100) {
            const files = instagramMedia(value);
            if (files.length === value.carousel_media.length) return files;
          }
          for (const child of Object.values(value)) {
            if (child && typeof child === "object") stack.push(child);
          }
        }
      } catch {
      }
    }
    return [];
  }
  function instagramId(code) {
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    if (!/^[\w-]{5,16}$/.test(code)) return;
    let n = 0n;
    for (const c of code) n = n * 64n + BigInt(chars.indexOf(c));
    return String(n);
  }
  function xMedia(json2) {
    return dedupe(
      (json2?.mediaDetails || []).map(
        (media) => media.type === "photo" ? item("x", "image", [media.media_url_https]) : bestVideo("x", media.video_info?.variants || [])
      )
    );
  }
  function cleanName(value, limit2 = 96) {
    const name = String(value ?? "").normalize("NFKC").replace(/[<>:"/\\|?*\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim().replace(/^[. ]+/, "");
    const encoder = new TextEncoder();
    let bytes = 0;
    return [...name].slice(0, limit2).filter((c) => (bytes += encoder.encode(c).length) <= limit2 * 1.75).join("").replace(/[. ]+$/, "").replace(/^(con|aux|nul|prn|com\d|lpt\d)(\.|$)/i, "_$1$2");
  }
  function pathFor(folder, post, idx, count, url, mime) {
    const src = asURL(url);
    const suffix = src.pathname.match(/\.(png|jpe?g|gif|webp|avif|mov|webm|mp4|m4v)$/i)?.[1] || src.searchParams.get("format");
    const known = {
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/gif": "gif",
      "image/webp": "webp",
      "image/avif": "avif",
      "video/mp4": "mp4",
      "video/webm": "webm",
      "video/quicktime": "mov"
    };
    const ext = known[mime] || (/^(png|jpe?g|gif|webp|avif|mov|webm|mp4|m4v)$/i.test(suffix) ? suffix.toLowerCase() : kindOf(post.site, url) === "video" ? "mp4" : "jpg");
    const stem = cleanName(post.title) || post.site;
    const id = cleanName(post.id, 32);
    const seq = count > 1 ? "-" + String(idx + 1).padStart(2, "0") : "";
    return [
      cleanName(folder, 48) || post.site,
      stem + (id ? " - " + id : "") + seq + "." + ext
    ].join("/");
  }

  // src/download.js
  var active = /* @__PURE__ */ new Map();
  var timeout = 12e3;
  function request(url, method, headers = {}) {
    return new Promise((resolve2, reject) => {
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
          } else resolve2(response);
        },
        onerror: () => reject(new Error("Could not reach the media host.")),
        ontimeout: () => reject(new Error("The media request timed out.")),
        onabort: () => reject(new Error("Request cancelled."))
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
        { Authorization: "Bearer " + token }
      );
      return [item("reddit", "video", [gif?.urls?.hd, gif?.urls?.sd])];
    }
    if (post.site === "x" && post.needsVideo && /^\d{5,24}$/.test(post.id)) {
      const token = (Number(post.id) / 1e15 * Math.PI).toString(6).replace(/(0+|\.)/g, "");
      const data = await json(
        "https://cdn.syndication.twimg.com/tweet-result?id=" + post.id + "&lang=en&token=" + token
      );
      return xMedia(data);
    }
    return [];
  }
  async function probe(url, kind) {
    let response;
    try {
      response = await request(url, "HEAD");
    } catch (err) {
      if (!/HTTP (403|405|501)$/.test(err.message)) throw err;
      response = await request(url, "GET", { Range: "bytes=0-511" });
    }
    const type = response.responseHeaders?.match(/^content-type:\s*([^;\s]+)/im)?.[1].toLowerCase();
    if (!type || type !== "application/octet-stream" && (!type.startsWith(kind + "/") || type === "image/svg+xml"))
      throw new Error("Unexpected media format.");
    return type;
  }
  function transfer(url, name) {
    return new Promise((resolve2, reject) => {
      GM_download({
        url,
        name,
        saveAs: false,
        conflictAction: "uniquify",
        anonymous: true,
        onload: () => resolve2(),
        ontimeout: () => reject(new Error("Download timed out.")),
        onerror: (e) => {
          const help = {
            not_enabled: "Enable downloads in Tampermonkey settings.",
            not_permitted: "Allow Tampermonkey to download files.",
            not_supported: "Choose Browser API download mode in Tampermonkey.",
            not_whitelisted: "Allow ." + name.split(".").pop() + " in Tampermonkey\u2019s file extension list."
          };
          const cancelled = /cancel/i.test(JSON.stringify(e));
          reject(
            new Error(
              cancelled ? "Download cancelled." : help[e?.error] || "Download interrupted."
            )
          );
        }
      });
    });
  }
  async function fingerprint(key) {
    const bytes = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(key)
    );
    return Array.from(
      new Uint8Array(bytes).slice(0, 16),
      (b) => b.toString(16).padStart(2, "0")
    ).join("");
  }
  function recent() {
    const keys = GM_getValue("recent", []);
    return Array.isArray(keys) ? keys : [];
  }
  function remember(key) {
    GM_setValue(
      "recent",
      [key, ...recent().filter((k) => k !== key)].slice(0, 2e3)
    );
  }
  var limit = 3;
  var running = 0;
  var queue = [];
  async function withSlot(task) {
    if (running < limit) running++;
    else await new Promise((resolve2) => queue.push(resolve2));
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
    const site2 = siteOf(location.href);
    if (!site2 || post?.site !== site2 || !Array.isArray(post.items) || post.items.length > 100)
      throw new Error("Unsupported download request.");
    const items = post.items.map((asset) => {
      if (!["video", "image"].includes(asset?.kind) || !Array.isArray(asset.urls))
        return;
      return item(
        site2,
        asset.kind,
        asset.urls.slice(0, 16).filter((url) => typeof url === "string" && url.length < 8192)
      );
    });
    return {
      site: site2,
      items: dedupe(items),
      title: String(post.title || "").slice(0, 180),
      id: String(post.id || "").slice(0, 50),
      redgifs: String(post.redgifs || ""),
      needsVideo: !!post.needsVideo
    };
  }
  async function download(input, force = false, onProgress) {
    const post = validate(input);
    let extra = [], error;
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
        error || "No direct media found. Open the post or play the video and try again."
      );
    let next = 0, completed = 0, halted = false;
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
              force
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
    await worker(true);
    if (!halted && next < assets.length) {
      const width = assets.some((a) => a.kind === "video") ? 1 : Math.min(limit, assets.length - next);
      await Promise.all(Array.from({ length: width }, () => worker()));
    }
    if (post.needsVideo && !assets.some((a) => a.kind === "video"))
      result.error = error || "No downloadable video found.";
    return result;
  }

  // src/panel.css
  var panel_default = ":host {\n  all: initial;\n}\n* {\n  box-sizing: border-box;\n}\ndialog {\n  font:\n    14px/1.45 system-ui,\n    sans-serif;\n  color: #172f2c;\n  background: #f5f8f7;\n  --paper: white;\n  --border: #d6e3df;\n  --hint: #516a64;\n  --accent: #11634f;\n  --soft: #ddf3ea;\n  position: fixed;\n  inset: 0;\n  margin: auto;\n  width: min(416px, 94vw);\n  max-height: 90dvh;\n  overflow: auto;\n  overscroll-behavior: contain;\n  padding: 0;\n  border: 1px solid var(--border);\n  border-radius: 20px;\n  box-shadow: 0 18px 70px #091f263d;\n  text-align: left;\n}\ndialog::backdrop {\n  background: #071d2866;\n}\nheader,\n.line,\n.entry {\n  display: flex;\n  align-items: center;\n  gap: 10px;\n}\nheader,\ndetails {\n  padding: 18px 20px;\n  background: var(--paper);\n}\nheader {\n  border-bottom: 1px solid var(--border);\n}\n.brand {\n  background: #11634f;\n  border-radius: 12px;\n  padding: 9px;\n  color: white;\n}\n.brand svg {\n  width: 22px;\n  height: 22px;\n}\nh1,\nh2,\np {\n  margin: 0;\n}\nh1 {\n  font-size: 17px;\n  letter-spacing: -0.45px;\n}\nh2 {\n  font-size: 14px;\n  font-weight: 650;\n}\n#site,\n.caption,\np,\nlabel,\n#status {\n  color: var(--hint);\n  font-size: 13px;\n}\nmain {\n  padding: 16px 20px;\n}\n#count {\n  background: var(--soft);\n  color: var(--accent);\n  padding: 1px 8px;\n  border-radius: 12px;\n  font-size: 12px;\n  font-weight: 700;\n}\n#posts {\n  max-height: min(320px, 36dvh);\n  overflow: auto;\n  margin: 10px 0;\n}\n.entry {\n  padding: 10px 12px;\n  background: var(--paper);\n  border-radius: 11px;\n  border: 1px solid var(--border);\n  margin-bottom: 6px;\n}\n.entry:last-child {\n  margin: 0;\n}\n.entry div {\n  min-width: 0;\n}\n.title {\n  font-weight: 560;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\nbutton,\nsummary,\nselect {\n  cursor: pointer;\n}\nbutton,\nselect,\ninput {\n  font: inherit;\n  color: inherit;\n  border: 1px solid var(--border);\n  background: var(--paper);\n  border-radius: 9px;\n  padding: 8px 11px;\n}\nbutton {\n  display: flex;\n  justify-content: center;\n  align-items: center;\n  flex: none;\n  font-weight: 600;\n  font-size: 13px;\n  color: var(--accent);\n}\n.entry button,\n#refresh,\n#close {\n  margin-left: auto;\n  padding: 9px;\n  border: 0;\n  background: var(--soft);\n}\n#refresh,\n#close {\n  background: transparent;\n}\n#close {\n  font: 24px/1 system-ui;\n  color: var(--hint);\n}\nbutton:enabled:hover,\nbutton:focus-visible {\n  outline: 1px solid var(--accent);\n  outline-offset: -2px;\n}\nbutton:disabled {\n  cursor: default;\n  opacity: 0.6;\n}\n#all {\n  width: 100%;\n  background: #11634f;\n  color: white;\n  border: none;\n  padding: 12px;\n}\n#all:focus-visible {\n  outline-color: white;\n  outline-offset: -4px;\n}\nsvg {\n  width: 18px;\n  height: 18px;\n  display: block;\n}\np:not(:empty),\n#status:not(:empty) {\n  margin: 12px 0;\n}\ndetails {\n  border-top: 1px solid var(--border);\n  font-size: 13px;\n}\nsummary {\n  font-weight: 600;\n}\nlabel {\n  display: block;\n  margin: 12px 0 4px;\n}\nselect,\ninput {\n  width: 100%;\n  min-width: 0;\n}\n#forget {\n  font-size: 12px;\n}\n@media (prefers-color-scheme: dark) {\n  dialog {\n    color-scheme: dark;\n    color: #eff8f4;\n    background: #111a18;\n    --paper: #1c2926;\n    --border: #34433f;\n    --hint: #b0c2bb;\n    --accent: #adeacf;\n    --soft: #25473e;\n  }\n}\n";

  // src/panel.js
  var markup = `<dialog aria-labelledby="heading">
  <header>
    <div class="brand"></div>
    <div><h1 id="heading">Social Downloads</h1><div id="site"></div></div>
    <button id="close" title="Close" aria-label="Close" autofocus>\xD7</button>
  </header>
  <main>
    <div class="line"><h2>Visible posts</h2><span id="count"></span><button id="refresh">Refresh</button></div>
    <div id="posts"></div>
    <div id="status" role="status"></div>
    <button id="all">Download visible posts</button>
  </main>
  <details>
    <summary>Download settings</summary>
    <form>
      <label for="sites">Site</label><select id="sites"></select>
      <label for="folder">Folder inside Downloads</label>
      <div class="line"><input id="folder" maxlength="48" autocomplete="off"><button>Save</button></div>
      <p id="saved" role="status"></p>
    </form>
    <p>Shift-click to save another copy. Clearing history keeps your files.</p>
    <button id="forget">Clear duplicate history</button>
  </details>
</dialog>`;
  function createPanel(site2, list, save2) {
    let dialog;
    return {
      open() {
        if (!dialog) dialog = buildPanel(site2, list, save2);
        dialog.open();
      },
      update(entry) {
        dialog?.update(entry);
      }
    };
  }
  function buildPanel(site2, list, save2) {
    const host = document.createElement("div");
    host.setAttribute("data-social-download-panel", "");
    const root = host.attachShadow({ mode: "closed" });
    const css = document.createElement("style");
    css.textContent = panel_default;
    root.innerHTML = markup;
    root.prepend(css);
    root.querySelector(".brand").append(icon());
    const dialog = root.querySelector("dialog");
    const el = (id) => root.getElementById(id);
    const status = el("status"), all = el("all");
    let posts = [], running2 = false, stop = false;
    el("site").textContent = names[site2];
    for (const [value, label] of Object.entries(names))
      el("sites").add(new Option(label, value));
    el("sites").value = site2;
    const loadFolder = () => {
      const key = el("sites").value;
      el("folder").value = GM_getValue("folder." + key, key);
      el("saved").textContent = "";
    };
    el("sites").onchange = loadFolder;
    root.querySelector("form").onsubmit = (e) => {
      e.preventDefault();
      const key = el("sites").value;
      const folder = cleanName(el("folder").value, 48) || key;
      GM_setValue("folder." + key, folder);
      el("folder").value = folder;
      el("saved").textContent = "Saved to Downloads/" + folder + "/";
    };
    let confirm = false;
    const reset = () => {
      confirm = false;
      el("forget").textContent = "Clear duplicate history";
    };
    el("forget").onclick = () => {
      if (!confirm) {
        confirm = true;
        el("forget").textContent = "Confirm clear";
      } else {
        GM_setValue("recent", []);
        reset();
        el("saved").textContent = "Duplicate history cleared.";
      }
    };
    const rows = /* @__PURE__ */ new Map();
    function controls() {
      el("refresh").disabled = running2;
      all.disabled = running2 ? stop : !posts.some((p) => p.state !== "busy");
      all.textContent = running2 ? stop ? "Stopping after this post\u2026" : "Stop after current post" : "Download visible posts";
    }
    function updateRow(entry) {
      const row = rows.get(entry);
      if (!row) return;
      const { caption, button, path } = row;
      const data = entry.target.data;
      const count = entry.fileCount || data.items.length;
      caption.textContent = (count > 1 ? "Gallery \xB7 " + count + " files" : data.kind) + ({ done: " \xB7 Saved", busy: " \xB7 " + entry.label, error: " \xB7 Retry" }[entry.state] || "");
      button.title = entry.label;
      button.disabled = running2 || entry.state === "busy";
      path.setAttribute("d", glyphs[entry.state]);
    }
    function draw() {
      el("count").textContent = posts.length;
      controls();
      rows.clear();
      const elements = posts.map((entry) => {
        const row = document.createElement("div"), text = document.createElement("div"), title = document.createElement("div"), caption = document.createElement("div"), button = document.createElement("button");
        row.className = "entry";
        title.className = "title";
        caption.className = "caption";
        title.textContent = entry.target.data.title || entry.target.data.kind;
        title.title = title.textContent;
        button.setAttribute("aria-label", "Download " + title.textContent);
        const svg = icon();
        button.append(svg);
        rows.set(entry, { caption, button, path: svg.firstElementChild });
        updateRow(entry);
        button.onclick = (e) => {
          if (e.isTrusted) void run([entry], e.shiftKey);
        };
        text.append(title, caption);
        row.append(text, button);
        return row;
      });
      el("posts").replaceChildren(...elements);
    }
    function refresh(force = false) {
      posts = list(force);
      status.textContent = posts.length ? "" : "No supported media in view. Scroll to a post and refresh.";
      draw();
    }
    async function run(selection, force) {
      if (running2) return;
      running2 = true;
      stop = false;
      let saved = 0, skipped = 0, failed = 0, problem = "";
      controls();
      posts.forEach(updateRow);
      for (const [i, entry] of selection.entries()) {
        if (stop) break;
        status.textContent = "Downloading post " + (i + 1) + " of " + selection.length + "\u2026";
        const r = await save2(entry, force);
        saved += r.saved || 0;
        skipped += r.skipped || 0;
        if (r.error) {
          failed += r.failed || 1;
          problem = r.error;
        }
      }
      running2 = false;
      status.textContent = [
        stop && "Stopped",
        saved && saved + " saved",
        skipped && skipped + " already saved",
        failed && failed + " failed",
        problem
      ].filter(Boolean).join(" \xB7 ");
      controls();
      posts.forEach(updateRow);
      if (!dialog.open) clear();
    }
    all.onclick = (e) => {
      if (!e.isTrusted) return;
      if (running2) {
        stop = true;
        controls();
      } else
        void run(
          posts.filter((p) => p.state !== "busy"),
          e.shiftKey
        );
    };
    el("refresh").onclick = () => refresh(true);
    el("close").onclick = () => dialog.close();
    function clear() {
      rows.clear();
      posts = [];
      el("posts").replaceChildren();
    }
    dialog.onclose = () => {
      reset();
      if (!running2) clear();
    };
    dialog.addEventListener("keydown", (e) => e.stopPropagation());
    return {
      update(entry) {
        if (dialog.open && rows.has(entry)) {
          updateRow(entry);
          if (!running2) controls();
        }
      },
      open() {
        if (dialog.open) return;
        if (!host.isConnected) document.documentElement.append(host);
        loadFolder();
        if (!running2) refresh();
        else posts.forEach(updateRow);
        dialog.showModal();
      }
    };
  }

  // src/reddit.js
  var playerSelector = "shreddit-player, shreddit-player-2, shreddit-player-static-hlsjs";
  var mediaSlot = '[slot="post-media-container"]';
  var ignorable = "aside, nav, #left-sidebar-container, shreddit-ad-post, shreddit-promoted-post, .promotedlink, .promoted, [slot=credit-bar], [slot=post-flair], [slot=post-avatar]";
  function shadow(node) {
    try {
      return node?.shadowRoot || node?.openOrClosedShadowRoot;
    } catch {
      return null;
    }
  }
  function actionLocation(post, old) {
    if (old)
      return {
        container: post.querySelector("ul.flat-list.buttons, .entry .buttons")
      };
    const root = shadow(post);
    const compact = post.getAttribute("view-type") === "compactView";
    const slot = compact ? "action-bar-ad-cta" : "action-row-whitespace";
    if (root?.querySelector('slot[name="' + slot + '"]'))
      return { container: post, slot };
    for (const tree of [root, post]) {
      const row = tree?.querySelector(
        '[data-testid="action-row"], [slot="action-row"], .shreddit-post-action-row'
      ) || tree?.querySelector(
        '[name="comments-action-button"],slot[name="share-button"],slot[name="overflow-menu-bar"]'
      )?.parentElement;
      if (row && row !== post) return { container: row };
    }
    return { container: post, slot };
  }
  function redgifsId(value) {
    const u = asURL(value);
    if (!u || !["redgifs.com", "www.redgifs.com", "m.redgifs.com"].includes(u.hostname))
      return;
    return u.pathname.match(/^\/(?:watch|ifr|embed)\/([a-z0-9]+)(?:\/|$)/i)?.[1].toLowerCase();
  }
  function redgifs(post, href) {
    const embedded = post.querySelector(
      'iframe[src*="redgifs.com"],a[href*="redgifs.com"],shreddit-embed'
    );
    const match = embedded?.getAttribute("html")?.match(
      /https:\/\/(?:www\.)?redgifs\.com\/(?:watch|ifr|embed)\/[a-z0-9]+/i
    );
    return redgifsId(href) || redgifsId(embedded?.src || embedded?.href || match?.[0]);
  }
  function video(post, href) {
    const player = post.querySelector(playerSelector);
    let variants = [];
    try {
      const info = JSON.parse(
        player?.getAttribute("packaged-media-json") || "{}"
      );
      variants = info.playbackMp4s?.permutations || [];
    } catch {
    }
    const best = Array.isArray(variants) ? bestVideo("reddit", variants) : null;
    const urls = [...best?.urls || [], player?.getAttribute("src"), href];
    for (const root of [shadow(player), post]) {
      if (root) urls.push(...videoItem("reddit", root)?.urls || []);
    }
    return item("reddit", "video", urls);
  }
  function pictures(scope) {
    const images = [];
    for (const img of scope.querySelectorAll("img")) {
      if (img.closest(
        ignorable + ", [slot=thumbnail], [slot=poster], [hidden]:not(li)"
      ) && !img.closest("gallery-carousel"))
        continue;
      if (/background|blur/i.test(img.id + " " + img.className) || /\b(avatar|icon|snoovatar)$/i.test(img.alt))
        continue;
      const asset = imageItem("reddit", img);
      if (asset) images.push(asset);
    }
    return dedupe(images);
  }
  function inspect(post, old) {
    const attr = (k) => post.getAttribute(k) || "";
    const href = attr(old ? "data-url" : "content-href");
    const id = attr(old ? "data-fullname" : "id").replace(/^t3_/, "") || attr("permalink").match(/\/comments\/([\da-z]+)/i)?.[1] || "";
    const title = attr("post-title") || post.querySelector("[slot=title],a.title,h1")?.textContent.trim() || "Reddit";
    const type = attr("post-type");
    const red = redgifs(post, href);
    const media = post.querySelector(mediaSlot) || post.querySelector(".expando") || post;
    const moving = red || type === "video" || type === "gif" || attr("data-domain") === "v.redd.it" || asURL(href)?.hostname === "v.redd.it" || kindOf("reddit", href) === "video" || media.querySelector(playerSelector + ", video");
    const gallery = type === "gallery" || post.querySelector("gallery-carousel");
    const base = { site: "reddit", id, title };
    if (moving) {
      const clip = red ? null : video(post, href);
      if (!clip && !id && !red) return;
      const gif = type === "gif" && /\.gif(?:\?|$)/i.test(href) ? item("reddit", "image", [href]) : null;
      return {
        ...base,
        redgifs: red,
        kind: "Video",
        items: dedupe([clip || gif]),
        lookup: !clip && !red
      };
    }
    const direct = item("reddit", "image", [href]);
    const imgs = pictures(post.querySelector("gallery-carousel") || media);
    if (!direct && !imgs.length && !gallery && type !== "image") return;
    const items = dedupe([direct, ...imgs]);
    return {
      ...base,
      kind: gallery || items.length > 1 ? "Gallery" : "Image",
      items,
      lookup: gallery || !items.length
    };
  }
  async function resolve(data) {
    if (data.lookup && /^[a-z0-9]+$/i.test(data.id)) {
      try {
        const res = await fetch("/comments/" + data.id + "/.json?raw_json=1", {
          credentials: "same-origin",
          redirect: "error",
          signal: AbortSignal.timeout(8e3)
        });
        if (res.ok) {
          const files = redditListing(await res.json());
          if (files.length >= data.items.length && files.length && (data.kind !== "Video" || files[0].kind === "video"))
            return { ...data, items: files };
        }
      } catch {
      }
    }
    return data;
  }
  function redditPosts(root = document) {
    const result = [];
    for (const post of within(root, redditCard)) {
      if (post.closest(ignorable)) continue;
      const old = post.matches(".thing.link");
      const data = inspect(post, old);
      if (!data) continue;
      result.push({
        owner: post,
        ...actionLocation(post, old),
        data,
        read: () => resolve(inspect(post, old) || data)
      });
    }
    return result;
  }

  // src/social.js
  function usable(img) {
    if (img.closest('nav,header,[role=banner],[data-testid*="Avatar"]'))
      return false;
    return Math.max(img.width, img.height) >= 125 || !img.width && !img.height && Math.max(img.naturalWidth, img.naturalHeight) >= 250;
  }
  function photoList(site2, root) {
    return dedupe(
      [...root.querySelectorAll("img")].filter(usable).map((img) => imageItem(site2, img))
    );
  }
  function group(owner, container, site2, id, title, items, props = {}) {
    const data = {
      site: site2,
      id,
      title,
      items,
      kind: items.length > 1 ? "Gallery" : items[0]?.kind === "image" ? "Image" : "Video",
      ...props
    };
    return { owner, container, data, read: () => data };
  }
  function pins(root = document) {
    const list = [];
    const seen = /* @__PURE__ */ new Set();
    for (const media of within(root, 'img[src*="pinimg.com"],video')) {
      if (media.matches("img") && !usable(media)) continue;
      if (media.closest(
        '[data-test-id="gated-pin-image"],[data-test-id*="avatar"],[data-test-id*="boardCard"]'
      ))
        continue;
      const card = media.closest(pinCard);
      const owner = card || media.parentElement;
      if (!owner || seen.has(owner)) continue;
      const pin = owner.closest('a[href*="/pin/"]')?.href || owner.querySelector('a[href*="/pin/"]')?.href || location.href;
      const id = pin.match(/\/pin\/(?:[\w-]+--)?(\d+)/)?.[1];
      if (!id && (!media.closest("main,[role=main]") || media.clientWidth < 280))
        continue;
      const items = dedupe([
        videoItem("pinterest", owner) || imageItem("pinterest", media)
      ]);
      if (!items.length) continue;
      seen.add(owner);
      const title = owner.querySelector("h1,h2")?.textContent || media.alt || "Pin";
      const controls = owner.querySelector(
        '[data-test-id="pin-action-bar"],[data-test-id="closeup-action-bar"]'
      );
      list.push({
        ...group(owner, controls || owner, "pinterest", id, title, items),
        corner: !controls
      });
    }
    return list;
  }
  function quoted(media, tweet) {
    const nested = media.closest('article,[role="link"][tabindex="0"]');
    return nested !== tweet && tweet.contains(nested) && !nested?.closest('a[href*="/photo/"]');
  }
  function xActions(post) {
    for (const row of post.querySelectorAll('[role="group"]')) {
      if (post.matches("article") && quoted(row, post)) continue;
      if (row.id.endsWith("-counts") || row.querySelector(
        '[data-testid="reply"],[data-testid="retweet"],[data-testid="like"],[data-testid="unlike"],button.x-engagement-button,button[aria-label$=". Reply" i]'
      ))
        return row;
    }
    return null;
  }
  function tweets(root = document) {
    const list = [];
    for (const tweet of within(root, "article")) {
      const link = tweet.querySelector("time")?.closest("a") || tweet.querySelector('a[href*="/status/"]');
      const id = link?.href.match(/\/status\/(\d+)/)?.[1];
      const title = tweet.querySelector('[data-testid="tweetText"],[lang]')?.textContent || "Post";
      const photos = [
        ...tweet.querySelectorAll(
          'img[src*="pbs.twimg.com/media/"],[data-testid="tweetPhoto"] img'
        )
      ].filter((img) => !quoted(img, tweet));
      const items = dedupe(photos.map((img) => imageItem("x", img)));
      const video2 = [
        ...tweet.querySelectorAll("video,[data-testid=videoPlayer]")
      ].find((v) => !quoted(v, tweet));
      const direct = video2 && videoItem("x", video2.parentElement);
      if (direct) items.push(direct);
      if (!items.length && !(video2 && id)) continue;
      list.push(
        group(tweet, xActions(tweet), "x", id, title, items, {
          needsVideo: Boolean(video2 && !direct)
        })
      );
    }
    const viewer = root.querySelector(
      '[role=dialog] [aria-label="Image"],[role=dialog] [data-testid="swipe-to-dismiss"]'
    )?.closest("[role=dialog]");
    if (viewer && !viewer.querySelector("article")) {
      const id = location.pathname.match(/\/status\/(\d+)/)?.[1];
      const images = photoList("x", viewer);
      if (images.length)
        list.push(group(viewer, xActions(viewer), "x", id, "Photo", images));
    }
    return list;
  }
  function igInfo(owner) {
    const link = owner.closest("a[href]")?.href || owner.querySelector('a[href*="/p/"],a[href*="/reel/"],a[href*="/stories/"]')?.href || location.href;
    const story = link.match(/\/stories\/[^/]+\/(\d+)/);
    const code = link.match(/\/(?:p|reels?)\/([\w-]+)/)?.[1];
    const id = story?.[1] || code;
    const images = photoList("instagram", owner);
    const direct = videoItem("instagram", owner);
    const hasVideo = !!owner.querySelector("video") || link.includes("/reel/");
    const entries2 = direct ? [direct] : hasVideo ? [] : images;
    const title = owner.querySelector("h1")?.textContent || [...owner.querySelectorAll("img[alt]")].find(usable)?.alt || "Instagram";
    return {
      id,
      title,
      entries: entries2,
      hasVideo,
      mediaId: story?.[1] || instagramId(code || "")
    };
  }
  function instagramTarget(owner, row, corner = false) {
    const info = igInfo(owner);
    if (!info.entries.length && !info.hasVideo) return;
    const target = group(
      owner,
      row,
      "instagram",
      info.id,
      info.title,
      info.entries
    );
    target.corner = corner;
    target.read = async () => {
      const current = igInfo(owner);
      if (current.id !== info.id)
        throw new Error("Post changed. Refresh the list.");
      if (current.id && !location.pathname.startsWith("/stories/")) {
        const items = instagramGallery(
          current.id,
          document.querySelectorAll('script[type="application/json"]')
        );
        if (items.length) return { ...target.data, items };
      }
      if (current.mediaId && (current.hasVideo || owner.querySelector(
        'button[aria-label="Next"],[aria-label="Go back"],ul li,svg[aria-label="Carousel"]'
      ))) {
        try {
          const response = await fetch(
            "/api/v1/media/" + current.mediaId + "/info/",
            {
              credentials: "same-origin",
              redirect: "error",
              headers: { "X-IG-App-ID": "936619743392459" },
              signal: AbortSignal.timeout(8e3)
            }
          );
          if (response.ok) {
            const items = instagramMedia(await response.json());
            if (items.length) return { ...target.data, items };
          }
        } catch {
        }
      }
      return { ...target.data, items: current.entries };
    };
    return target;
  }
  function instagramPosts(root = document) {
    const cards2 = /* @__PURE__ */ new Map();
    function belongsToCard(node) {
      for (let n = node; n; n = n.parentElement) if (cards2.has(n)) return true;
      return false;
    }
    for (const svg of within(
      root,
      'svg[aria-label="Comment"],svg[aria-label="Share"]'
    )) {
      const control = svg.closest("button,[role=button]");
      const row = control?.parentElement?.parentElement;
      if (!row || row.closest("nav,header")) continue;
      let owner = row.closest("article") || row;
      while (owner && !owner.matches("body,main,article") && !owner.querySelector("video") && ![...owner.querySelectorAll("img")].some(
        (img) => usable(img) && imageItem("instagram", img)
      ))
        owner = owner.parentElement;
      if (owner && !owner.matches("body,main") && !cards2.has(owner))
        cards2.set(owner, row);
    }
    for (const node of within(root, "article,main video,[role=dialog] video")) {
      const owner = node.closest("article,section,[role=dialog],main");
      if (owner && !belongsToCard(node)) cards2.set(owner, null);
    }
    if (root === document && !cards2.size && location.pathname.startsWith("/stories/")) {
      const story = document.querySelector("main,section");
      if (story) cards2.set(story, null);
    }
    const result = [];
    for (const [owner, row] of cards2)
      result.push(instagramTarget(owner, row || owner, !row));
    for (const link of within(root, instagramLink)) {
      if (!link.querySelector("img") || belongsToCard(link)) continue;
      result.push(instagramTarget(link, link, true));
    }
    return result.filter(Boolean);
  }

  // src/content.js
  var site = siteOf(location.href);
  var collect = {
    reddit: redditPosts,
    x: tweets,
    instagram: instagramPosts,
    pinterest: pins
  }[site];
  var entries = /* @__PURE__ */ new Map();
  var marker = "data-social-download";
  var panel;
  var flushFeed;
  function render(entry, state, label) {
    entry.state = state;
    entry.label = label;
    panel?.update(entry);
    const { button, path } = entry;
    if (!button) return;
    button.title = label;
    button.setAttribute("aria-label", label);
    button.disabled = state === "busy";
    button.dataset.state = state;
    path.setAttribute("d", glyphs[state]);
  }
  var sharedSheet;
  function styleControl(root) {
    if (sharedSheet !== null) {
      try {
        if (!sharedSheet) {
          sharedSheet = new CSSStyleSheet();
          sharedSheet.replaceSync(control_default);
        }
        root.adoptedStyleSheets = [sharedSheet];
        return;
      } catch {
        sharedSheet = null;
      }
    }
    const style = document.createElement("style");
    style.textContent = control_default;
    root.append(style);
  }
  function mount(entry) {
    const { container, slot, corner } = entry.target;
    if (!container) return;
    const host = document.createElement("span");
    const oldReddit = site === "reddit" && entry.target.owner.matches(".thing.link");
    host.setAttribute(marker, oldReddit ? "old-reddit" : site);
    if (slot) host.slot = slot;
    host.toggleAttribute("data-corner", Boolean(corner));
    const root = host.attachShadow({ mode: "closed" });
    styleControl(root);
    const button = document.createElement("button");
    button.type = "button";
    const svg = icon();
    const path = svg.firstElementChild;
    button.append(svg);
    root.append(button);
    for (const event of ["mousedown", "pointerdown", "mouseup", "pointerup"])
      button.addEventListener(event, (e) => e.stopPropagation());
    button.addEventListener("click", (e) => {
      e.stopPropagation();
      e.preventDefault();
      if (e.isTrusted) void save(entry, e.shiftKey);
    });
    Object.assign(entry, { button, path, host });
    render(entry, entry.state, entry.label);
    if (site === "reddit" && !oldReddit) container.prepend(host);
    else container.append(host);
  }
  async function save(entry, force = false) {
    flushFeed();
    if (!entry.target.owner.isConnected || entries.get(entry.target.owner) !== entry)
      return { error: "Post changed. Refresh the list." };
    if (entry.state === "busy") return { error: "Already downloading." };
    render(entry, "busy", "Downloading\u2026");
    try {
      const post = await entry.target.read();
      if (post.id && entry.target.data.id && post.id !== entry.target.data.id)
        throw new Error("Post changed. Refresh the list.");
      const result = await download(post, force, (index, count) => {
        entry.fileCount = count;
        render(entry, "busy", index + " of " + count + " processed\u2026");
      });
      if (result.error) render(entry, "error", result.error + " Click to retry.");
      else
        render(
          entry,
          "done",
          (result.saved ? "Downloaded" : "Already downloaded") + ". Shift-click to download again."
        );
      return result;
    } catch (error) {
      const message = error.message || "Reload this page and try again.";
      render(entry, "error", message);
      return { error: message };
    }
  }
  function scan(roots = null) {
    const dirty = roots && new Set(roots);
    function covered(node) {
      if (dirty.size === 1) return roots[0].contains(node);
      if (dirty.size === 0) return false;
      for (let n = node; n; n = n.parentElement) if (dirty.has(n)) return true;
      return false;
    }
    const targets = dirty ? roots.filter((n) => !covered(n.parentElement)).flatMap(collect) : collect();
    const current = /* @__PURE__ */ new Set();
    for (const target of targets) {
      const owner = target.owner;
      if (current.has(owner)) continue;
      current.add(owner);
      let entry = entries.get(owner);
      const key = target.data.id || target.data.items.map((i) => i.key).join("|") || target.data.title;
      if (!entry || entry.key !== key) {
        entry?.host?.remove();
        entry = {
          key,
          target,
          state: "ready",
          label: "Download " + target.data.kind.toLowerCase()
        };
        entries.set(owner, entry);
      }
      entry.target = target;
      if (entry.host && (!entry.host.isConnected || entry.host.parentElement !== target.container)) {
        entry.host.remove();
        entry.host = null;
      }
      if (!entry.host) mount(entry);
      else {
        entry.host.toggleAttribute("data-corner", Boolean(target.corner));
        if (entry.host.slot !== (target.slot || ""))
          entry.host.slot = target.slot || "";
      }
    }
    for (const [owner, entry] of entries) {
      if (!current.has(owner) && (!owner.isConnected || !dirty || covered(owner))) {
        entry.host?.remove();
        entries.delete(owner);
      }
    }
  }
  function visible() {
    return [...entries.values()].filter(({ target }) => {
      let r = target.owner.getBoundingClientRect();
      if ((!r.height || !r.width) && target.media)
        r = target.media.getBoundingClientRect();
      return r.height > 0 && r.width > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
    });
  }
  function start() {
    flushFeed = observeFeed(site, scan);
    panel = createPanel(
      site,
      (force) => {
        flushFeed(force);
        return visible();
      },
      save
    );
    GM_registerMenuCommand(
      "Social Downloads \xB7 Visible posts and settings",
      panel.open
    );
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.isTrusted && e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === "KeyD" && !e.repeat && !e.isComposing && !e.target.closest?.("input, textarea, select, [contenteditable=true]")) {
          e.preventDefault();
          panel.open();
        }
      },
      true
    );
    scan();
  }
  if (collect && window.top === window.self) start();
})();
