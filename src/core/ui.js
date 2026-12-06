/**
 * The in-page UI: save button, settings panel, and list menu.
 *
 * Everything lives in one closed shadow root appended to `<html>`, so the site's
 * CSS can't reach it and its React tree is never modified.
 */

import {
  getConfig,
  getDefaultList,
  isExplicitInbox,
  isInsecureRemoteServer,
  normalizeConfig,
  normalizeServerUrl,
  parseCustomHeadersJson,
  saveConfig,
} from "./config.js";
import {
  getDestination,
  sanitizeFolderPath,
  setDestination,
} from "./destination.js";
import { hasGmDownload } from "./download.js";
import { SaveError, hasGmRequest } from "./http.js";
import { describeTestError, fetchLists, testConnection } from "./karakeep.js";
import { hasGmStorage } from "./storage.js";

const SVG_NS = "http://www.w3.org/2000/svg";

const ICON_SPECS = {
  idle: {
    paths: [
      "M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z",
      "M12 7v6",
      "M9 10h6",
    ],
  },
  saving: {
    className: "spin",
    paths: ["M21 12a9 9 0 1 1-6.22-8.56"],
  },
  saved: {
    paths: ["M20 6L9 17l-5-5"],
  },
  error: {
    circles: [{ cx: "12", cy: "12", r: "9" }],
    paths: ["M12 8v5", "M12 16.5h.01"],
  },
};

/**
 * Build an icon `<svg>` via DOM APIs (no `innerHTML`), so strict Trusted Types
 * CSP sites like X never reject UI creation.
 */
export function createIcon(state) {
  const spec = ICON_SPECS[state] || ICON_SPECS.idle;
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  if (spec.className) svg.setAttribute("class", spec.className);

  for (const c of spec.circles || []) {
    const circle = document.createElementNS(SVG_NS, "circle");
    circle.setAttribute("cx", c.cx);
    circle.setAttribute("cy", c.cy);
    circle.setAttribute("r", c.r);
    svg.append(circle);
  }
  for (const d of spec.paths) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

function el(tag, attrs, ...children) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      if (value === undefined || value === false) continue;
      if (key === "className") node.className = value;
      else node.setAttribute(key, value === true ? "" : String(value));
    }
  }
  for (const child of children) {
    if (child !== undefined && child !== null) node.append(child);
  }
  return node;
}

export const TITLES = {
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
  .ks-select {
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
  .ks-section.hidden { display: none; }
  .ks-preview {
    margin: -4px 0 10px;
    font-size: 11px;
    color: #9ec5ff;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    word-break: break-all;
  }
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
  .ks-status[data-tone="warn"] { color: #ffd166; }
  .ks-warn {
    display: none;
    margin: -4px 0 10px;
    font-size: 11px;
    color: #ffd166;
  }
  .ks-warn.visible { display: block; }
  .ks-link {
    display: none;
    margin-bottom: 10px;
    font-size: 12px;
    color: #9ec5ff;
    text-decoration: none;
  }
  .ks-link.visible { display: inline-block; }
  .ks-link:hover { text-decoration: underline; }
  .ks-advanced {
    margin: 8px 0 4px;
    font-size: 12px;
    color: #a1a1a6;
  }
  .ks-advanced summary {
    cursor: pointer;
    user-select: none;
    margin-bottom: 6px;
  }
  .ks-textarea {
    box-sizing: border-box;
    width: 100%;
    min-height: 60px;
    padding: 8px 10px;
    border: 1px solid #34343a;
    border-radius: 8px;
    background: #0f0f11;
    color: #f2f2f3;
    font: 12px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace;
    resize: vertical;
    outline: none;
  }
  .ks-textarea:focus { border-color: #6b6b75; }
  .ks-checkbox {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    margin: 10px 0 6px;
    font-size: 12px;
    line-height: 1.4;
    color: #d8d8de;
    cursor: pointer;
    user-select: none;
  }
  .ks-checkbox.hidden { display: none; }
  .ks-checkbox input {
    margin: 2px 0 0;
    accent-color: #f2f2f3;
    cursor: pointer;
  }
  .ks-hint { margin: 10px 0 0; font-size: 11px; color: #7a7a82; }
  .ks-notice {
    position: fixed;
    right: 16px;
    bottom: 16px;
    display: none;
    padding: 8px 12px;
    border-radius: 10px;
    background: rgba(23, 23, 26, 0.94);
    color: #f2f2f3;
    box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45);
    font: 12px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  }
  .ks-notice.visible { display: block; }
  .ks-sr-only {
    position: fixed;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }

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
    this.menuRequestId = 0;
    this.noticeTimer = undefined;
    this.closeTimer = undefined;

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
    this.button.replaceChildren(createIcon("idle"));
    this.button.title = TITLES.idle;
    this.button.setAttribute("aria-label", TITLES.idle);
    this.button.setAttribute("aria-hidden", "true");
    this.button.tabIndex = -1;

    this.liveRegion = document.createElement("div");
    this.liveRegion.className = "ks-sr-only";
    this.liveRegion.setAttribute("role", "status");
    this.liveRegion.setAttribute("aria-live", "polite");

    this.notice = document.createElement("div");
    this.notice.className = "ks-notice";
    this.notice.setAttribute("role", "status");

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

    this.shadow.append(
      style,
      this.button,
      this.menu,
      this.panel.root,
      this.notice,
      this.liveRegion,
    );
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
    const requestId = ++this.menuRequestId;
    this.handlers.onMenuOpen?.();

    const dest = getDestination(this.handlers.pluginId);
    if (dest.mode === "local") {
      this.renderLocalMenu(dest);
      this.menu.classList.add("visible");
      this.positionMenu(x, y);
      return;
    }

    this.renderMenuMessage("Loading lists…");
    this.menu.classList.add("visible");
    this.positionMenu(x, y);

    let lists;
    try {
      lists = await fetchLists();
    } catch (error) {
      if (!this.menuOpen || requestId !== this.menuRequestId) return;
      this.renderMenuError(error);
      this.positionMenu(x, y);
      return;
    }
    if (!this.menuOpen || requestId !== this.menuRequestId) return;

    this.renderMenuLists(lists);
    this.positionMenu(x, y);
  }

  renderLocalMenu(dest) {
    this.menu.textContent = "";

    const header = document.createElement("div");
    header.className = "ks-menu-header";
    header.textContent = "Local download";

    const note = document.createElement("div");
    note.className = "ks-menu-note";
    note.textContent = dest.folder
      ? `Folder: Downloads/${dest.folder}`
      : "Folder: Downloads";

    const body = document.createElement("div");
    body.append(
      this.actionMenuItem("Change folder / settings…", () => {
        this.openSettings();
      }),
      this.actionMenuItem("Switch this site to Karakeep", () => {
        setDestination(this.handlers.pluginId, { mode: "karakeep" });
        this.handlers.onSettingsChanged();
        if (!getConfig()) {
          this.openSettings(
            "Switched to Karakeep. Enter your server URL and API key.",
          );
        } else {
          this.showNotice("Switched this site back to Karakeep.");
        }
      }),
    );

    this.menu.append(header, note, body);
  }

  actionMenuItem(label, onClick) {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "ks-menu-item";
    item.setAttribute("role", "menuitem");

    const name = document.createElement("span");
    name.className = "ks-menu-label";
    name.textContent = label;
    item.append(name);

    item.addEventListener("pointerdown", (event) => event.stopPropagation());
    item.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.closeMenu();
      onClick();
    });
    return item;
  }

  closeMenu() {
    this.menuRequestId += 1;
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
    const unconfigured = !getConfig();
    if (unconfigured) {
      message = "Set your Karakeep server and API key, or save locally.";
    } else if (error instanceof SaveError && error.code === "auth") {
      message =
        "Your API key needs the lists scopes (lists:read, lists:readwrite).";
    } else if (error instanceof SaveError) {
      message = error.message;
    }
    this.renderMenuMessage(message);
    if (unconfigured) {
      this.menu.append(
        this.actionMenuItem("Save locally to folder…", () => {
          this.openSettings(undefined, "local");
        }),
        this.actionMenuItem("Configure Karakeep…", () => {
          this.openSettings(undefined, "karakeep");
        }),
      );
    }
  }

  renderMenuLists(lists) {
    this.menu.textContent = "";
    const defaultList = getDefaultList(this.handlers.pluginId);
    const explicitInbox = isExplicitInbox(this.handlers.pluginId);
    const fallbackName =
      !defaultList && !explicitInbox && this.handlers.defaultListName
        ? this.handlers.defaultListName.trim().toLowerCase()
        : "";
    const inboxChecked =
      explicitInbox || (!defaultList && !this.handlers.defaultListName);

    const header = document.createElement("div");
    header.className = "ks-menu-header";
    header.textContent = "Save to list";

    const body = document.createElement("div");
    body.append(this.menuItem("No list (inbox)", inboxChecked, null));
    for (const list of lists) {
      const label = list.icon ? `${list.icon} ${list.name}` : list.name;
      const checked = defaultList
        ? defaultList.id === list.id
        : Boolean(
            fallbackName &&
            String(list.name || "")
              .trim()
              .toLowerCase() === fallbackName,
          );
      body.append(this.menuItem(label, checked, list));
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

    const localSwitch = this.actionMenuItem("Save locally to folder…", () => {
      this.openSettings(undefined, "local");
    });

    this.menu.append(header, body, localSwitch, foot);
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
    const siteLabel =
      this.handlers.pluginLabel || this.handlers.pluginId || "this site";

    const closeBtn = el(
      "button",
      { className: "ks-close", type: "button", "aria-label": "Close" },
      "×",
    );
    const modeSelect = el(
      "select",
      { className: "ks-select ks-mode" },
      el("option", { value: "karakeep" }, "Karakeep server"),
      el("option", { value: "local" }, "Local folder (Downloads)"),
    );
    const folderInput = el("input", {
      className: "ks-input ks-folder",
      type: "text",
      placeholder: "e.g. x or media/x",
      autocomplete: "off",
      spellcheck: "false",
    });
    const folderPreview = el("div", { className: "ks-preview" });
    const localSection = el(
      "div",
      { className: "ks-section ks-local-section hidden" },
      el(
        "label",
        { className: "ks-field" },
        el("span", null, "Subfolder (inside Downloads)"),
        folderInput,
      ),
      folderPreview,
      el(
        "p",
        { className: "ks-hint" },
        "No Karakeep server needed. On Firefox + Tampermonkey, set ",
        el("code", null, "Settings → Downloads → Download Mode"),
        " to ",
        el("strong", null, "Browser API"),
        " so subfolders work.",
      ),
    );

    const serverInput = el("input", {
      className: "ks-input ks-server",
      type: "url",
      placeholder: "https://karakeep.example.com",
      autocomplete: "off",
      spellcheck: "false",
    });
    const httpWarn = el(
      "div",
      { className: "ks-warn", role: "alert" },
      "HTTP sends your API key unencrypted over the network.",
    );
    const keysLink = el(
      "a",
      {
        className: "ks-link",
        target: "_blank",
        rel: "noopener noreferrer",
      },
      "Open API keys settings ↗",
    );
    const keyInput = el("input", {
      className: "ks-input ks-key",
      type: "password",
      placeholder: "Paste your API key",
      autocomplete: "off",
      spellcheck: "false",
    });
    const headersInput = el("textarea", {
      className: "ks-textarea ks-headers",
      placeholder: '{"CF-Access-Client-Id": "..."}',
      spellcheck: "false",
    });
    const advanced = el(
      "details",
      { className: "ks-advanced" },
      el("summary", null, "Extra headers (auth proxy, optional)"),
      headersInput,
      el(
        "p",
        { className: "ks-hint" },
        "JSON object sent only to your Karakeep server, never to image sites.",
      ),
    );
    const syncNativeCheckbox = el("input", {
      type: "checkbox",
      className: "ks-sync-native",
    });
    const syncNativeLabel = el(
      "label",
      {
        className: this.handlers.nativeSaveSyncLabel
          ? "ks-checkbox"
          : "ks-checkbox hidden",
      },
      syncNativeCheckbox,
      el("span", null, this.handlers.nativeSaveSyncLabel || ""),
    );
    const karakeepSection = el(
      "div",
      { className: "ks-section ks-karakeep-section" },
      el(
        "label",
        { className: "ks-field" },
        el("span", null, "Server URL"),
        serverInput,
      ),
      httpWarn,
      keysLink,
      el(
        "label",
        { className: "ks-field" },
        el("span", null, "API key"),
        keyInput,
      ),
      syncNativeLabel,
      advanced,
      el(
        "p",
        { className: "ks-hint" },
        "Create a key with ",
        el("code", null, "assets"),
        ", ",
        el("code", null, "bookmarks"),
        " and ",
        el("code", null, "lists"),
        " scopes (",
        el("code", null, "users:read"),
        " optional).",
      ),
    );

    const submit = el(
      "button",
      { className: "ks-primary", type: "button" },
      "Save & test",
    );
    const status = el("div", { className: "ks-status", role: "status" });

    const root = el(
      "div",
      {
        className: "ks-panel",
        role: "dialog",
        "aria-label": "Image saver settings",
      },
      el(
        "div",
        { className: "ks-panel-header" },
        el("span", null, "Save settings"),
        closeBtn,
      ),
      el(
        "label",
        { className: "ks-field" },
        el(
          "span",
          { className: "ks-mode-label" },
          `Destination for ${siteLabel}`,
        ),
        modeSelect,
      ),
      localSection,
      karakeepSection,
      el("div", { className: "ks-actions" }, submit),
      status,
    );

    const syncFolderPreview = () => {
      const clean = sanitizeFolderPath(folderInput.value);
      folderPreview.textContent = clean
        ? `Downloads/${clean}/<file>`
        : "Downloads/<file>";
    };

    const syncModeView = () => {
      const local = modeSelect.value === "local";
      localSection.classList.toggle("hidden", !local);
      karakeepSection.classList.toggle("hidden", local);
      submit.textContent = local ? "Save folder settings" : "Save & test";
      syncFolderPreview();
    };

    const syncServerHints = () => {
      const normalized = normalizeServerUrl(serverInput.value);
      httpWarn.classList.toggle(
        "visible",
        Boolean(normalized && isInsecureRemoteServer(normalized)),
      );
      if (normalized) {
        keysLink.href = `${normalized}/settings/api-keys`;
        keysLink.classList.add("visible");
      } else {
        keysLink.removeAttribute("href");
        keysLink.classList.remove("visible");
      }
    };

    modeSelect.addEventListener("change", syncModeView);
    folderInput.addEventListener("input", syncFolderPreview);
    serverInput.addEventListener("input", syncServerHints);
    closeBtn.addEventListener("click", () => this.closeSettings());
    submit.addEventListener("click", () => void this.submitSettings());
    for (const input of [folderInput, serverInput, keyInput]) {
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          void this.submitSettings();
        }
      });
    }

    return {
      root,
      modeSelect,
      folderInput,
      serverInput,
      httpWarn,
      keysLink,
      keyInput,
      syncNativeCheckbox,
      advanced,
      headersInput,
      status,
      submit,
      syncModeView,
      syncServerHints,
    };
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
    this.button.removeAttribute("aria-hidden");
    this.button.tabIndex = 0;
  }

  hideButton() {
    this.button.classList.remove("visible");
    this.button.setAttribute("aria-hidden", "true");
    this.button.tabIndex = -1;
  }

  setButtonVisible(visible) {
    if (visible) {
      this.button.classList.add("visible");
      this.button.removeAttribute("aria-hidden");
      this.button.tabIndex = 0;
    } else {
      this.hideButton();
    }
  }

  setState(state, message) {
    this.button.dataset.state = state;
    this.button.replaceChildren(createIcon(state));
    const label = message || TITLES[state];
    this.button.title = label;
    this.button.setAttribute("aria-label", label);
    if (state === "saved" || state === "error") {
      this.announce(label);
    }
  }

  announce(message) {
    this.mount();
    this.liveRegion.textContent = message;
  }

  showNotice(message) {
    this.mount();
    this.notice.textContent = message;
    this.notice.classList.add("visible");
    this.liveRegion.textContent = message;
    if (this.noticeTimer !== undefined) {
      window.clearTimeout(this.noticeTimer);
    }
    this.noticeTimer = window.setTimeout(() => {
      this.noticeTimer = undefined;
      this.notice.classList.remove("visible");
    }, 3200);
  }

  openSettings(message, modeOverride) {
    if (this.closeTimer !== undefined) {
      window.clearTimeout(this.closeTimer);
      this.closeTimer = undefined;
    }
    this.mount();
    this.hideButton();
    this.closeMenu();
    this.settingsOpen = true;

    const config = getConfig();
    const dest = getDestination(this.handlers.pluginId);
    const {
      modeSelect,
      folderInput,
      serverInput,
      keyInput,
      syncNativeCheckbox,
      advanced,
      headersInput,
      status,
      root,
      syncModeView,
      syncServerHints,
    } = this.panel;

    const activeMode = modeOverride || dest.mode;
    modeSelect.value = activeMode;
    folderInput.value = dest.folder;
    syncNativeCheckbox.checked = dest.syncNativeSave !== false;
    syncModeView();

    let grantProblem;
    if (activeMode === "local") {
      if (!hasGmDownload()) {
        grantProblem =
          "This userscript manager isn't providing GM_download. Enable the download grant and reload.";
      }
    } else if (!hasGmStorage()) {
      grantProblem =
        "This userscript manager isn't providing GM_setValue, so the API key can't be stored safely.";
    } else if (!hasGmRequest()) {
      grantProblem =
        "This userscript manager isn't providing GM_xmlhttpRequest, so requests can't be sent.";
    }

    serverInput.value = config?.server || "";
    // Never leave the stored API key sitting in the DOM input value.
    keyInput.value = "";
    keyInput.placeholder = config?.apiKey
      ? "Saved — leave blank to keep current key"
      : "Paste your API key";

    const hasHeaders =
      config?.customHeaders && Object.keys(config.customHeaders).length > 0;
    headersInput.value = hasHeaders
      ? JSON.stringify(config.customHeaders, null, 2)
      : "";
    advanced.open = Boolean(hasHeaders);

    syncServerHints();
    status.textContent = grantProblem || message || "";
    status.dataset.tone = grantProblem || message ? "error" : "";
    root.classList.add("visible");
    setTimeout(
      () => (activeMode === "local" ? folderInput : serverInput).focus(),
      0,
    );
  }

  closeSettings() {
    if (this.closeTimer !== undefined) {
      window.clearTimeout(this.closeTimer);
      this.closeTimer = undefined;
    }
    this.settingsOpen = false;
    this.panel.keyInput.value = "";
    this.panel.headersInput.value = "";
    this.panel.root.classList.remove("visible");
  }

  scheduleCloseSettings(delayMs) {
    if (this.closeTimer !== undefined) {
      window.clearTimeout(this.closeTimer);
    }
    this.closeTimer = window.setTimeout(() => {
      this.closeTimer = undefined;
      this.closeSettings();
    }, delayMs);
  }

  setStatus(message, tone) {
    const { status } = this.panel;
    status.textContent = message;
    status.dataset.tone = tone || "";
  }

  async submitSettings() {
    const {
      modeSelect,
      folderInput,
      serverInput,
      keyInput,
      syncNativeCheckbox,
      headersInput,
      submit,
    } = this.panel;
    const mode = modeSelect.value === "local" ? "local" : "karakeep";

    if (mode === "local") {
      if (!hasGmDownload()) {
        this.setStatus(
          "This userscript manager isn't providing GM_download. Enable the download grant and reload.",
          "error",
        );
        return;
      }
      const saved = setDestination(this.handlers.pluginId, {
        mode: "local",
        folder: folderInput.value,
      });
      const targetPath = saved?.folder
        ? `Downloads/${saved.folder}`
        : "Downloads";
      this.setStatus(`Saving locally to ${targetPath}`, "ok");
      this.handlers.onSettingsChanged();
      this.scheduleCloseSettings(700);
      return;
    }

    const existing = getConfig();
    const server = serverInput.value.trim();
    const enteredKey = keyInput.value.trim();
    const apiKey = enteredKey || existing?.apiKey || "";

    if (!hasGmStorage()) {
      this.setStatus(
        "This userscript manager isn't providing GM_setValue, so the API key can't be stored safely. Enable the storage grant and reload.",
        "error",
      );
      return;
    }
    if (!hasGmRequest()) {
      this.setStatus(
        "This userscript manager isn't providing GM_xmlhttpRequest. Enable the grant and reload.",
        "error",
      );
      return;
    }

    const parsedHeaders = parseCustomHeadersJson(headersInput.value);
    if (!parsedHeaders.ok) {
      this.setStatus(parsedHeaders.error, "error");
      return;
    }

    const candidate = normalizeConfig({
      server,
      apiKey,
      customHeaders: parsedHeaders.headers,
      lists: existing?.lists,
    });
    if (!candidate) {
      this.setStatus(
        "Enter a valid http(s) server URL (without query or credentials) and an API key.",
        "error",
      );
      return;
    }

    // Verify credentials before overwriting stored config or clearing dedupe history.
    submit.disabled = true;
    this.setStatus("Testing connection…", "");
    try {
      const who = await testConnection(candidate);
      if (
        !saveConfig({
          server: candidate.server,
          apiKey: candidate.apiKey,
          customHeaders: candidate.customHeaders,
        })
      ) {
        this.setStatus("Couldn't save settings to manager storage.", "error");
        return;
      }
      setDestination(this.handlers.pluginId, {
        mode: "karakeep",
        syncNativeSave: syncNativeCheckbox.checked,
      });
      this.setStatus(`Connected as ${who}`, "ok");
      this.handlers.onSettingsChanged();
      this.scheduleCloseSettings(900);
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
