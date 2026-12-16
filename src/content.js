import controlStyles from "./control.css";
import { glyphs, icon } from "./icon.js";
import { siteOf } from "./sites.js";
import { networkPosts } from "./collect.js";
import { networks } from "./networks.js";
import { redditPosts } from "./reddit.js";
import { instagramPosts, pins, tweets } from "./social.js";

const site = siteOf(location.href);
const collect =
  {
    reddit: redditPosts,
    x: tweets,
    instagram: instagramPosts,
    pinterest: pins,
  }[site] ||
  (networks[site] && (() => networkPosts(site)));
const entries = new Map();
const marker = "data-social-download";
let sequence = 0;

function render(entry, state, label) {
  entry.state = state;
  entry.label = label;
  const { button, path } = entry;
  if (!button) return;
  button.title = label;
  button.setAttribute("aria-label", label);
  button.disabled = state === "busy";
  button.dataset.state = state;
  path.setAttribute("d", glyphs[state]);
}
function mount(entry) {
  const { container, slot, corner } = entry.target;
  if (!container) return;
  const host = document.createElement("span");
  const oldReddit =
    site === "reddit" && entry.target.owner.matches(".thing.link");
  host.setAttribute(marker, oldReddit ? "old-reddit" : site);
  host.toggleAttribute("data-feed-action", Boolean(networks[site]));
  if (slot) host.slot = slot;
  host.toggleAttribute("data-corner", Boolean(corner));
  const root = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = controlStyles;
  const button = document.createElement("button");
  button.type = "button";
  const svg = icon();
  const path = svg.firstElementChild;
  button.append(svg);
  root.append(style, button);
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
  if (entry.state === "busy") return { error: "Already downloading." };
  render(entry, "busy", "Downloading…");
  try {
    const post = await entry.target.read();
    const result = await browser.runtime.sendMessage({
      type: "download",
      post,
      force,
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
function scan() {
  const current = new Set();
  for (const target of collect()) {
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
        uid: String(++sequence),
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
    if (entry.host && networks[site]) {
      const { appearance } = target;
      const style = entry.button.style;
      style.setProperty("--action-color", appearance?.color || "");
      style.setProperty(
        "--action-size",
        appearance ? appearance.size + "px" : "",
      );
    }
  }
  for (const [owner, entry] of entries) {
    if (!current.has(owner)) {
      entry.host?.remove();
      entries.delete(owner);
    }
  }
}
let scheduled = false;
function schedule() {
  if (scheduled) return;
  scheduled = true;
  setTimeout(() => {
    scheduled = false;
    scan();
  }, 115);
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
browser.runtime.onMessage.addListener((message, sender) => {
  if (sender.id !== browser.runtime.id) return;
  if (message.type === "list") {
    scan();
    const posts = visible().map(({ uid, state, label, target }) => ({
      uid,
      state,
      label,
      title: target.data.title.slice(0, 160),
      kind: target.data.kind,
    }));
    return Promise.resolve({ site, posts });
  }
  if (message.type === "save") {
    // Keep the batch in the tab so closing the popup does not cancel later posts.
    const byId = new Map([...entries.values()].map((e) => [e.uid, e]));
    const selection = message.ids.map((id) => byId.get(id));
    return (async () => {
      const results = [];
      for (const entry of selection) {
        if (!entry?.target.owner.isConnected)
          results.push({
            error: "This post has left the page. Refresh the list.",
          });
        else results.push(await save(entry, message.force));
      }
      return results;
    })();
  }
});
const observer = new MutationObserver((records) => {
  if (
    records.some(
      (r) =>
        r.type === "attributes" ||
        r.removedNodes.length ||
        Array.from(r.addedNodes).some(
          (n) => n.nodeType === 1 && !n.hasAttribute(marker),
        ),
    )
  )
    schedule();
});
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
    "packaged-media-json",
    "permalink",
    "slot",
  ],
});
for (const event of [
  "pageshow",
  "popstate",
  "resize",
  "scroll",
  "loadedmetadata",
  "load",
])
  window.addEventListener(event, schedule, { capture: true, passive: true });
if (collect) scan();
