import panelStyles from "./panel.css";
import { icon } from "./icon.js";
import { names } from "./sites.js";
import { cleanName } from "./media.js";

// Only static markup goes into this template. Post titles always use textContent.
const markup = `<dialog aria-labelledby="heading">
  <header>
    <div class="brand"></div>
    <div><h1 id="heading">Social Downloads</h1><div id="site"></div></div>
    <button id="close" title="Close" aria-label="Close" autofocus>×</button>
  </header>
  <main>
    <div class="line"><h2>Visible posts</h2><span id="count"></span><button id="refresh">Refresh</button></div>
    <div id="posts"></div>
    <div id="status" role="status"></div>
    <button id="all">Download visible posts</button>
  </main>
  <details>
    <summary>Download settings</summary>
    <form>
      <label for="sites">Site</label><select id="sites"></select>
      <label for="folder">Folder inside Downloads</label>
      <div class="line"><input id="folder" maxlength="48" autocomplete="off"><button>Save</button></div>
      <p id="saved" role="status"></p>
    </form>
    <p>Shift-click to save another copy. Clearing history keeps your files.</p>
    <button id="forget">Clear duplicate history</button>
  </details>
</dialog>`;

export function createPanel(site, list, save) {
  let dialog;
  return {
    open() {
      if (!dialog) dialog = buildPanel(site, list, save);
      dialog.open();
    },
    update(entry) {
      dialog?.update(entry);
    },
  };
}
function buildPanel(site, list, save) {
  const host = document.createElement("div");
  host.setAttribute("data-social-download-panel", "");
  const root = host.attachShadow({ mode: "closed" });
  const css = document.createElement("style");
  css.textContent = panelStyles;
  root.innerHTML = markup;
  root.prepend(css);
  root.querySelector(".brand").append(icon());
  const dialog = root.querySelector("dialog");
  const el = (id) => root.getElementById(id);
  const status = el("status"),
    all = el("all");
  let posts = [],
    running = false,
    stop = false;
  el("site").textContent = names[site];
  for (const [value, label] of Object.entries(names))
    el("sites").add(new Option(label, value));
  el("sites").value = site;
  const loadFolder = () => {
    const key = el("sites").value;
    el("folder").value = GM_getValue("folder." + key, key);
    el("saved").textContent = "";
  };
  el("sites").onchange = loadFolder;
  root.querySelector("form").onsubmit = (e) => {
    e.preventDefault();
    const key = el("sites").value;
    const folder = cleanName(el("folder").value, 48) || key;
    GM_setValue("folder." + key, folder);
    el("folder").value = folder;
    el("saved").textContent = "Saved to Downloads/" + folder + "/";
  };
  let confirm = false;
  const reset = () => {
    confirm = false;
    el("forget").textContent = "Clear duplicate history";
  };
  el("forget").onclick = () => {
    if (!confirm) {
      confirm = true;
      el("forget").textContent = "Confirm clear";
    } else {
      GM_setValue("recent", []);
      reset();
      el("saved").textContent = "Duplicate history cleared.";
    }
  };
  function draw() {
    el("count").textContent = posts.length;
    el("refresh").disabled = running;
    all.disabled = running ? stop : !posts.some((p) => p.state !== "busy");
    all.textContent = running
      ? stop
        ? "Stopping after this post…"
        : "Stop after current post"
      : "Download visible posts";
    const rows = posts.map((entry) => {
      const row = document.createElement("div"),
        text = document.createElement("div"),
        title = document.createElement("div"),
        caption = document.createElement("div"),
        button = document.createElement("button");
      row.className = "entry";
      title.className = "title";
      caption.className = "caption";
      title.textContent = entry.target.data.title || entry.target.data.kind;
      title.title = title.textContent;
      const data = entry.target.data;
      const count = entry.fileCount || data.items.length;
      caption.textContent =
        (count > 1 ? "Gallery · " + count + " files" : data.kind) +
        ({ done: " · Saved", busy: " · " + entry.label, error: " · Retry" }[
          entry.state
        ] || "");
      button.title = entry.label;
      button.setAttribute("aria-label", "Download " + title.textContent);
      button.disabled = running || entry.state === "busy";
      button.append(icon(entry.state));
      button.onclick = (e) => {
        if (e.isTrusted) void run([entry], e.shiftKey);
      };
      text.append(title, caption);
      row.append(text, button);
      return row;
    });
    el("posts").replaceChildren(...rows);
  }
  function refresh() {
    posts = list();
    status.textContent = posts.length
      ? ""
      : "No supported media in view. Scroll to a post and refresh.";
    draw();
  }
  async function run(selection, force) {
    if (running) return;
    running = true;
    stop = false;
    let saved = 0,
      skipped = 0,
      failed = 0,
      problem = "";
    // A site can reuse an article node for a different post during a batch.
    list();
    for (const [i, entry] of selection.entries()) {
      if (stop) break;
      status.textContent =
        "Downloading post " + (i + 1) + " of " + selection.length + "…";
      const r = await save(entry, force);
      saved += r.saved || 0;
      skipped += r.skipped || 0;
      if (r.error) {
        failed += r.failed || 1;
        problem = r.error;
      }
    }
    running = false;
    status.textContent = [
      stop && "Stopped",
      saved && saved + " saved",
      skipped && skipped + " already saved",
      failed && failed + " failed",
      problem,
    ]
      .filter(Boolean)
      .join(" · ");
    draw();
  }
  all.onclick = (e) => {
    if (!e.isTrusted) return;
    if (running) {
      stop = true;
      draw();
    } else
      void run(
        posts.filter((p) => p.state !== "busy"),
        e.shiftKey,
      );
  };
  el("refresh").onclick = refresh;
  el("close").onclick = () => dialog.close();
  dialog.onclose = () => {
    reset();
    if (!running) {
      posts = [];
      el("posts").replaceChildren();
    }
  };
  dialog.addEventListener("keydown", (e) => e.stopPropagation());
  return {
    update(entry) {
      if (dialog.open && posts.includes(entry)) draw();
    },
    open() {
      if (dialog.open) return;
      if (!host.isConnected) document.documentElement.append(host);
      loadFolder();
      if (!running) refresh();
      dialog.showModal();
    },
  };
}
