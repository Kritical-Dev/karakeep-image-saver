/**
 * Keep media buttons outside the site's cards, links and player controls.
 * One set of listeners positions every button, including in scrolling dialogs.
 */
const SIZE = 36;
const INSET = 8;

export function mediaPosition(rect, width, height, top = 0) {
  const left = Math.max(rect.left, 0);
  const right = Math.min(rect.right, width);
  const start = Math.max(rect.top, top);
  const end = Math.min(rect.bottom, height);
  if (right - left < SIZE || end - start < SIZE) return null;
  return {
    x: Math.round(left + Math.min(INSET, (right - left - SIZE) / 2)),
    y: Math.round(start + Math.min(INSET, (end - start - SIZE) / 2)),
  };
}

function positionFor(anchor, hosts) {
  const rect = anchor.getBoundingClientRect();
  const width = document.documentElement.clientWidth;
  const height = window.innerHeight;
  let point = mediaPosition(rect, width, height);
  if (!point || !document.elementsFromPoint) return point;

  // Ignore our own hosts when testing for a modal, an overlapping card, or a
  // sticky header. If the top of the picture is covered, try below the header.
  for (let pass = 0; point && pass < 3; pass++) {
    const hit = document
      .elementsFromPoint(point.x + SIZE / 2, point.y + SIZE / 2)
      .find((node) => !hosts.has(node));
    if (!hit || anchor.contains(hit) || hit.contains(anchor)) return point;
    const owner = anchor.closest("shreddit-post, .thing.link");
    if (owner?.contains(hit) && hit.closest('[slot="full-post-link"]'))
      return point;
    // On narrow screens this point can hit a small control *inside* the
    // sticky header. Move below the entire bar, including its bottom padding.
    let cover;
    for (let node = hit; node; node = node.parentElement) {
      const bounds = node.getBoundingClientRect();
      if (bounds.top <= 0 && bounds.bottom > point.y + SIZE / 2) {
        cover = bounds;
        break;
      }
    }
    if (!cover || cover.bottom >= height) return null;
    point = mediaPosition(rect, width, height, cover.bottom);
  }
  return null;
}

export class MediaOverlays {
  constructor() {
    this.hosts = new Map();
    this.frame = null;
    this.schedule = () => {
      if (this.frame !== null) return;
      this.frame = window.requestAnimationFrame(() => {
        this.frame = null;
        this.update();
      });
    };
    this.resize =
      typeof ResizeObserver === "function"
        ? new ResizeObserver(this.schedule)
        : null;
    this.resize?.observe(document.body);
    window.addEventListener("scroll", this.schedule, {
      capture: true,
      passive: true,
    });
    window.addEventListener("resize", this.schedule);
    document.addEventListener("fullscreenchange", this.schedule);
  }

  mount(anchor, host) {
    host.style.cssText =
      "position:fixed;top:0;left:0;display:none;pointer-events:auto;z-index:2147483645;margin:0;padding:0;";
    this.hosts.set(host, anchor);
    this.resize?.observe(anchor);
    document.body.append(host);
  }

  update() {
    // Read layout before writing any styles to avoid repeated reflows.
    const placements = [];
    for (const [host, anchor] of this.hosts) {
      const point = anchor.isConnected ? positionFor(anchor, this.hosts) : null;
      placements.push({ host, anchor, point });
    }
    for (const { host, anchor, point } of placements) {
      if (!point) {
        host.style.display = "none";
        continue;
      }
      const parent = anchor.closest("dialog[open]") || document.body;
      if (host.parentElement !== parent) parent.append(host);
      host.style.transform = `translate(${point.x}px, ${point.y}px)`;
      host.style.display = "inline-flex";
    }
  }

  unmount(host) {
    const anchor = this.hosts.get(host);
    if (anchor) this.resize?.unobserve(anchor);
    this.hosts.delete(host);
  }

  destroy() {
    if (this.frame !== null) window.cancelAnimationFrame(this.frame);
    this.resize?.disconnect();
    window.removeEventListener("scroll", this.schedule, true);
    window.removeEventListener("resize", this.schedule);
    document.removeEventListener("fullscreenchange", this.schedule);
    this.hosts.clear();
  }
}
