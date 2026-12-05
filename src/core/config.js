/**
 * The extension's configuration: which Karakeep server to talk to, the API key,
 * and the default list for new saves.
 */

import { resetSaved } from "./saved.js";
import { readStorage, writeStorage } from "./storage.js";

export const CONFIG_KEY = "karakeep.config";

let config = normalizeConfig(readStorage(CONFIG_KEY, null));

export function getConfig() {
  return config;
}

export function normalizeConfig(raw) {
  if (!raw || typeof raw !== "object") return null;

  const server =
    typeof raw.server === "string" ? raw.server.trim().replace(/\/+$/, "") : "";
  const apiKey = typeof raw.apiKey === "string" ? raw.apiKey.trim() : "";
  if (!server || !apiKey) return null;
  if (!/^https?:\/\//i.test(server)) return null;

  const listId =
    typeof raw.listId === "string" && raw.listId ? raw.listId : undefined;
  const listName =
    typeof raw.listName === "string" && raw.listName ? raw.listName : undefined;

  return { server, apiKey, listId, listName };
}

/**
 * Merge a partial update into the stored configuration. Returns false when the
 * result is not a usable configuration.
 */
export function saveConfig(partial) {
  const normalized = normalizeConfig({ ...config, ...partial });
  if (!normalized) return false;

  const serverChanged = !config || config.server !== normalized.server;
  config = normalized;
  writeStorage(CONFIG_KEY, config);

  if (serverChanged) {
    // Saved-image keys belong to a server; don't claim images are saved on a
    // different one.
    resetSaved();
  }

  return true;
}
