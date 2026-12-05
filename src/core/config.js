/**
 * Configuration: which Karakeep server to talk to, the API key, and the default
 * list per site.
 *
 * Lists are keyed by plugin id, so Pinterest and X can each save into their own
 * Karakeep list. A site without an entry saves to the inbox.
 */

import { resetSaved } from "./saved.js";
import { readStorage, writeStorage } from "./storage.js";

export const CONFIG_KEY = "karakeep.config";

let config = normalizeConfig(readStorage(CONFIG_KEY, null));

export function getConfig() {
  return config;
}

/** The list new saves from this site go into, if one is set. */
export function getDefaultList(pluginId) {
  return config?.lists?.[pluginId];
}

/**
 * Set (or clear, with `null`) the default list for one site. Returns false when
 * the configuration isn't usable yet.
 */
export function setDefaultList(pluginId, list) {
  if (!pluginId) return false;

  const lists = { ...config?.lists };
  if (list?.id) {
    lists[pluginId] = { id: list.id, name: list.name ?? "" };
  } else {
    delete lists[pluginId];
  }

  return saveConfig({ lists });
}

export function normalizeConfig(raw) {
  if (!raw || typeof raw !== "object") return null;

  const server =
    typeof raw.server === "string" ? raw.server.trim().replace(/\/+$/, "") : "";
  const apiKey = typeof raw.apiKey === "string" ? raw.apiKey.trim() : "";
  if (!server || !apiKey) return null;
  if (!/^https?:\/\//i.test(server)) return null;

  return { server, apiKey, lists: normalizeLists(raw.lists) };
}

function normalizeLists(raw) {
  if (!raw || typeof raw !== "object") return {};

  const lists = {};
  for (const [pluginId, entry] of Object.entries(raw)) {
    if (!pluginId || !entry || typeof entry !== "object") continue;
    if (typeof entry.id !== "string" || !entry.id) continue;
    lists[pluginId] = {
      id: entry.id,
      name: typeof entry.name === "string" ? entry.name : "",
    };
  }
  return lists;
}

/**
 * Merge a partial update into the stored configuration. Returns false when the
 * result is not a usable configuration.
 */
export function saveConfig(partial) {
  const normalized = normalizeConfig({ ...config, ...partial });
  if (!normalized) return false;

  // Saved-image keys belong to one account on one server; drop them when either
  // changes so we don't claim images are saved when they aren't.
  const contextChanged =
    !config ||
    config.server !== normalized.server ||
    config.apiKey !== normalized.apiKey;

  config = normalized;
  writeStorage(CONFIG_KEY, config);

  if (contextChanged) {
    resetSaved();
  }

  return true;
}
