/**
 * Inline action-bar button controller for plugins that inject a Save button
 * directly into a site's native UI (such as X's tweet action bar and photo
 * lightbox, replacing TwitterMediaHarvest's download button placement).
 */

import { MediaOverlays } from "./media-overlays.js";
import {
  getSavedSnapshot,
  isSaved,
  isSavedForMode,
  isSavedInSnapshot,
} from "./saved.js";
import { TITLES, createIcon } from "./ui.js";

export const INLINE_ATTR = "data-karakeep-inline";

const SCAN_DEBOUNCE_MS = 50;

const INLINE_STYLES = `
  :host {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
  }
  .ks-inline-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    width: 34.75px;
    height: 34.75px;
    padding: 0;
    border: 0;
    border-radius: 9999px;
    background: transparent;
    color: var(--ks-inline-color, rgb(113, 118, 123));
    cursor: pointer;
    transition: background-color 150ms ease, color 150ms ease;
    font: inherit;
  }
  .ks-inline-btn:hover,
  .ks-inline-btn:focus-visible {
    background: rgba(29, 155, 240, 0.1);
    color: #1d9bf0;
    outline: none;
  }
  .ks-inline-btn[data-state="saving"] {
    color: #1d9bf0;
    cursor: progress;
  }
  .ks-inline-btn[data-state="saved"] {
    color: #00ba7c;
  }
  .ks-inline-btn[data-state="saved"]:hover,
  .ks-inline-btn[data-state="saved"]:focus-visible {
    background: rgba(0, 186, 124, 0.1);
    color: #00ba7c;
  }
  .ks-inline-btn[data-state="error"] {
    color: #f4212e;
  }
  .ks-inline-btn[data-state="error"]:hover,
  .ks-inline-btn[data-state="error"]:focus-visible {
    background: rgba(244, 33, 46, 0.1);
    color: #f4212e;
  }
  .ks-inline-btn[data-variant="pill"] {
    width: 32px;
    height: 32px;
    background: rgba(255, 255, 255, 0.92);
    color: #111;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.22);
  }
  .ks-inline-btn[data-variant="pill"]:hover,
  .ks-inline-btn[data-variant="pill"]:focus-visible {
    background: #fff;
    color: #111;
  }
  .ks-inline-btn[data-variant="pill"][data-state="saving"] {
    background: rgba(20, 20, 22, 0.92);
    color: #fff;
  }
  .ks-inline-btn[data-variant="pill"][data-state="saved"],
  .ks-inline-btn[data-variant="pill"][data-state="saved"]:hover,
  .ks-inline-btn[data-variant="pill"][data-state="saved"]:focus-visible {
    background: #2e7d32;
    color: #fff;
  }
  .ks-inline-btn[data-variant="pill"][data-state="error"],
  .ks-inline-btn[data-variant="pill"][data-state="error"]:hover,
  .ks-inline-btn[data-variant="pill"][data-state="error"]:focus-visible {
    background: #b3261e;
    color: #fff;
  }
  .ks-inline-btn[data-variant="media"] {
    width: 36px;
    height: 36px;
    color: white;
    background: rgba(14, 17, 19, 0.88);
    border: 1px solid rgba(255, 255, 255, 0.65);
    box-shadow: 0 1px 5px rgba(0, 0, 0, 0.4);
  }
  .ks-inline-btn[data-variant="media"]:is(:hover, :focus-visible) {
    background: #1269af;
    outline: 2px solid white;
  }
  .ks-inline-btn[data-variant="media"][data-state="saved"] {
    background: #087449;
  }
  .ks-inline-btn[data-variant="media"][data-state="error"] {
    background: #b3261e;
  }
  .ks-inline-btn svg {
    width: 18.75px;
    height: 18.75px;
  }
  .ks-inline-btn .spin {
    animation: ks-inline-spin 800ms linear infinite;
  }
  @keyframes ks-inline-spin {
    to { transform: rotate(360deg); }
  }
  @media (prefers-reduced-motion: reduce) {
    .ks-inline-btn { transition: none; }
    .ks-inline-btn .spin { animation-duration: 2s; }
  }
`;

export function createInlineButton({
  color,
  variant = "ghost",
  onActivate,
  onContextMenu,
}) {
  const host = document.createElement("div");
  host.setAttribute(INLINE_ATTR, "");
  // Keep inline buttons clickable above stretched card links.
  host.style.cssText =
    "display:inline-flex;align-items:center;justify-content:center;flex:none;margin-left:4px;position:relative;z-index:5;pointer-events:auto;";
  if (color) {
    host.style.setProperty("--ks-inline-color", color);
  }

  for (const eventName of [
    "pointerdown",
    "mousedown",
    "mouseup",
    "click",
    "auxclick",
  ]) {
    host.addEventListener(eventName, (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
  }

  const shadow = host.attachShadow({ mode: "closed" });

  const style = document.createElement("style");
  style.textContent = INLINE_STYLES;

  const button = document.createElement("button");
  button.type = "button";
  button.className = "ks-inline-btn";
  button.dataset.variant = variant;
  button.dataset.state = "idle";
  button.replaceChildren(createIcon("idle"));
  button.title = TITLES.idle;
  button.setAttribute("aria-label", TITLES.idle);

  // Swallow pointer/click events so clicking the Karakeep action inside a
  // tweet card doesn't trigger X's card navigation.
  for (const eventName of ["pointerdown", "mousedown", "mouseup"]) {
    button.addEventListener(eventName, (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
  }
  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    onActivate();
  });
  button.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    event.stopPropagation();
    onContextMenu(event.clientX, event.clientY);
  });

  shadow.append(style, button);

  let state = "idle";
  let lastLabel = TITLES.idle;
  let icon = "idle";

  return {
    host,
    getState: () => state,
    setColor(nextColor) {
      if (nextColor) {
        host.style.setProperty("--ks-inline-color", nextColor);
      }
    },
    setState(nextState, message, nextIcon = nextState) {
      const label = message || TITLES[nextState];
      if (nextState === state && label === lastLabel && nextIcon === icon)
        return;
      state = nextState;
      button.dataset.state = nextState;
      if (icon !== nextIcon) {
        icon = nextIcon;
        button.replaceChildren(createIcon(icon));
      }
      if (label !== lastLabel) {
        lastLabel = label;
        button.title = label;
        button.setAttribute("aria-label", label);
      }
    },
  };
}

/**
 * Determine whether every current media item in a target has already been saved
 * to its effective destination (`"local"` for videos or local-mode sites,
 * `"karakeep"` for Karakeep-mode images).
 */
export function areTargetItemsSaved(
  items,
  mode = "karakeep",
  checkSaved = isSavedForMode,
) {
  if (!items || items.length === 0) return false;
  return items.every((item) => {
    if (!item?.key) return false;
    const itemMode =
      mode === "local" || item.type === "video" ? "local" : "karakeep";
    return checkSaved(item.key, itemMode);
  });
}

/**
 * Determine whether every current image in a target has already been saved.
 */
export function areTargetImagesSaved(images, plugin, checkSaved = isSaved) {
  if (!images || images.length === 0) return false;
  return images.every((img) => {
    const url = img.currentSrc || img.src || "";
    return Boolean(url) && checkSaved(plugin.getImageKey(url));
  });
}

export function classifyMutations(records) {
  let hasExternalChange = false;
  let hasExternalAddition = false;

  for (const record of records || []) {
    if (record.type === "childList") {
      for (const node of record.addedNodes || []) {
        if (node.nodeType === 1 && node.hasAttribute?.(INLINE_ATTR)) continue;
        hasExternalChange = true;
        if (node.nodeType === 1) {
          hasExternalAddition = true;
        }
      }
      for (const node of record.removedNodes || []) {
        if (node.nodeType === 1 && node.hasAttribute?.(INLINE_ATTR)) continue;
        hasExternalChange = true;
      }
    } else {
      hasExternalChange = true;
    }
  }

  return { hasExternalChange, hasExternalAddition };
}

export class InlineManager {
  constructor({ plugin, getOptions, onActivate, onContextMenu }) {
    this.plugin = plugin;
    this.getOptions = getOptions || (() => ({}));
    this.onActivate = onActivate;
    this.onContextMenu = onContextMenu;
    this.mountedByContainer = new WeakMap();
    this.entries = new Set();
    this.observer = null;
    this.scanTimer = undefined;
    this.frameId = 0;
    this.pendingFrameScan = false;
    this.overlays = null;
    this.onScroll = () => {
      if (!this.overlays) this.scheduleScan();
    };
    this.onPopState = () => this.scheduleScan();
    this.onMediaLoad = (event) => {
      if (event.target?.matches?.("img, video")) this.scheduleScan();
    };
  }

  start() {
    this.scan();

    if (typeof MutationObserver === "function" && document.body) {
      this.observer = new MutationObserver((records) =>
        this.onMutations(records),
      );
      this.observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["src", ...(this.plugin.inlineAttributes ?? [])],
      });
    }
    window.addEventListener("scroll", this.onScroll, { passive: true });
    window.addEventListener("popstate", this.onPopState);
    for (const event of this.plugin.inlineEvents ?? []) {
      document.addEventListener(event, this.onMediaLoad, true);
    }
  }

  destroy() {
    this.cancelScheduledScan();
    if (this.frameId && typeof window.cancelAnimationFrame === "function") {
      window.cancelAnimationFrame(this.frameId);
    }
    this.frameId = 0;
    this.pendingFrameScan = false;
    this.observer?.disconnect();
    this.observer = null;
    window.removeEventListener("scroll", this.onScroll);
    window.removeEventListener("popstate", this.onPopState);
    for (const event of this.plugin.inlineEvents ?? []) {
      document.removeEventListener(event, this.onMediaLoad, true);
    }
    for (const entry of this.entries) {
      this.unmount(entry);
    }
    this.overlays?.destroy();
    this.overlays = null;
  }

  unmount(entry) {
    this.overlays?.unmount(entry.control.host);
    entry.control.host.remove();
    this.mountedByContainer.delete(entry.target.container);
    this.entries.delete(entry);
  }

  cancelScheduledScan() {
    if (this.scanTimer !== undefined) {
      window.clearTimeout(this.scanTimer);
      this.scanTimer = undefined;
    }
  }

  onMutations(records) {
    const { hasExternalChange, hasExternalAddition } =
      classifyMutations(records);
    if (!hasExternalChange) {
      // A site can remove just our button while leaving its container intact.
      if (records.some((record) => record.removedNodes?.length)) {
        for (const entry of this.entries) {
          if (!entry.control.host.isConnected) {
            this.scheduleScan();
            break;
          }
        }
      }
      return;
    }

    if (hasExternalAddition) {
      if (!this.frameId) {
        // Scan synchronously inside the MutationObserver microtask (before the
        // browser paints) so hover-mounted buttons appear in the exact same
        // frame as the site's own native buttons.
        this.cancelScheduledScan();
        this.scan();
        if (typeof window.requestAnimationFrame === "function") {
          this.frameId = window.requestAnimationFrame(() => {
            this.frameId = 0;
            if (this.pendingFrameScan) {
              this.pendingFrameScan = false;
              this.scan();
            }
          });
        }
        return;
      }
      // Coalesce additional DOM insertions within the same frame to run right
      // before the next paint rather than waiting for the debounce timer.
      this.pendingFrameScan = true;
      return;
    }

    this.scheduleScan();
  }

  scheduleScan() {
    if (this.scanTimer !== undefined) return;
    this.scanTimer = window.setTimeout(() => {
      this.scanTimer = undefined;
      this.scan();
    }, SCAN_DEBOUNCE_MS);
  }

  getTargetItems(target, options = this.getOptions()) {
    if (typeof target.getMediaItems === "function") {
      return target.getMediaItems(options);
    }
    return (target.getImages?.() ?? []).map((img) => {
      const url = img.currentSrc || img.src || "";
      return {
        type: "image",
        img,
        key: url ? this.plugin.getImageKey(url) : "",
      };
    });
  }

  scan() {
    this.pruneDisconnected();

    const options = this.getOptions();
    const savedSnapshot = getSavedSnapshot();
    const targets = this.plugin.findInlineTargets(document, options);
    const activeContainers = new Set();

    for (const target of targets) {
      activeContainers.add(target.container);
      try {
        const existing = this.mountedByContainer.get(target.container);
        if (existing && existing.control.host.isConnected) {
          existing.target = target;
          if (target.color) existing.control.setColor(target.color);
          this.syncEntry(existing, options, savedSnapshot);
          continue;
        }

        const entry = { target, control: null, busy: false };
        const control = createInlineButton({
          color: target.color,
          variant: target.variant,
          onActivate: () => this.onActivate(entry),
          onContextMenu: (x, y) => this.onContextMenu(entry, x, y),
        });
        entry.control = control;

        if (target.variant === "media") {
          this.overlays ??= new MediaOverlays();
          this.overlays.mount(target.container, control.host);
        } else {
          target.container.append(control.host);
        }
        this.mountedByContainer.set(target.container, entry);
        this.entries.add(entry);
        this.syncEntry(entry, options, savedSnapshot);
      } catch (error) {
        console.warn("[karakeep] failed to mount inline button", error);
      }
    }

    // Remove buttons for containers that no longer have eligible media (e.g.
    // video-only tweets after switching from Local mode to Karakeep mode).
    for (const entry of this.entries) {
      if (entry.busy) continue;
      if (!activeContainers.has(entry.target.container)) {
        this.unmount(entry);
      }
    }
    this.overlays?.schedule();
  }

  syncEntry(entry, options = this.getOptions(), savedSnapshot) {
    if (entry.busy) return;
    const state = entry.control.getState();
    if (state === "error") return;

    const items = this.getTargetItems(entry.target, options);
    const allVideos =
      items.length > 0 && items.every((item) => item.type === "video");
    const goesLocal = options.mode === "local" || allVideos;
    const destLabel = goesLocal
      ? options.localFolder
        ? `Downloads/${options.localFolder}`
        : "Downloads"
      : "Karakeep";
    const menuHint =
      options.mode === "local"
        ? "right-click for options"
        : "right-click for list";

    const checkSaved = savedSnapshot
      ? (key, mode) => isSavedInSnapshot(savedSnapshot, key, mode)
      : isSavedForMode;
    if (areTargetItemsSaved(items, options.mode || "karakeep", checkSaved)) {
      const count = items.length;
      const label =
        count > 1
          ? `All ${count} items already saved (${menuHint})`
          : `Already saved (${menuHint})`;
      entry.control.setState("saved", label);
    } else {
      const count = items.length;
      const hasVideo = items.some((item) => item.type === "video");
      const noun = count > 1 ? `${count} items` : hasVideo ? "video" : "image";
      const label =
        count > 1 || goesLocal
          ? `Save ${noun} to ${destLabel} (${menuHint})`
          : TITLES.idle;
      const icon =
        entry.target.variant === "media" && goesLocal ? "download" : "idle";
      entry.control.setState("idle", label, icon);
    }
  }

  syncAll({ resetErrors = false } = {}) {
    this.pruneDisconnected();
    const options = this.getOptions();
    const savedSnapshot = getSavedSnapshot();
    for (const entry of this.entries) {
      if (resetErrors && entry.control.getState() === "error") {
        entry.control.setState("idle");
      }
      this.syncEntry(entry, options, savedSnapshot);
    }
  }

  pruneDisconnected() {
    for (const entry of this.entries) {
      if (
        !entry.control.host.isConnected ||
        entry.target.container.isConnected === false
      ) {
        this.unmount(entry);
      }
    }
  }
}
