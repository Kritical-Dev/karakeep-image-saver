import {
  dedupe,
  imageItem,
  instagramId,
  instagramMedia,
  videoItem,
} from "./media.js";

function usable(img) {
  if (img.closest('nav,header,[role=banner],[data-testid*="Avatar"]'))
    return false;
  return (
    Math.max(img.width, img.height) >= 125 ||
    (!img.width &&
      !img.height &&
      Math.max(img.naturalWidth, img.naturalHeight) >= 250)
  );
}
function photoList(site, root) {
  return dedupe(
    [...root.querySelectorAll("img")]
      .filter(usable)
      .map((img) => imageItem(site, img)),
  );
}
function group(owner, container, site, id, title, items, props = {}) {
  const data = {
    site,
    id,
    title,
    items,
    kind:
      items.length > 1
        ? "Gallery"
        : items[0]?.kind === "image"
          ? "Image"
          : "Video",
    ...props,
  };
  return { owner, container, data, read: () => data };
}
export function pins() {
  const list = [];
  const seen = new Set();
  for (const media of document.querySelectorAll(
    'img[src*="pinimg.com"],video',
  )) {
    if (media.matches("img") && !usable(media)) continue;
    if (
      media.closest(
        '[data-test-id="gated-pin-image"],[data-test-id*="avatar"],[data-test-id*="boardCard"]',
      )
    )
      continue;
    const card = media.closest(
      '[data-test-id="pin"],[data-test-id="pinWrapper"],[data-test-id="closeup-container"],[data-test-id="pin-closeup-image"],[data-grid-item],a[href*="/pin/"]',
    );
    const owner = card || media.parentElement;
    if (!owner || seen.has(owner)) continue;
    const pin =
      owner.closest('a[href*="/pin/"]')?.href ||
      owner.querySelector('a[href*="/pin/"]')?.href ||
      location.href;
    const id = pin.match(/\/pin\/(?:[\w-]+--)?(\d+)/)?.[1];
    if (!id && (!media.closest("main,[role=main]") || media.clientWidth < 280))
      continue;
    const items = dedupe([
      videoItem("pinterest", owner) || imageItem("pinterest", media),
    ]);
    if (!items.length) continue;
    seen.add(owner);
    const title =
      owner.querySelector("h1,h2")?.textContent || media.alt || "Pin";
    const controls = owner.querySelector(
      '[data-test-id="pin-action-bar"],[data-test-id="closeup-action-bar"]',
    );
    list.push({
      ...group(owner, controls || owner, "pinterest", id, title, items),
      corner: !controls,
    });
  }
  return list;
}
function quoted(media, tweet) {
  const nested = media.closest('article,[role="link"][tabindex="0"]');
  return (
    nested !== tweet &&
    tweet.contains(nested) &&
    !nested?.closest('a[href*="/photo/"]')
  );
}

const shifts = new WeakMap();

// Keep X's existing icon and click target. Only correct a small vertical
// difference between neighboring Explain and More icons in the same post.
export function alignXHeaders() {
  const changes = [];
  for (const icon of document.querySelectorAll(
    'article :is([aria-label="Explain this post" i],[title="Explain this post" i],[aria-label="Grok actions" i]) svg',
  )) {
    const post = icon.closest("article");
    const more = post.querySelector(
      ':is([data-testid="caret"],[aria-label="More" i]) svg',
    );
    if (!more || more.closest("article") !== post) continue;
    const previous = shifts.get(icon) || 0;
    if (icon.style.translate !== (previous ? `0px ${previous}px` : ""))
      continue;
    const a = icon.getBoundingClientRect();
    const b = more.getBoundingClientRect();
    const distance = Math.abs(b.x + b.width / 2 - a.x - a.width / 2);
    const delta = Math.round(
      b.y + b.height / 2 - a.y - a.height / 2 + previous,
    );
    const shift =
      a.width &&
      b.width &&
      distance >= 16 &&
      distance <= 64 &&
      Math.abs(delta) <= 8
        ? delta
        : 0;
    if (shift !== previous) changes.push([icon, shift]);
  }
  for (const [icon, shift] of changes) {
    icon.style.translate = shift ? `0px ${shift}px` : "";
    shifts.set(icon, shift);
  }
}

// X also groups header tools like Explain and More. Wait for a real action
// bar, even when the post renders before its engagement buttons.
function xActions(post) {
  for (const row of post.querySelectorAll('[role="group"]')) {
    if (post.matches("article") && quoted(row, post)) continue;
    if (
      row.id.endsWith("-counts") ||
      row.querySelector(
        '[data-testid="reply"],[data-testid="retweet"],[data-testid="like"],[data-testid="unlike"],button.x-engagement-button,button[aria-label$=". Reply" i]',
      )
    )
      return row;
  }
  return null;
}
export function tweets() {
  const list = [];
  for (const tweet of document.querySelectorAll("article")) {
    const link =
      tweet.querySelector("time")?.closest("a") ||
      tweet.querySelector('a[href*="/status/"]');
    const id = link?.href.match(/\/status\/(\d+)/)?.[1];
    const title =
      tweet.querySelector('[data-testid="tweetText"],[lang]')?.textContent ||
      "Post";
    const photos = [
      ...tweet.querySelectorAll(
        'img[src*="pbs.twimg.com/media/"],[data-testid="tweetPhoto"] img',
      ),
    ].filter((img) => !quoted(img, tweet));
    const items = dedupe(photos.map((img) => imageItem("x", img)));
    const video = [
      ...tweet.querySelectorAll("video,[data-testid=videoPlayer]"),
    ].find((v) => !quoted(v, tweet));
    const direct = video && videoItem("x", video.parentElement);
    if (direct) items.push(direct);
    if (!items.length && !(video && id)) continue;
    list.push(
      group(tweet, xActions(tweet), "x", id, title, items, {
        needsVideo: Boolean(video && !direct && !items.length),
      }),
    );
  }
  const viewer = document
    .querySelector(
      '[role=dialog] [aria-label="Image"],[role=dialog] [data-testid="swipe-to-dismiss"]',
    )
    ?.closest("[role=dialog]");
  if (viewer && !viewer.querySelector("article")) {
    const id = location.pathname.match(/\/status\/(\d+)/)?.[1];
    const images = photoList("x", viewer);
    if (images.length)
      list.push(group(viewer, xActions(viewer), "x", id, "Photo", images));
  }
  return list;
}

function igInfo(owner) {
  const link =
    owner.closest("a[href]")?.href ||
    owner.querySelector('a[href*="/p/"],a[href*="/reel/"],a[href*="/stories/"]')
      ?.href ||
    location.href;
  const story = link.match(/\/stories\/[^/]+\/(\d+)/);
  const code = link.match(/\/(?:p|reels?)\/([\w-]+)/)?.[1];
  const id = story?.[1] || code;
  const images = photoList("instagram", owner);
  const direct = videoItem("instagram", owner);
  const hasVideo = !!owner.querySelector("video") || link.includes("/reel/");
  const entries = direct ? [direct] : hasVideo ? [] : images;
  const title =
    owner.querySelector("h1")?.textContent ||
    [...owner.querySelectorAll("img[alt]")].find(usable)?.alt ||
    "Instagram";
  return {
    id,
    title,
    entries,
    hasVideo,
    mediaId: story?.[1] || instagramId(code || ""),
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
    info.entries,
  );
  target.corner = corner;
  target.read = async () => {
    const current = igInfo(owner);
    if (
      current.mediaId &&
      (current.hasVideo ||
        owner.querySelector(
          'button[aria-label="Next"],[aria-label="Go back"],ul li,svg[aria-label="Carousel"]',
        ))
    ) {
      try {
        const response = await fetch(
          "/api/v1/media/" + current.mediaId + "/info/",
          {
            credentials: "same-origin",
            redirect: "error",
            headers: { "X-IG-App-ID": "936619743392459" },
            signal: AbortSignal.timeout(8000),
          },
        );
        if (response.ok) {
          const items = instagramMedia(await response.json());
          if (items.length) return { ...target.data, items };
        }
      } catch {
        /* Rendered copies are still usable. */
      }
    }
    return { ...target.data, items: current.entries };
  };
  return target;
}
export function instagramPosts() {
  const cards = new Map();
  for (const svg of document.querySelectorAll(
    'svg[aria-label="Comment"],svg[aria-label="Share"]',
  )) {
    const control = svg.closest("button,[role=button]");
    const row = control?.parentElement?.parentElement;
    if (!row || row.closest("nav,header")) continue;
    let owner = row.closest("article") || row;
    // Public detail pages put media and the comment panel in sibling columns.
    while (
      owner &&
      !owner.matches("body,main") &&
      !owner.querySelector("video") &&
      ![...owner.querySelectorAll("img")].some(usable)
    )
      owner = owner.parentElement;
    if (owner && !owner.matches("body,main") && !cards.has(owner))
      cards.set(owner, row);
  }
  for (const node of document.querySelectorAll(
    "article,main video,[role=dialog] video",
  )) {
    const owner = node.closest("article,section,[role=dialog],main");
    if (owner && ![...cards.keys()].some((card) => card.contains(node)))
      cards.set(owner, null);
  }
  if (!cards.size && location.pathname.startsWith("/stories/")) {
    const story = document.querySelector("main,section");
    if (story) cards.set(story, null);
  }
  const result = [];
  for (const [owner, row] of cards)
    result.push(instagramTarget(owner, row || owner, !row));
  for (const link of document.querySelectorAll(
    'main a[href*="/p/"],main a[href*="/reel/"]',
  )) {
    if (
      !link.querySelector("img") ||
      [...cards.keys()].some((card) => card.contains(link))
    )
      continue;
    result.push(instagramTarget(link, link, true));
  }
  return result.filter(Boolean);
}
