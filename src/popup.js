import { icon } from "./icon.js";
import { names, siteOf } from "./sites.js";
import { cleanName } from "./media.js";
const el = (id) => document.getElementById(id);
let tab,
  posts = [],
  running = false;
const status = el("status");
function draw() {
  el("count").textContent = posts.length;
  el("all").disabled = running || !posts.some((post) => post.state !== "busy");
  el("refresh").disabled = running;
  el("posts").replaceChildren();
  for (const post of posts) {
    const row = document.createElement("div"),
      text = document.createElement("div"),
      title = document.createElement("div"),
      caption = document.createElement("div"),
      btn = document.createElement("button");
    row.className = "entry";
    title.className = "title";
    caption.className = "caption";
    title.textContent = post.title || post.kind;
    title.title = post.title;
    caption.textContent =
      post.kind +
      ({ done: " · Saved", busy: " · Downloading…", error: " · Retry" }[
        post.state
      ] || "");
    btn.title = post.label;
    btn.setAttribute("aria-label", "Download " + title.textContent);
    btn.disabled = running || post.state === "busy";
    btn.append(icon(post.state));
    btn.addEventListener("click", (e) => save([post], e.shiftKey));
    text.append(title, caption);
    row.append(text, btn);
    el("posts").append(row);
  }
}
async function save(selection, force = false) {
  running = true;
  draw();
  status.textContent = "Downloading…";
  let saved = 0,
    skipped = 0,
    problem = "";
  try {
    const results = await browser.tabs.sendMessage(tab.id, {
      type: "save",
      ids: selection.map((p) => p.uid),
      force,
    });
    for (const [index, result] of results.entries()) {
      saved += result.saved || 0;
      skipped += result.skipped || 0;
      if (result.error) problem = result.error;
      selection[index].state = result.error ? "error" : "done";
      selection[index].label = result.error || "Downloaded";
    }
  } catch {
    problem = "Refresh the page and try again.";
  }
  status.textContent = [
    saved && saved + " downloaded",
    skipped && skipped + " already saved",
    problem,
  ]
    .filter(Boolean)
    .join(" · ");
  running = false;
  draw();
}
async function refresh() {
  posts = [];
  status.textContent = "";
  [tab] = await browser.tabs.query({ currentWindow: true, active: true });
  const site = siteOf(tab?.url);
  el("site").textContent = names[site] || "Other sites";
  if (site) {
    el("sites").value = site;
    await changeSite();
  }
  try {
    const result = await browser.tabs.sendMessage(tab.id, { type: "list" });
    posts = result.posts;
    if (!posts.length)
      status.textContent =
        "No supported media in view. Scroll to a post and refresh.";
  } catch {
    status.textContent = site
      ? "Reload this page to enable downloads. Check the extension’s site permissions if the issue continues."
      : "For a direct image or video, right-click it and choose “Save media with Social Downloads…” on an HTTPS page.";
  }
  draw();
}
async function changeSite() {
  const { folders = {} } = await browser.storage.local.get("folders");
  const site = el("sites").value;
  el("folder").value = folders[site] || site;
  el("saved").textContent = "";
}
for (const [site, name] of Object.entries(names).sort((a, b) =>
  a[1].localeCompare(b[1]),
))
  el("sites").add(new Option(name, site));
el("sites").onchange = changeSite;
el("save").onclick = async () => {
  const site = el("sites").value;
  const { folders = {} } = await browser.storage.local.get("folders");
  folders[site] = cleanName(el("folder").value, 48) || site;
  await browser.storage.local.set({ folders });
  el("folder").value = folders[site];
  el("saved").textContent = "Saved to Downloads/" + folders[site] + "/";
};
el("forget").onclick = async () => {
  if (el("forget").textContent !== "Confirm clear") {
    el("forget").textContent = "Confirm clear";
    return;
  }
  await browser.storage.local.remove("recent");
  el("forget").textContent = "History cleared";
};
el("refresh").onclick = refresh;
el("all").onclick = () => save(posts.filter((p) => p.state !== "busy"));
changeSite().then(refresh);
