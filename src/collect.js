import { networks } from "./networks.js";
import { dedupe, imageItem, item } from "./media.js";

const ignore = [
  "nav",
  "header",
  "[role=banner]",
  "[role=navigation]",
  "[contenteditable=true]",
  '[data-testid*="avatar" i]',
  '[class*="avatar" i]',
  'img[class*="emoji" i]',
  '[data-e2e*="avatar"]',
  '[aria-label*="profile picture" i]',
].join(",");

function horizontal(row) {
  const style = getComputedStyle(row);
  return (
    style.display.endsWith("flex") && style.flexDirection.startsWith("row")
  );
}

// Prefer a post's own action row. Do not insert buttons in the author menu.
function controls(owner, layout) {
  if (owner.matches("a, button, [role=button]")) return null;
  if (layout.row) {
    for (const row of owner.querySelectorAll(layout.row)) {
      if (!row.closest("a, button, [role=button]") && horizontal(row))
        return row;
    }
  }
  if (!layout.action) return null;
  const action =
    owner.querySelector(layout.action) ||
    (layout.fallbackAction && owner.querySelector(layout.fallbackAction)) ||
    Array.from(owner.querySelectorAll("svg title")).find((t) =>
      /^(Like|Reply|Comment)$/i.test(t.textContent.trim()),
    );
  const button = action?.closest("button, [role=button]");
  for (let n = button?.parentElement; n && n !== owner; n = n.parentElement) {
    if (n.querySelectorAll("button, [role=button]").length < 2) continue;
    if (horizontal(n)) return n;
  }
  return null;
}

// Never change the page's positioning rules. Only use an existing containing
// block that hugs this media tile. Otherwise leave the post in the popup.
function tile(owner, media) {
  const box = media.getBoundingClientRect();
  if (box.width < 120 || box.height < 90) return null;
  // Use the outer matching wrapper so a sibling play overlay or card link
  // cannot cover the button inside the image's stacking context.
  let container = null;
  for (
    let parent = media.offsetParent;
    parent && parent !== document.body;
    parent = parent.offsetParent
  ) {
    if (!owner.contains(parent) && parent !== owner.parentElement) break;
    const bounds = parent.getBoundingClientRect();
    if (
      Math.abs(box.left - bounds.left) < 6 &&
      Math.abs(box.top - bounds.top) < 6 &&
      Math.abs(box.width - bounds.width) < 12 &&
      Math.abs(box.height - bounds.height) < 12 &&
      !parent.closest("button, [role=button]")
    )
      container = parent;
    if (parent === owner || parent === owner.parentElement) break;
  }
  return container;
}

function asset(site, node, layout) {
  if (node.localName === "video") {
    return item(site, "video", [
      node.currentSrc,
      node.src,
      ...Array.from(node.querySelectorAll("source"), (s) => s.src),
    ]);
  }
  if (layout.background && node.matches(layout.background)) {
    const src = node.style.backgroundImage.match(
      /^url\(["']?(.+?)["']?\)$/,
    )?.[1];
    return item(site, "image", [src]);
  }
  if (
    node.localName !== "img" ||
    Math.max(
      node.width || node.naturalWidth,
      node.height || node.naturalHeight,
    ) < 120
  )
    return;
  return imageItem(site, node);
}

export function networkPosts(site, root = document) {
  const layout = networks[site];
  const posts = new Map();
  for (const node of root.querySelectorAll(layout.media || "img, video")) {
    if (node.closest(ignore)) continue;
    const owner =
      node.closest(layout.post) || (layout.standalone ? node : null);
    if (!owner) continue;
    const file = asset(site, node, layout);
    if (!file) continue;
    let entry = posts.get(owner);
    if (!entry) {
      const caption =
        layout.caption && owner.querySelector(layout.caption)?.textContent;
      const title =
        caption?.trim() ||
        node.alt?.trim() ||
        owner.getAttribute("aria-label") ||
        document.title ||
        layout.name;
      entry = {
        media: node,
        data: { site, title: title.slice(0, 180), items: [] },
      };
      posts.set(owner, entry);
    }
    entry.data.items.push(file);
  }
  const result = [];
  for (const [owner, { media, data }] of posts) {
    data.items = dedupe(data.items);
    data.kind =
      data.items.length > 1
        ? "Gallery"
        : data.items[0].kind === "video"
          ? "Video"
          : "Image";
    const row = controls(owner, layout);
    const corner = !row && tile(owner, media);
    result.push({
      owner,
      media,
      data,
      container: row || corner,
      corner: Boolean(corner),
      read: () => data,
    });
  }
  return result;
}
