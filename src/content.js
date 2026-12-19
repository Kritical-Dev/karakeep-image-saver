import { observeFeed } from "./feed.js";
import controlStyles from "./control.css";
import { glyphs, icon } from "./icon.js";
import { siteOf } from "./sites.js";
import { download } from "./download.js";
import { createPanel } from "./panel.js";
import { redditPosts } from "./reddit.js";
import { instagramPosts, pins, tweets } from "./social.js";

const site = siteOf(location.href);
const collect = {
  reddit: redditPosts,
  x: tweets,
  instagram: instagramPosts,
  pinterest: pins,
}[site];
const entries = new Map();
const marker = "data-social-download";
let panel, flushFeed;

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
// One parsed stylesheet for every button in this document. Some userscript
// sandboxes do not allow adopting a sheet across realms.
let sharedSheet;
function styleControl(root) {
  if (sharedSheet !== null) {
    try {
      if (!sharedSheet) {
        sharedSheet = new CSSStyleSheet();
        sharedSheet.replaceSync(controlStyles);
      }
      root.adoptedStyleSheets = [sharedSheet];
      return;
    } catch {
      sharedSheet = null;
    }
  }
  const style = document.createElement("style");
  style.textContent = controlStyles;
  root.append(style);
}
function mount(entry) {
  const { container, slot, corner } = entry.target;
  if (!container) return;
  const host = document.createElement("span");
  const oldReddit =
    site === "reddit" && entry.target.owner.matches(".thing.link");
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
  if (
    !entry.target.owner.isConnected ||
    entries.get(entry.target.owner) !== entry
  )
    return { error: "Post changed. Refresh the list." };
  if (entry.state === "busy") return { error: "Already downloading." };
  render(entry, "busy", "Downloading…");
  try {
    const post = await entry.target.read();
    if (post.id && entry.target.data.id && post.id !== entry.target.data.id)
      throw new Error("Post changed. Refresh the list.");
    const result = await download(post, force, (index, count) => {
      entry.fileCount = count;
      render(entry, "busy", index + " of " + count + " processed…");
    });
    if (result.error) render(entry, "error", result.error + " Click to retry.");
    else
      render(
        entry,
        "done",
        (result.saved ? "Downloaded" : "Already downloaded") +
          ". Shift-click to download again.",
      );
    return result;
  } catch (error) {
    const message = error.message || "Reload this page and try again.";
    render(entry, "error", message);
    return { error: message };
  }
}
function scan(roots = null) {
  // Complete all DOM reads before mounting controls. Ignore descendants
  // already covered by another changed subtree.
  const dirty = roots && new Set(roots);
  function covered(node) {
    if (dirty.size === 1) return roots[0].contains(node);
    if (dirty.size === 0) return false;
    for (let n = node; n; n = n.parentElement) if (dirty.has(n)) return true;
    return false;
  }
  const targets = dirty
    ? roots.filter((n) => !covered(n.parentElement)).flatMap(collect)
    : collect();
  const current = new Set();
  for (const target of targets) {
    const owner = target.owner;
    if (current.has(owner)) continue;
    current.add(owner);
    let entry = entries.get(owner);
    const key =
      target.data.id ||
      target.data.items.map((i) => i.key).join("|") ||
      target.data.title;
    if (!entry || entry.key !== key) {
      entry?.host?.remove();
      entry = {
        key,
        target,
        state: "ready",
        label: "Download " + target.data.kind.toLowerCase(),
      };
      entries.set(owner, entry);
    }
    entry.target = target;
    if (
      entry.host &&
      (!entry.host.isConnected || entry.host.parentElement !== target.container)
    ) {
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
    if (
      !current.has(owner) &&
      (!owner.isConnected || !dirty || covered(owner))
    ) {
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
    return (
      r.height > 0 &&
      r.width > 0 &&
      r.bottom > 0 &&
      r.top < innerHeight &&
      r.right > 0 &&
      r.left < innerWidth
    );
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
    save,
  );
  GM_registerMenuCommand(
    "Social Downloads · Visible posts and settings",
    panel.open,
  );
  window.addEventListener(
    "keydown",
    (e) => {
      if (
        e.isTrusted &&
        e.altKey &&
        e.shiftKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        e.code === "KeyD" &&
        !e.repeat &&
        !e.isComposing &&
        !e.target.closest?.("input, textarea, select, [contenteditable=true]")
      ) {
        e.preventDefault();
        panel.open();
      }
    },
    true,
  );
  scan();
}
if (collect && window.top === window.self) start();
