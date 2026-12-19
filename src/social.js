import { within, pinCard, instagramLink } from "./feed.js";
import {
  dedupe,
  imageItem,
  instagramId,
  instagramGallery,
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
export function pins(root = document) {
  const list = [];
  const seen = new Set();
  for (const media of within(root, 'img[src*="pinimg.com"],video')) {
    if (media.matches("img") && !usable(media)) continue;
    if (
      media.closest(
        '[data-test-id="gated-pin-image"],[data-test-id*="avatar"],[data-test-id*="boardCard"]',
      )
    )
      continue;
    const card = media.closest(pinCard);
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
export function tweets(root = document) {
  const list = [];
  for (const tweet of within(root, "article")) {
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
        needsVideo: Boolean(video && !direct),
      }),
    );
  }
  const viewer = root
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
    if (current.id !== info.id)
      throw new Error("Post changed. Refresh the list.");
    if (current.id && !location.pathname.startsWith("/stories/")) {
      const items = instagramGallery(
        current.id,
        document.querySelectorAll('script[type="application/json"]'),
      );
      if (items.length) return { ...target.data, items };
    }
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
export function instagramPosts(root = document) {
  const cards = new Map();
  // Walking the ancestors avoids comparing each grid link with every post.
  function belongsToCard(node) {
    for (let n = node; n; n = n.parentElement) if (cards.has(n)) return true;
    return false;
  }
  for (const svg of within(
    root,
    'svg[aria-label="Comment"],svg[aria-label="Share"]',
  )) {
    const control = svg.closest("button,[role=button]");
    const row = control?.parentElement?.parentElement;
    if (!row || row.closest("nav,header")) continue;
    let owner = row.closest("article") || row;
    // The comments column may contain large reaction GIFs. Only stop at a
    // wrapper with an eligible post photo or player in the adjacent column.
    while (
      owner &&
      !owner.matches("body,main,article") &&
      !owner.querySelector("video") &&
      ![...owner.querySelectorAll("img")].some(
        (img) => usable(img) && imageItem("instagram", img),
      )
    )
      owner = owner.parentElement;
    if (owner && !owner.matches("body,main") && !cards.has(owner))
      cards.set(owner, row);
  }
  for (const node of within(root, "article,main video,[role=dialog] video")) {
    const owner = node.closest("article,section,[role=dialog],main");
    if (owner && !belongsToCard(node)) cards.set(owner, null);
  }
  if (
    root === document &&
    !cards.size &&
    location.pathname.startsWith("/stories/")
  ) {
    const story = document.querySelector("main,section");
    if (story) cards.set(story, null);
  }
  const result = [];
  for (const [owner, row] of cards)
    result.push(instagramTarget(owner, row || owner, !row));
  for (const link of within(root, instagramLink)) {
    if (!link.querySelector("img") || belongsToCard(link)) continue;
    result.push(instagramTarget(link, link, true));
  }
  return result.filter(Boolean);
}
