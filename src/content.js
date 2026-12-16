import { siteOf } from "./sites.js";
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
let sequence = 0;
const glyph = {
  ready: "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
  busy: "M20 12a8 8 0 1 1-8-8",
  done: "m4 12 5 5L20 6",
  error: "M12 4v10m0 5v1",
};
function render(entry, state, label) {
  entry.state = state;
  entry.label = label;
  const { button, path } = entry;
  if (!button) return;
  button.title = label;
  button.setAttribute("aria-label", label);
  button.disabled = state === "busy";
  button.dataset.state = state;
  path.setAttribute("d", glyph[state]);
}
function mount(entry) {
  const { container, slot, corner } = entry.target;
  if (!container) return;
  const host = document.createElement("span");
  host.setAttribute(marker, "");
  if (slot) host.slot = slot;
  host.style.cssText =
    "display:inline-flex;flex:none;align-items:center;vertical-align:middle;position:relative;margin:0 5px 0 0;z-index:4;pointer-events:auto;";
  if (slot) host.style.order = "-1";
  if (corner) host.style.cssText += "position:absolute;top:10px;left:10px;";
  const root = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = `
 button{display:grid;place-items:center;box-sizing:border-box;width:32px;height:32px;padding:0;border-radius:50%;border:1px solid #ffffff87;background:#162823;color:white;cursor:pointer;box-shadow:0 1px 3px #0003}
 button:hover,button:focus-visible{outline:2px solid #66d2ac;outline-offset:1px;background:#11634f}
 button[data-state=done]{background:#087352}
 button[data-state=error]{background:#ac3f2a}
 button:disabled{cursor:progress}
 svg{height:19px;width:19px}
 @media (prefers-reduced-motion:no-preference){button:disabled svg{animation:rotate 1s linear infinite}}
 @keyframes rotate{to{transform:rotate(360deg)}}
 `;
  const button = document.createElement("button");
  button.type = "button";
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  const path = document.createElementNS(svg.namespaceURI, "path");
  for (const [name, value] of Object.entries({
    fill: "none",
    stroke: "currentColor",
    "stroke-width": 2,
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
  }))
    path.setAttribute(name, value);
  svg.append(path);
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
  if (corner) container.append(host);
  else container.prepend(host);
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
      target.data.id || target.data.items[0]?.key || target.data.title;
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
    else if (entry.host.slot !== (target.slot || ""))
      entry.host.slot = target.slot || "";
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
    const r = target.owner.getBoundingClientRect();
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
