/**
 * The in-page UI: save button, settings panel, and list menu.
 *
 * Everything lives in one closed shadow root appended to `<html>`, so the site's
 * CSS can't reach it and its React tree is never modified.
 */

import { getConfig, getDefaultList, saveConfig } from "./config.js";
import { SaveError } from "./http.js";
import { describeTestError, fetchLists, testConnection } from "./karakeep.js";
import { hasGmStorage } from "./storage.js";

const ICONS = {
  idle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/><path d="M12 7v6"/><path d="M9 10h6"/></svg>',
  saving:
    '<svg class="spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-6.22-8.56"/></svg>',
  saved:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>',
  error:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v5"/><path d="M12 16.5h.01"/></svg>',
};

const TITLES = {
  idle: "Save image to Karakeep (right-click for list)",
  saving: "Saving to Karakeep…",
  saved: "Saved to Karakeep",
  error: "Couldn't save image",
};

const STYLES = `
  .ks-button {
    position: fixed;
    display: flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    width: 36px;
    height: 36px;
    padding: 0;
    border: 0;
    border-radius: 10px;
    background: rgba(20, 20, 22, 0.92);
    color: #fff;
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.35);
    cursor: pointer;
    opacity: 0;
    pointer-events: none;
    transition: opacity 120ms ease, background 120ms ease;
    font: inherit;
  }
  .ks-button.visible { opacity: 1; pointer-events: auto; }
  .ks-button[data-state="saved"] { background: #2e7d32; }
  .ks-button[data-state="error"] { background: #b3261e; }
  .ks-button svg { width: 18px; height: 18px; }
  .ks-button .spin { animation: ks-spin 800ms linear infinite; }
  @keyframes ks-spin { to { transform: rotate(360deg); } }

  .ks-panel {
    position: fixed;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    display: none;
    box-sizing: border-box;
    width: min(340px, calc(100vw - 32px));
    padding: 16px;
    border-radius: 14px;
    background: #17171a;
    color: #f2f2f3;
    box-shadow: 0 24px 70px rgba(0, 0, 0, 0.55);
    font: 13px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  }
  .ks-panel.visible { display: block; }
  .ks-panel-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 12px;
    font-size: 14px;
    font-weight: 600;
  }
  .ks-close {
    border: 0;
    background: none;
    color: #a1a1a6;
    font-size: 18px;
    line-height: 1;
    cursor: pointer;
    padding: 2px 6px;
    border-radius: 6px;
  }
  .ks-close:hover { background: rgba(255, 255, 255, 0.08); color: #fff; }
  .ks-field { display: block; margin-bottom: 10px; }
  .ks-field span {
    display: block;
    margin-bottom: 4px;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.03em;
    text-transform: uppercase;
    color: #a1a1a6;
  }
  .ks-input {
    box-sizing: border-box;
    width: 100%;
    padding: 8px 10px;
    border: 1px solid #34343a;
    border-radius: 8px;
    background: #0f0f11;
    color: #f2f2f3;
    font: inherit;
    outline: none;
  }
  .ks-input:focus { border-color: #6b6b75; }
  .ks-actions { display: flex; gap: 8px; margin-top: 12px; }
  .ks-primary {
    flex: 1;
    padding: 8px 12px;
    border: 0;
    border-radius: 8px;
    background: #f2f2f3;
    color: #101012;
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  .ks-primary:disabled { opacity: 0.6; cursor: default; }
  .ks-status {
    min-height: 16px;
    margin-top: 10px;
    font-size: 12px;
    color: #a1a1a6;
  }
  .ks-status[data-tone="ok"] { color: #7bd88f; }
  .ks-status[data-tone="error"] { color: #ff8a80; }
  .ks-hint { margin: 10px 0 0; font-size: 11px; color: #7a7a82; }

  .ks-menu {
    position: fixed;
    display: none;
    box-sizing: border-box;
    min-width: 220px;
    max-width: 320px;
    max-height: 60vh;
    overflow-y: auto;
    padding: 6px;
    border-radius: 12px;
    background: #17171a;
    color: #f2f2f3;
    box-shadow: 0 18px 50px rgba(0, 0, 0, 0.55);
    font: 13px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  }
  .ks-menu.visible { display: block; }
  .ks-menu-header {
    padding: 6px 8px 8px;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.03em;
    text-transform: uppercase;
    color: #a1a1a6;
  }
  .ks-menu-item {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 7px 8px;
    border: 0;
    border-radius: 8px;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .ks-menu-item:hover,
  .ks-menu-item:focus-visible {
    background: rgba(255, 255, 255, 0.08);
    outline: none;
  }
  .ks-menu-check { flex: none; width: 14px; color: #7bd88f; }
  .ks-menu-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .ks-menu-note { padding: 8px; font-size: 12px; color: #a1a1a6; }
  .ks-menu-foot {
    margin-top: 6px;
    padding: 8px 8px 4px;
    border-top: 1px solid rgba(255, 255, 255, 0.08);
    font-size: 11px;
    color: #7a7a82;
  }

  @media (prefers-reduced-motion: reduce) {
    .ks-button { transition: none; }
    .ks-button .spin { animation-duration: 2s; }
  }
`;

const BUTTON_SIZE = 36;
const GAP = 8;

export class Overlay {
  constructor(handlers) {
    this.handlers = handlers;
    this.settingsOpen = false;
    this.menuOpen = false;

    this.host = document.createElement("div");
    this.host.setAttribute("data-karakeep-image-saver", "");
    this.host.style.cssText =
      "position:fixed;left:0;top:0;width:0;height:0;z-index:2147483647;";

    this.shadow = this.host.attachShadow({ mode: "closed" });

    const style = document.createElement("style");
    style.textContent = STYLES;

    this.button = document.createElement("button");
    this.button.type = "button";
    this.button.className = "ks-button";
    this.button.dataset.state = "idle";
    this.button.innerHTML = ICONS.idle;
    this.button.title = TITLES.idle;
    this.button.setAttribute("aria-label", TITLES.idle);

    this.panel = this.createPanel();
    this.menu = this.createMenu();

    // Swallow gestures so the site doesn't treat them as a click on the image.
    for (const eventName of ["pointerdown", "mousedown", "mouseup"]) {
      this.button.addEventListener(eventName, (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
    }
    this.button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.handlers.onActivate();
    });
    this.button.addEventListener("mouseenter", () =>
      this.handlers.onHoverStart(),
    );
    this.button.addEventListener("mouseleave", () =>
      this.handlers.onHoverEnd(),
    );
    this.button.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      event.stopPropagation();
      void this.openMenu(event.clientX, event.clientY);
    });

    for (const eventName of ["pointerdown", "click"]) {
      this.panel.root.addEventListener(eventName, (event) => {
        event.stopPropagation();
      });
    }
    document.addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "Escape") return;
        if (this.settingsOpen) this.closeSettings();
        if (this.menuOpen) this.closeMenu();
      },
      true,
    );
    // Close the list menu when clicking anywhere outside our overlay. Events
    // from the closed shadow root are retargeted to the host.
    document.addEventListener(
      "pointerdown",
      (event) => {
        if (!this.menuOpen) return;
        if (event.composedPath().includes(this.host)) return;
        this.closeMenu();
      },
      true,
    );

    this.shadow.append(style, this.button, this.menu, this.panel.root);
  }

  createMenu() {
    const root = document.createElement("div");
    root.className = "ks-menu";
    root.setAttribute("role", "menu");
    root.setAttribute("aria-label", "Save to a Karakeep list");
    return root;
  }

  async openMenu(x, y) {
    if (this.settingsOpen) return;

    this.mount();
    this.menuOpen = true;
    this.renderMenuMessage("Loading lists…");
    this.menu.classList.add("visible");
    this.positionMenu(x, y);

    let lists;
    try {
      lists = await fetchLists();
    } catch (error) {
      if (!this.menuOpen) return;
      this.renderMenuError(error);
      this.positionMenu(x, y);
      return;
    }
    if (!this.menuOpen) return;

    this.renderMenuLists(lists);
    this.positionMenu(x, y);
  }

  closeMenu() {
    this.menuOpen = false;
    this.menu.classList.remove("visible");
    this.menu.textContent = "";
  }

  renderMenuMessage(message) {
    this.menu.textContent = "";

    const header = document.createElement("div");
    header.className = "ks-menu-header";
    header.textContent = "Save to list";

    const note = document.createElement("div");
    note.className = "ks-menu-note";
    note.textContent = message;

    this.menu.append(header, note);
  }

  renderMenuError(error) {
    let message = "Couldn't load your lists.";
    if (!getConfig()) {
      message = "Set your Karakeep server and API key first.";
    } else if (error instanceof SaveError && error.code === "auth") {
      message =
        "Your API key needs the lists scopes (lists:read, lists:readwrite).";
    } else if (error instanceof SaveError) {
      message = error.message;
    }
    this.renderMenuMessage(message);
  }

  renderMenuLists(lists) {
    this.menu.textContent = "";
    const defaultList = getDefaultList(this.handlers.pluginId);

    const header = document.createElement("div");
    header.className = "ks-menu-header";
    header.textContent = "Save to list";

    const body = document.createElement("div");
    body.append(this.menuItem("No list (inbox)", !defaultList, null));
    for (const list of lists) {
      const label = list.icon ? `${list.icon} ${list.name}` : list.name;
      body.append(this.menuItem(label, defaultList?.id === list.id, list));
    }
    if (lists.length === 0) {
      const empty = document.createElement("div");
      empty.className = "ks-menu-note";
      empty.textContent = "No editable lists yet.";
      body.append(empty);
    }

    const foot = document.createElement("div");
    foot.className = "ks-menu-foot";
    foot.textContent = "Becomes the default for this site.";

    this.menu.append(header, body, foot);
  }

  menuItem(label, checked, list) {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "ks-menu-item";
    item.setAttribute("role", "menuitemradio");
    item.setAttribute("aria-checked", checked ? "true" : "false");

    const check = document.createElement("span");
    check.className = "ks-menu-check";
    check.textContent = checked ? "✓" : "";

    const name = document.createElement("span");
    name.className = "ks-menu-label";
    name.textContent = label;

    item.append(check, name);
    item.addEventListener("pointerdown", (event) => event.stopPropagation());
    item.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.closeMenu();
      this.handlers.onSelectList(list);
    });
    return item;
  }

  positionMenu(x, y) {
    this.menu.style.left = `${x}px`;
    this.menu.style.top = `${y}px`;

    const rect = this.menu.getBoundingClientRect();
    const left = Math.min(x, window.innerWidth - rect.width - 8);
    const top = Math.min(y, window.innerHeight - rect.height - 8);
    this.menu.style.left = `${Math.max(8, left)}px`;
    this.menu.style.top = `${Math.max(8, top)}px`;
  }

  createPanel() {
    const root = document.createElement("div");
    root.className = "ks-panel";
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-label", "Karakeep settings");
    root.innerHTML = `
      <div class="ks-panel-header">
        <span>Karakeep</span>
        <button class="ks-close" type="button" aria-label="Close">×</button>
      </div>
      <label class="ks-field">
        <span>Server URL</span>
        <input class="ks-input ks-server" type="url" placeholder="https://karakeep.example.com" autocomplete="off" spellcheck="false" />
      </label>
      <label class="ks-field">
        <span>API key</span>
        <input class="ks-input ks-key" type="password" placeholder="Paste your API key" autocomplete="off" spellcheck="false" />
      </label>
      <div class="ks-actions">
        <button class="ks-primary" type="button">Save &amp; test</button>
      </div>
      <div class="ks-status" role="status"></div>
      <p class="ks-hint">Create a key with the <code>assets</code>,
      <code>bookmarks</code> and <code>lists</code> scopes.</p>
    `;

    const serverInput = root.querySelector(".ks-server");
    const keyInput = root.querySelector(".ks-key");
    const status = root.querySelector(".ks-status");
    const submit = root.querySelector(".ks-primary");

    root
      .querySelector(".ks-close")
      .addEventListener("click", () => this.closeSettings());
    submit.addEventListener("click", () => this.submitSettings());
    for (const input of [serverInput, keyInput]) {
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          this.submitSettings();
        }
      });
    }

    return { root, serverInput, keyInput, status, submit };
  }

  mount() {
    if (!this.host.isConnected) {
      document.documentElement.append(this.host);
    }
  }

  showButton(rect, state, message) {
    this.mount();
    this.setState(state, message);
    this.positionButton(rect);
    this.button.classList.add("visible");
  }

  hideButton() {
    this.button.classList.remove("visible");
  }

  setState(state, message) {
    this.button.dataset.state = state;
    this.button.innerHTML = ICONS[state];
    const label = message || TITLES[state];
    this.button.title = label;
    this.button.setAttribute("aria-label", label);
  }

  openSettings(message) {
    this.mount();
    this.hideButton();
    this.settingsOpen = true;

    const config = getConfig();
    const { serverInput, keyInput, status, root } = this.panel;
    const storageProblem = hasGmStorage()
      ? undefined
      : "This userscript manager isn't providing GM_setValue, so the API key can't be stored safely.";
    serverInput.value = config?.server || "";
    keyInput.value = config?.apiKey || "";
    status.textContent = storageProblem || message || "";
    status.dataset.tone = storageProblem || message ? "error" : "";
    root.classList.add("visible");
    setTimeout(() => serverInput.focus(), 0);
  }

  closeSettings() {
    this.settingsOpen = false;
    this.panel.root.classList.remove("visible");
  }

  setStatus(message, tone) {
    const { status } = this.panel;
    status.textContent = message;
    status.dataset.tone = tone || "";
  }

  async submitSettings() {
    const { serverInput, keyInput, submit } = this.panel;
    const server = serverInput.value.trim();
    const apiKey = keyInput.value.trim();

    if (!hasGmStorage()) {
      this.setStatus(
        "This userscript manager isn't providing GM_setValue, so the API key can't be stored safely. Enable the storage grant and reload.",
        "error",
      );
      return;
    }
    if (!/^https?:\/\//i.test(server) || !apiKey) {
      this.setStatus("Enter a server URL and an API key.", "error");
      return;
    }
    if (!saveConfig({ server, apiKey })) {
      this.setStatus("That server URL doesn't look right.", "error");
      return;
    }

    submit.disabled = true;
    this.setStatus("Testing connection…", "");
    try {
      const who = await testConnection();
      this.setStatus(`Connected as ${who}`, "ok");
      this.handlers.onSettingsChanged();
      setTimeout(() => this.closeSettings(), 900);
    } catch (error) {
      this.setStatus(describeTestError(error), "error");
    } finally {
      submit.disabled = false;
    }
  }

  positionButton(rect) {
    const maxLeft = window.innerWidth - BUTTON_SIZE - GAP;
    const maxTop = window.innerHeight - BUTTON_SIZE - GAP;
    const left = Math.max(
      GAP,
      Math.min(rect.right - BUTTON_SIZE - GAP, maxLeft),
    );
    const top = Math.max(
      GAP,
      Math.min(rect.bottom - BUTTON_SIZE - GAP, maxTop),
    );
    this.button.style.left = `${left}px`;
    this.button.style.top = `${top}px`;
  }
}
