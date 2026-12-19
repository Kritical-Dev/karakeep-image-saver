// Include the root itself when rescanning a single card. A document-wide
// selector alone would miss it, and nested posts still need independent icons.
export function within(root, selector) {
  const children = root.querySelectorAll(selector);
  return root === document || !root.matches(selector)
    ? children
    : [root, ...children];
}
export const redditCard = 'shreddit-post,.thing.link[data-fullname^="t3_"]';
export const pinCard =
  '[data-test-id="pin"],[data-test-id="pinWrapper"],[data-test-id="closeup-container"],[data-test-id="pin-closeup-image"],[data-grid-item],a[href*="/pin/"]';
export const instagramLink = 'main a[href*="/p/"],main a[href*="/reel/"]';

const cards = {
  reddit: redditCard,
  x: 'article,[role="dialog"]',
  instagram: "article," + instagramLink,
  pinterest: pinCard,
};

// Mark changed cards once per frame. Pages with split columns (Instagram
// detail) or unwrapped media (Pinterest) can require a wider search.
export function observeFeed(site, scan) {
  const selector = cards[site];
  const pending = new Set();
  let full = false,
    scheduled = null,
    url = location.href;
  function flush() {
    scheduled = null;
    const roots =
      full || url !== location.href
        ? null
        : [...pending].filter((n) => n.isConnected);
    pending.clear();
    full = false;
    url = location.href;
    scan(roots);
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
    // A link inside an Instagram article belongs to the post, not the grid.
    if (site === "instagram" && card) card = card.closest("article") || card;
    if (card) pending.add(card);
    else if (site === "instagram" || site === "pinterest") {
      if (
        node.matches("img,video,source,svg,[role=button]") ||
        node.querySelector("img,video,svg")
      )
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
      if (
        r.removedNodes.length &&
        [...r.removedNodes].some((n) => n.nodeType === 1)
      ) {
        // Prune detached cards, including ones removed with an entire feed.
        schedule();
        if (r.target.closest(selector)) mark(r.target);
        else if (site === "instagram" || site === "pinterest") {
          for (const node of r.removedNodes) {
            if (
              node.nodeType === 1 &&
              (node.matches("img,video,svg,[data-social-download]") ||
                node.querySelector("img,video,svg"))
            )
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
        } else if (site === "instagram" || site === "pinterest") mark(node);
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
      "role",
    ],
  });
  for (const event of ["loadedmetadata", "load"])
    window.addEventListener(
      event,
      (e) => {
        if (e.target.matches?.("img,video,source")) mark(e.target);
      },
      true,
    );
  for (const event of ["popstate", "resize", "hashchange"])
    window.addEventListener(event, refresh);
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) refresh();
  });
  // Plain scrolling doesn't change the media. Virtualized feeds and lazy
  // images notify the observer above when their contents actually change.
  window.addEventListener(
    "scroll",
    () => {
      if (url !== location.href) refresh();
    },
    { passive: true },
  );
  // A click can arrive before the next frame on a recycled post. Consume
  // pending mutations synchronously so it cannot save the previous post.
  return (force = false) => {
    changes(observer.takeRecords());
    if (scheduled !== null) cancelAnimationFrame(scheduled);
    if (force) full = true;
    if (full || scheduled !== null) flush();
  };
}
