/**
 * Bootstrap: pick the plugin for this host and wire inline action-bar buttons,
 * native-save sync, settings/menu UI, and GM menu commands.
 */

import { getPluginForHost } from "../plugins/index.js";
import { getDestination } from "./destination.js";
import { hasGmRequest } from "./http.js";
import { InlineManager } from "./inline.js";
import { clearListsCache } from "./karakeep.js";
import { createSaveController } from "./save-controller.js";
import { resetSaved } from "./saved.js";
import { hasGmStorage } from "./storage.js";
import { Overlay } from "./ui.js";

function start() {
  const plugin = getPluginForHost(location.hostname);
  if (!plugin || typeof plugin.findInlineTargets !== "function") return;

  if (!hasGmStorage()) {
    console.warn(
      "[karakeep] GM_setValue is unavailable, so the API key cannot be stored. Enable the userscript manager's storage grant.",
    );
  }
  if (!hasGmRequest()) {
    console.warn(
      "[karakeep] GM_xmlhttpRequest is unavailable, so requests cannot be sent. Enable the userscript manager's request grant.",
    );
  }

  let inlineManager = null;
  let controller = null;

  const overlay = new Overlay({
    pluginId: plugin.id,
    pluginLabel: plugin.label,
    defaultListName: plugin.defaultListName,
    defaultListIcon: plugin.defaultListIcon,
    nativeSaveSyncLabel: plugin.nativeSaveSyncLabel,
    onSettingsChanged: () => {
      controller?.setNeedsAuth(false);
      clearListsCache();
      inlineManager?.scan();
      inlineManager?.syncAll({ resetErrors: true });
    },
    onSelectList: (list) => void controller?.selectInlineList(list),
  });

  controller = createSaveController({
    plugin,
    overlay,
    getInlineManager: () => inlineManager,
  });

  if (typeof GM_registerMenuCommand === "function") {
    GM_registerMenuCommand("Karakeep: settings", () => {
      overlay.openSettings();
    });
    GM_registerMenuCommand(
      "Karakeep: save all visible posts on page",
      () => void controller.saveAllVisiblePosts(),
    );
    GM_registerMenuCommand("Karakeep: forget saved images", () => {
      resetSaved();
      inlineManager?.syncAll({ resetErrors: true });
      overlay.showNotice("Cleared saved-image memory.");
      console.info("[karakeep] cleared the saved-image memory");
    });
  }

  if (typeof plugin.observeNativeSave === "function") {
    plugin.observeNativeSave((payload) => {
      void controller.handleNativeSave(payload);
    });
  }

  inlineManager = new InlineManager({
    plugin,
    getOptions: () => {
      const dest = getDestination(plugin.id);
      return {
        mode: dest.mode,
        allowVideos: true,
        localFolder: dest.folder,
      };
    },
    onActivate: (entry) => void controller.activateInline(entry),
    onContextMenu: (entry, x, y) => {
      controller.setActiveInlineEntry(entry);
      void overlay.openMenu(x, y, controller.buildInlineMenuActions(entry));
    },
  });
  inlineManager.start();
  console.info(`[karakeep] image saver ready (${plugin.label}, inline)`);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", start, { once: true });
} else {
  start();
}
