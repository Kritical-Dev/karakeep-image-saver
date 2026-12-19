import { redditCard, within } from "./feed.js";
import { asURL, kindOf } from "./sites.js";
import {
  bestVideo,
  dedupe,
  imageItem,
  item,
  redditListing,
  videoItem,
} from "./media.js";

const playerSelector =
  "shreddit-player, shreddit-player-2, shreddit-player-static-hlsjs";
const mediaSlot = '[slot="post-media-container"]';
const ignorable =
  "aside, nav, #left-sidebar-container, shreddit-ad-post, shreddit-promoted-post, .promotedlink, .promoted, [slot=credit-bar], [slot=post-flair], [slot=post-avatar]";
export function shadow(node) {
  try {
    return node?.shadowRoot || node?.openOrClosedShadowRoot;
  } catch {
    return null;
  }
}
export function actionLocation(post, old) {
  if (old)
    return {
      container: post.querySelector("ul.flat-list.buttons, .entry .buttons"),
    };
  const root = shadow(post);
  const compact = post.getAttribute("view-type") === "compactView";
  const slot = compact ? "action-bar-ad-cta" : "action-row-whitespace";
  // Project the control into Reddit's row. The post survives internal redraws.
  if (root?.querySelector('slot[name="' + slot + '"]'))
    return { container: post, slot };
  // Alternate layouts sometimes omit these slots but have an ordinary row.
  for (const tree of [root, post]) {
    const row =
      tree?.querySelector(
        '[data-testid="action-row"], [slot="action-row"], .shreddit-post-action-row',
      ) ||
      tree?.querySelector(
        '[name="comments-action-button"],slot[name="share-button"],slot[name="overflow-menu-bar"]',
      )?.parentElement;
    if (row && row !== post) return { container: row };
  }
  // Hydration can create the slot after the content script has already run.
  return { container: post, slot };
}
export function redgifsId(value) {
  const u = asURL(value);
  if (
    !u ||
    !["redgifs.com", "www.redgifs.com", "m.redgifs.com"].includes(u.hostname)
  )
    return;
  return u.pathname
    .match(/^\/(?:watch|ifr|embed)\/([a-z0-9]+)(?:\/|$)/i)?.[1]
    .toLowerCase();
}
function redgifs(post, href) {
  const embedded = post.querySelector(
    'iframe[src*="redgifs.com"],a[href*="redgifs.com"],shreddit-embed',
  );
  const match = embedded
    ?.getAttribute("html")
    ?.match(
      /https:\/\/(?:www\.)?redgifs\.com\/(?:watch|ifr|embed)\/[a-z0-9]+/i,
    );
  return (
    redgifsId(href) || redgifsId(embedded?.src || embedded?.href || match?.[0])
  );
}
function video(post, href) {
  const player = post.querySelector(playerSelector);
  let variants = [];
  try {
    const info = JSON.parse(
      player?.getAttribute("packaged-media-json") || "{}",
    );
    variants = info.playbackMp4s?.permutations || [];
  } catch {
    /* Player still loading. */
  }
  const best = Array.isArray(variants) ? bestVideo("reddit", variants) : null;
  const urls = [...(best?.urls || []), player?.getAttribute("src"), href];
  for (const root of [shadow(player), post]) {
    if (root) urls.push(...(videoItem("reddit", root)?.urls || []));
  }
  return item("reddit", "video", urls);
}
function pictures(scope) {
  const images = [];
  for (const img of scope.querySelectorAll("img")) {
    if (
      img.closest(
        ignorable + ", [slot=thumbnail], [slot=poster], [hidden]:not(li)",
      ) &&
      !img.closest("gallery-carousel")
    )
      continue;
    if (
      /background|blur/i.test(img.id + " " + img.className) ||
      /\b(avatar|icon|snoovatar)$/i.test(img.alt)
    )
      continue;
    const asset = imageItem("reddit", img);
    if (asset) images.push(asset);
  }
  return dedupe(images);
}
function inspect(post, old) {
  const attr = (k) => post.getAttribute(k) || "";
  const href = attr(old ? "data-url" : "content-href");
  const id =
    attr(old ? "data-fullname" : "id").replace(/^t3_/, "") ||
    attr("permalink").match(/\/comments\/([\da-z]+)/i)?.[1] ||
    "";
  const title =
    attr("post-title") ||
    post.querySelector("[slot=title],a.title,h1")?.textContent.trim() ||
    "Reddit";
  const type = attr("post-type");
  const red = redgifs(post, href);
  const media =
    post.querySelector(mediaSlot) || post.querySelector(".expando") || post;
  const moving =
    red ||
    type === "video" ||
    type === "gif" ||
    attr("data-domain") === "v.redd.it" ||
    asURL(href)?.hostname === "v.redd.it" ||
    kindOf("reddit", href) === "video" ||
    media.querySelector(playerSelector + ", video");
  const gallery = type === "gallery" || post.querySelector("gallery-carousel");
  const base = { site: "reddit", id, title };
  if (moving) {
    const clip = red ? null : video(post, href);
    if (!clip && !id && !red) return;
    const gif =
      type === "gif" && /\.gif(?:\?|$)/i.test(href)
        ? item("reddit", "image", [href])
        : null;
    return {
      ...base,
      redgifs: red,
      kind: "Video",
      items: dedupe([clip || gif]),
      lookup: !clip && !red,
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
    lookup: gallery || !items.length,
  };
}
async function resolve(data) {
  if (data.lookup && /^[a-z0-9]+$/i.test(data.id)) {
    try {
      const res = await fetch("/comments/" + data.id + "/.json?raw_json=1", {
        credentials: "same-origin",
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        const files = redditListing(await res.json());
        if (
          files.length >= data.items.length &&
          files.length &&
          (data.kind !== "Video" || files[0].kind === "video")
        )
          return { ...data, items: files };
      }
    } catch {
      /* Fall back to the rendered media. */
    }
  }
  return data;
}
export function redditPosts(root = document) {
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
      read: () => resolve(inspect(post, old) || data),
    });
  }
  return result;
}
