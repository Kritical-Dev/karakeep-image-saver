/**
 * Bootstrap: pick the plugin for this host and wire the pointer/overlay
 * behaviour. Everything site-specific lives in `src/plugins/`.
 */

import { getPluginForHost } from "../plugins/index.js";
import { getConfig, getDefaultList, setDefaultList } from "./config.js";
import { addBookmarkToList } from "./karakeep.js";
import { pickTitle } from "./naming.js";
import { ERROR_MESSAGES, describeListError, performSave } from "./save.js";
import { getSavedEntry, isSaved, resetSaved } from "./saved.js";
import { hasGmStorage } from "./storage.js";
import { Overlay } from "./ui.js";

const MIN_IMAGE_SIZE = 120;
const POINTER_THROTTLE_MS = 80;
const HIDE_DELAY_MS = 250;
const SAVED_FLASH_MS = 1600;

/**
 * Find the image under the pointer. Hover overlays often sit above the `<img>`,
 * so this also looks inside the nearest interactive wrapper.
 */
function findImageAt(x, y, ownHost) {
  const elements = document.elementsFromPoint(x, y);

  for (const element of elements) {
    if (element === ownHost) continue;
    if (element instanceof HTMLImageElement) return element;
  }

  for (const element of elements.slice(0, 8)) {
    if (!(element instanceof Element) || element === ownHost) continue;
    const scope = element.closest("a, picture, figure, [role='link']");
    if (!scope) continue;
    for (const img of scope.querySelectorAll("img")) {
      if (containsPoint(img, x, y)) return img;
    }
  }

  return null;
}

function containsPoint(element, x, y) {
  const rect = element.getBoundingClientRect();
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
}

/** Copies to try, best first. The plugin knows which variants exist. */
function buildImageCandidates(img, plugin) {
  const current = img.currentSrc || img.src;
  const candidates = plugin.getImageCandidates?.(img) ?? [];
  if (current && !candidates.includes(current)) candidates.push(current);
  return candidates;
}

/**
 * Judge size by the larger of the rendered box and the image's intrinsic size,
 * so a large file shown as a thumbnail still counts. Both axes have to be
 * substantial, which filters out avatars, icons and thin banners.
 */
function isLargeEnough(img, rect) {
  const width = Math.max(rect.width, img.naturalWidth || 0);
  const height = Math.max(rect.height, img.naturalHeight || 0);
  return width >= MIN_IMAGE_SIZE && height >= MIN_IMAGE_SIZE;
}

function start() {
  const plugin = getPluginForHost(location.hostname);
  if (!plugin) return;

  if (!hasGmStorage()) {
    console.warn(
      "[karakeep] GM_setValue is unavailable, so the API key cannot be stored. Enable the userscript manager's storage grant.",
    );
  }

  let current = null;
  let hideTimer;
  let lastPointerCheck = 0;
  let busy = false;
  let needsAuth = false;

  // Saves are serialized: one image costs two API calls and the server allows
  // 30 of each per minute.
  let queue = Promise.resolve();
  function enqueue(task) {
    const run = queue.then(task, task);
    queue = run.catch(() => {});
    return run;
  }

  const overlay = new Overlay({
    pluginId: plugin.id,
    onActivate: () => activate(),
    onHoverStart: cancelHide,
    onHoverEnd: scheduleHide,
    onSettingsChanged: () => {
      needsAuth = false;
    },
    onSelectList: (list) => void selectList(list),
  });

  if (typeof GM_registerMenuCommand === "function") {
    GM_registerMenuCommand("Karakeep: settings", () => {
      overlay.openSettings();
    });
    GM_registerMenuCommand("Karakeep: forget saved images", () => {
      resetSaved();
      hideNow();
      console.info("[karakeep] cleared the saved-image memory");
    });
  }

  document.addEventListener("pointermove", onPointerMove, {
    passive: true,
    capture: true,
  });
  window.addEventListener("scroll", onScrollOrResize, {
    passive: true,
    capture: true,
  });
  window.addEventListener("resize", onScrollOrResize, { passive: true });
  document.addEventListener("mouseleave", hideNow);

  function onPointerMove(event) {
    if (overlay.settingsOpen || overlay.menuOpen) return;

    const now = performance.now();
    if (now - lastPointerCheck < POINTER_THROTTLE_MS) return;
    lastPointerCheck = now;

    const img = findImageAt(event.clientX, event.clientY, overlay.host);
    if (!img) {
      scheduleHide();
      return;
    }
    if (current?.img === img) return;
    showFor(img);
  }

  function showFor(img) {
    cancelHide();

    const url = img.currentSrc || img.src;
    if (!url || !plugin.isEligibleImage(img)) {
      hideNow();
      return;
    }

    const rect = img.getBoundingClientRect();
    if (!isLargeEnough(img, rect)) {
      hideNow();
      return;
    }

    const key = plugin.getImageKey(url);
    current = { img, key };
    if (isSaved(key)) {
      overlay.showButton(rect, "saved", "Already saved to Karakeep");
    } else {
      overlay.showButton(rect, "idle");
    }
  }

  async function activate() {
    if (!current) return;

    if (!hasGmStorage()) {
      overlay.openSettings();
      return;
    }

    const config = getConfig();
    if (!config) {
      overlay.openSettings(
        "Set your Karakeep server and API key to start saving images.",
      );
      return;
    }
    if (needsAuth) {
      overlay.openSettings("Sign in to Karakeep to start saving images.");
      return;
    }
    if (busy || isSaved(current.key)) return;

    const { img, key } = current;
    if (!(img.currentSrc || img.src)) return;

    const title = pickTitle(plugin.getTitleCandidates(img), plugin.label);
    const sourceUrl = plugin.getSourcePageUrl(img);
    const candidates = buildImageCandidates(img, plugin);
    const defaultList = getDefaultList(plugin.id);

    busy = true;
    overlay.setState("saving");

    const result = await enqueue(() =>
      performSave({
        candidates,
        imageKey: key,
        title,
        sourceUrl,
        listId: defaultList?.id,
      }),
    );

    busy = false;

    if (result.ok) {
      needsAuth = false;
      overlay.setState(
        "saved",
        result.warning ??
          (defaultList?.name ? `Saved to ${defaultList.name}` : undefined),
      );
      setTimeout(() => {
        if (current?.key === key) hideNow();
      }, SAVED_FLASH_MS);
      return;
    }

    needsAuth = result.code === "auth";
    overlay.setState(
      "error",
      ERROR_MESSAGES[result.code] || ERROR_MESSAGES.other,
    );
    if (needsAuth) {
      overlay.openSettings("Karakeep rejected the API key. Check it below.");
    }
  }

  function scheduleHide() {
    if (busy || overlay.menuOpen) return;
    cancelHide();
    hideTimer = window.setTimeout(hideNow, HIDE_DELAY_MS);
  }

  function onScrollOrResize() {
    overlay.closeMenu();
    scheduleHide();
  }

  function cancelHide() {
    if (hideTimer !== undefined) {
      window.clearTimeout(hideTimer);
      hideTimer = undefined;
    }
  }

  function hideNow() {
    if (busy) return;
    cancelHide();
    overlay.closeMenu();
    current = null;
    overlay.hideButton();
  }

  async function selectList(list) {
    if (!list) {
      setDefaultList(plugin.id, null);
      if (current) {
        overlay.setState(
          isSaved(current.key) ? "saved" : "idle",
          "New saves from this site go to your inbox",
        );
      }
      return;
    }

    setDefaultList(plugin.id, list);
    if (!getConfig() || !current) return;

    const existing = getSavedEntry(current.key);
    if (existing?.id) {
      // Already saved: attach the existing bookmark to the chosen list.
      try {
        await addBookmarkToList(list.id, existing.id);
        overlay.setState("saved", `Added to ${list.name}`);
      } catch (error) {
        console.warn("[karakeep] couldn't add to the list", error);
        overlay.setState("error", describeListError(error));
      }
      return;
    }

    await activate();
  }

  console.info(`[karakeep] image saver ready (${plugin.label})`);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", start, { once: true });
} else {
  start();
}
