/**
 * Bootstrap: pick the plugin for this host and wire either the hover overlay
 * (e.g. Pinterest) or inline action-bar buttons (e.g. X), supporting both
 * Karakeep server uploads and direct local folder downloads via `GM_download`.
 */

import { getPluginForHost } from "../plugins/index.js";
import {
  getConfig,
  getDefaultList,
  isExplicitInbox,
  setDefaultList,
} from "./config.js";
import { getDestination } from "./destination.js";
import { hasGmDownload, performLocalSave } from "./download.js";
import { SaveError, apiRequest, hasGmRequest } from "./http.js";
import { InlineManager } from "./inline.js";
import {
  addBookmarkToList,
  clearListsCache,
  findOrCreateListByName,
} from "./karakeep.js";
import { buildAutoTags, disambiguateTitles, pickTitle } from "./naming.js";
import { ERROR_MESSAGES, describeListError, performSave } from "./save.js";
import { getKarakeepBookmarkId, isSavedForMode, resetSaved } from "./saved.js";
import { hasGmStorage } from "./storage.js";
import {
  buildImageCandidates,
  findImageAt,
  isHttpsUrl,
  isLargeEnough,
} from "./targeting.js";
import { Overlay } from "./ui.js";

const SAVED_FLASH_MS = 1600;

function start() {
  const plugin = getPluginForHost(location.hostname);
  if (!plugin) return;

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

  const isInlineMode = typeof plugin.findInlineTargets === "function";

  let current = null;
  let activeInlineEntry = null;
  let inlineManager = null;
  let hoverFrame = 0;
  let flashTimer;
  let lastPointer = null;
  let buttonHovered = false;
  let busy = false;
  let needsAuth = false;
  // Tracks a list picked via right-click while a save is already in flight.
  let pendingList;
  let batchCancel = null;

  // Saves are serialized: one image costs two API calls and the server allows
  // 30 of each per minute.
  let queue = Promise.resolve();
  function enqueue(task) {
    const run = queue.then(task, task);
    queue = run.catch(() => {});
    return run;
  }

  function filterAllowedMediaUrls(urls) {
    const seen = new Set();
    const safe = [];
    for (const url of urls || []) {
      if (!isHttpsUrl(url)) continue;
      if (!plugin.isAllowedImageUrl(url)) continue;
      if (seen.has(url)) continue;
      seen.add(url);
      safe.push(url);
    }
    return safe;
  }

  async function fetchPluginMetadataJson(url, options = {}) {
    if (!isHttpsUrl(url) || !plugin.isAllowedMetadataUrl?.(url)) {
      throw new SaveError("unsupported", "Blocked metadata URL");
    }
    const headers = {};
    if (options?.headers && typeof options.headers === "object") {
      for (const [name, value] of Object.entries(options.headers)) {
        const lower = name.toLowerCase();
        if (
          (lower === "accept" || lower === "authorization") &&
          typeof value === "string" &&
          value &&
          !/[\r\n]/.test(value)
        ) {
          headers[name] = value;
        }
      }
    }
    let response;
    try {
      response = await apiRequest({ method: "GET", url, headers });
    } catch (error) {
      if (error instanceof SaveError && error.code === "grant_missing") {
        throw error;
      }
      throw new SaveError(
        "network",
        "Couldn't fetch video metadata",
        error?.message || "",
      );
    }
    if (response.status < 200 || response.status >= 300) {
      throw new SaveError(
        "unsupported",
        "Couldn't extract MP4 stream for this video",
        `HTTP ${response.status}`,
        false,
        response.status,
      );
    }
    try {
      return JSON.parse(response.text);
    } catch {
      throw new SaveError(
        "unsupported",
        "Couldn't extract MP4 stream for this video",
        "Invalid metadata JSON",
      );
    }
  }

  const overlay = new Overlay({
    pluginId: plugin.id,
    pluginLabel: plugin.label,
    defaultListName: plugin.defaultListName,
    defaultListIcon: plugin.defaultListIcon,
    nativeSaveSyncLabel: plugin.nativeSaveSyncLabel,
    onActivate: () => void activate(),
    onHoverStart: () => {
      buttonHovered = true;
    },
    onHoverEnd: () => {
      buttonHovered = false;
      if (lastPointer) {
        scheduleHoverSync();
      } else {
        hideNow();
      }
    },
    onMenuOpen: () => {
      cancelFlash();
    },
    onSettingsChanged: () => {
      needsAuth = false;
      clearListsCache();
      if (isInlineMode) {
        inlineManager?.scan();
        inlineManager?.syncAll({ resetErrors: true });
      }
    },
    onSelectList: (list) =>
      void (isInlineMode ? selectInlineList(list) : selectList(list)),
  });

  if (typeof GM_registerMenuCommand === "function") {
    GM_registerMenuCommand("Karakeep: settings", () => {
      overlay.openSettings();
    });
    if (isInlineMode) {
      GM_registerMenuCommand(
        "Karakeep: save all visible posts on page",
        () => void saveAllVisiblePosts(),
      );
    }
    GM_registerMenuCommand("Karakeep: forget saved images", () => {
      resetSaved();
      if (isInlineMode) {
        inlineManager?.syncAll({ resetErrors: true });
      } else {
        hideNow();
      }
      overlay.showNotice("Cleared saved-image memory.");
      console.info("[karakeep] cleared the saved-image memory");
    });
  }

  function ensureReadyForItems(items) {
    const dest = getDestination(plugin.id);
    const needsLocal = items.some(
      (item) => dest.mode === "local" || item.type === "video",
    );
    const needsKarakeep = items.some(
      (item) => dest.mode === "karakeep" && item.type !== "video",
    );

    if (needsLocal && !hasGmDownload()) {
      overlay.openSettings(
        "Enable GM_download in your userscript manager to save locally.",
        "local",
      );
      return false;
    }

    if (needsKarakeep) {
      if (!hasGmStorage() || !hasGmRequest()) {
        overlay.openSettings();
        return false;
      }
      if (!getConfig()) {
        overlay.openSettings(
          "Set your Karakeep server and API key — or switch destination to Local folder.",
        );
        return false;
      }
      if (needsAuth) {
        overlay.openSettings("Sign in to Karakeep to start saving images.");
        return false;
      }
    }

    return true;
  }

  function ensureReadyToSave() {
    return ensureReadyForItems([{ type: "image" }]);
  }

  async function resolveCollectionList(collectionName) {
    if (!collectionName) return undefined;
    try {
      const resolved = await enqueue(() =>
        findOrCreateListByName(collectionName, {
          icon: plugin.defaultListIcon || "📌",
        }),
      );
      return resolved.list;
    } catch (error) {
      console.warn(
        `[karakeep] couldn't resolve collection list "${collectionName}"`,
        error,
      );
      return undefined;
    }
  }

  async function saveMediaItems(
    rawItems,
    { list, force = false, onProgress } = {},
  ) {
    const dest = getDestination(plugin.id);

    const prepared = rawItems
      .filter((item) => item && item.key)
      .map((item) => ({
        ...item,
        candidates: filterAllowedMediaUrls(item.candidates),
      }))
      .filter(
        (item) =>
          item.candidates.length > 0 ||
          typeof item.resolveCandidates === "function",
      );

    const rawTitles = prepared.map(
      (item) => item.title || `${plugin.label} media`,
    );
    const uniqueTitles = disambiguateTitles(rawTitles);
    const unsaved = prepared
      .map((item, idx) => ({
        ...item,
        title: uniqueTitles[idx],
        batchIndex: idx + 1,
      }))
      .filter((item) => {
        if (force) return true;
        const itemMode =
          dest.mode === "local" || item.type === "video" ? "local" : "karakeep";
        return !isSavedForMode(item.key, itemMode);
      });

    const gallerySubfolder =
      dest.gallerySubfolders && prepared.length > 1 ? rawTitles[0] : undefined;

    let savedCount = 0;
    let localCount = 0;
    let karakeepCount = 0;
    let warning;
    let lastFailure = null;
    let lastListName = list?.name;
    const bookmarkIds = [];

    for (let i = 0; i < unsaved.length; i += 1) {
      const item = unsaved[i];
      onProgress?.(i + 1, unsaved.length);

      let candidates = item.candidates;
      if (
        candidates.length === 0 &&
        typeof item.resolveCandidates === "function"
      ) {
        try {
          const resolved = await item.resolveCandidates(
            fetchPluginMetadataJson,
          );
          candidates = filterAllowedMediaUrls(resolved);
        } catch (error) {
          console.warn("[karakeep] couldn't resolve media URL", error);
          lastFailure = {
            ok: false,
            code: error instanceof SaveError ? error.code : "network",
            message:
              error instanceof SaveError
                ? error.message
                : "Couldn't find a downloadable video stream",
          };
          continue;
        }
      }

      if (candidates.length === 0) {
        lastFailure = {
          ok: false,
          code: "unsupported",
          message:
            item.type === "video"
              ? "Couldn't extract MP4 stream for this video"
              : "No downloadable media URL found",
        };
        continue;
      }

      // Videos always download locally because Karakeep asset bookmarks only
      // accept images and PDFs.
      const saveLocally = dest.mode === "local" || item.type === "video";
      let targetList = list;
      if (
        !saveLocally &&
        dest.karakeepListMode === "collection" &&
        item.meta?.collection
      ) {
        targetList =
          (await resolveCollectionList(item.meta.collection)) || list;
      }
      if (targetList?.name) lastListName = targetList.name;

      const tags =
        !saveLocally && dest.autoTag
          ? buildAutoTags({ site: plugin.id, ...item.meta })
          : undefined;

      const result = await enqueue(() =>
        saveLocally
          ? performLocalSave({
              candidates,
              imageKey: item.key,
              title: item.title,
              folder: dest.folder,
              filenameTemplate: dest.filenameTemplate,
              gallerySubfolder,
              meta: { site: plugin.id, ...item.meta },
              index: prepared.length > 1 ? item.batchIndex : undefined,
              mediaType: item.type,
            })
          : performSave({
              candidates,
              imageKey: item.key,
              title: item.title,
              sourceUrl: item.sourceUrl,
              listId: targetList?.id,
              tags,
            }),
      );

      if (result.ok) {
        savedCount += 1;
        if (saveLocally) localCount += 1;
        else karakeepCount += 1;
        if (result.bookmarkId) bookmarkIds.push(result.bookmarkId);
        if (result.listNotFound && targetList?.id === list?.id) {
          setDefaultList(plugin.id, null, { clear: true });
        }
        if (result.warning && !warning) {
          warning = result.warning;
        }
        continue;
      }

      lastFailure = result;
      if (
        result.code === "auth" ||
        result.code === "rate_limited" ||
        result.code === "grant_missing"
      ) {
        break;
      }
    }

    return {
      ok: !lastFailure,
      mode: dest.mode,
      folder: dest.folder,
      listName: lastListName,
      savedCount,
      localCount,
      karakeepCount,
      attempted: unsaved.length,
      total: prepared.length,
      bookmarkIds,
      warning,
      lastFailure,
    };
  }

  function getEntryMediaItems(entry, { allSlides = false } = {}) {
    if (typeof entry.target.getMediaItems === "function") {
      return entry.target.getMediaItems({ allowVideos: true, allSlides });
    }
    return (entry.target.getImages?.() ?? []).map((img) => {
      const url = img.currentSrc || img.src || "";
      return {
        type: "image",
        key: url ? plugin.getImageKey(url) : "",
        candidates: buildImageCandidates(img, plugin),
        title: pickTitle(plugin.getTitleCandidates(img), plugin.label, plugin),
        sourceUrl: plugin.getSourcePageUrl(img),
        meta: plugin.getItemMeta?.(img) || { site: plugin.id },
      };
    });
  }

  async function resolveEffectiveDefaultList() {
    const configured = getDefaultList(plugin.id);
    if (configured) return configured;
    if (isExplicitInbox(plugin.id) || !plugin.defaultListName) {
      return undefined;
    }

    try {
      const resolved = await enqueue(() =>
        findOrCreateListByName(plugin.defaultListName, {
          icon: plugin.defaultListIcon,
        }),
      );
      setDefaultList(plugin.id, resolved.list);
      return resolved.list;
    } catch (error) {
      console.warn(
        `[karakeep] couldn't auto-resolve default list "${plugin.defaultListName}"`,
        error,
      );
      return undefined;
    }
  }

  async function openEntryOriginal(entry) {
    const items = getEntryMediaItems(entry);
    const first = items[0];
    if (!first) return;
    let candidates = filterAllowedMediaUrls(first.candidates);
    if (
      candidates.length === 0 &&
      typeof first.resolveCandidates === "function"
    ) {
      try {
        candidates = filterAllowedMediaUrls(
          await first.resolveCandidates(fetchPluginMetadataJson),
        );
      } catch (error) {
        console.warn("[karakeep] couldn't resolve media URL", error);
      }
    }
    if (candidates[0]) {
      window.open(candidates[0], "_blank", "noopener,noreferrer");
    } else {
      overlay.showNotice("Couldn't find a full-resolution media URL.");
    }
  }

  async function activateInline(
    entry,
    { force = false, allSlides = false } = {},
  ) {
    if (entry.busy) return;

    const items = getEntryMediaItems(entry, { allSlides });
    if (items.length === 0) return;

    const dest = getDestination(plugin.id);
    const unsavedItems = force
      ? items
      : items.filter((item) => {
          const itemMode =
            dest.mode === "local" || item.type === "video"
              ? "local"
              : "karakeep";
          return !isSavedForMode(item.key, itemMode);
        });
    if (unsavedItems.length === 0) {
      inlineManager?.syncAll();
      return;
    }

    if (!ensureReadyForItems(unsavedItems)) return;

    const needsKarakeepList =
      dest.mode === "karakeep" &&
      unsavedItems.some((item) => item.type !== "video");
    entry.busy = true;
    entry.control.setState("saving");
    const defaultList = needsKarakeepList
      ? await resolveEffectiveDefaultList()
      : undefined;

    const summary = await saveMediaItems(items, {
      list: defaultList,
      force,
      onProgress: (index, total) => {
        if (total > 1) {
          entry.control.setState("saving", `Saving ${index}/${total}…`);
        }
      },
    });

    entry.busy = false;

    if (summary.ok) {
      needsAuth = false;
      const countText =
        summary.total > 1 ? `Saved ${summary.total} items` : "Saved";
      const destText = summary.folder
        ? `Downloads/${summary.folder}`
        : "Downloads";
      const listDisplay = summary.listName || defaultList?.name;
      let label;
      if (summary.localCount > 0 && summary.karakeepCount === 0) {
        label = `${countText} to ${destText}`;
      } else if (summary.localCount > 0 && summary.karakeepCount > 0) {
        label = `Saved ${summary.karakeepCount} to Karakeep and ${summary.localCount} to ${destText}`;
      } else {
        label =
          summary.warning ??
          (listDisplay
            ? `${countText} to ${listDisplay}`
            : `${countText} to Karakeep`);
      }
      entry.control.setState("saved", label);
      overlay.announce(label);
      inlineManager?.syncAll();
      return;
    }

    const failure = summary.lastFailure;
    needsAuth = failure?.code === "auth";
    const errorLabel =
      summary.savedCount > 0
        ? `Saved ${summary.savedCount}/${summary.attempted} — click to retry remaining`
        : failure?.message ||
          ERROR_MESSAGES[failure?.code] ||
          ERROR_MESSAGES.other;
    entry.control.setState("error", errorLabel);
    overlay.announce(errorLabel);

    if (needsAuth) {
      overlay.openSettings("Karakeep rejected the API key. Check it below.");
    }
    inlineManager?.syncAll();
  }

  async function saveAllVisiblePosts() {
    if (!inlineManager) return;
    if (batchCancel) {
      batchCancel();
      overlay.showNotice("Stopped batch save.");
      return;
    }

    inlineManager.scan();
    const dest = getDestination(plugin.id);
    const pendingEntries = Array.from(inlineManager.entries).filter((entry) => {
      if (entry.busy || !entry.control.host.isConnected) return false;
      const items = getEntryMediaItems(entry);
      return items.some((item) => {
        const mode =
          dest.mode === "local" || item.type === "video" ? "local" : "karakeep";
        return !isSavedForMode(item.key, mode);
      });
    });

    if (pendingEntries.length === 0) {
      overlay.showNotice("All visible posts are already saved.");
      return;
    }

    let cancelled = false;
    batchCancel = () => {
      cancelled = true;
    };

    let done = 0;
    try {
      for (let i = 0; i < pendingEntries.length; i += 1) {
        if (cancelled || needsAuth) break;
        overlay.showNotice(
          `Batch saving ${i + 1}/${pendingEntries.length} (run menu command again to stop)…`,
        );
        await activateInline(pendingEntries[i]);
        done += 1;
      }
    } finally {
      batchCancel = null;
    }

    if (!cancelled) {
      overlay.showNotice(`Batch save finished (${done} posts processed).`);
    }
  }

  function buildInlineMenuActions(entry) {
    const activeItems = getEntryMediaItems(entry);
    const allItems = getEntryMediaItems(entry, { allSlides: true });
    return {
      onOpenOriginal: () => void openEntryOriginal(entry),
      onForceSave: () => void activateInline(entry, { force: true }),
      ...(allItems.length > activeItems.length
        ? {
            onSaveAllSlides: () =>
              void activateInline(entry, { allSlides: true }),
          }
        : {}),
    };
  }

  async function selectInlineList(list) {
    const entry = activeInlineEntry;
    activeInlineEntry = null;

    if (!list) {
      setDefaultList(plugin.id, null);
      overlay.showNotice(`New saves from ${plugin.label} go to your inbox.`);
      return;
    }

    if (list.autoDefault) {
      setDefaultList(plugin.id, null, { clear: true });
      overlay.showNotice(
        `New saves from ${plugin.label} will auto-save to "${list.name}".`,
      );
      if (entry) {
        await activateInline(entry);
      }
      return;
    }

    setDefaultList(plugin.id, list);
    if (!entry || !getConfig()) return;

    const allItems = getEntryMediaItems(entry);
    const items = allItems.filter((item) => item.type !== "video");
    if (items.length === 0) {
      if (allItems.some((item) => item.type === "video")) {
        overlay.showNotice(
          `Default list set to ${list.name} for photos (videos always save locally).`,
        );
      }
      return;
    }

    const alreadySaved = [];
    let hasUnsaved = false;
    for (const item of items) {
      const bookmarkId = getKarakeepBookmarkId(item.key);
      if (bookmarkId) {
        alreadySaved.push(bookmarkId);
      } else {
        hasUnsaved = true;
      }
    }

    if (alreadySaved.length > 0 && !entry.busy) {
      entry.busy = true;
      entry.control.setState("saving", `Adding to ${list.name}…`);
      let listError = null;
      for (const bookmarkId of alreadySaved) {
        try {
          await enqueue(() => addBookmarkToList(list.id, bookmarkId));
        } catch (error) {
          if (error instanceof SaveError && error.status === 404) {
            setDefaultList(plugin.id, null, { clear: true });
          }
          listError = error;
          console.warn("[karakeep] couldn't add to the list", error);
          break;
        }
      }
      entry.busy = false;

      if (listError) {
        entry.control.setState("error", describeListError(listError));
        return;
      }
      if (!hasUnsaved) {
        const label = `Added to ${list.name}`;
        entry.control.setState("saved", label);
        overlay.announce(label);
        inlineManager?.syncAll();
        return;
      }
    }

    if (hasUnsaved) {
      await activateInline(entry);
    }
  }

  async function handleNativeSave(payload) {
    const dest = getDestination(plugin.id);
    if (dest.mode !== "karakeep" || !dest.syncNativeSave) return;
    if (!getConfig() || !hasGmStorage() || !hasGmRequest() || needsAuth) return;

    const listName = payload?.listName;
    const listIcon = payload?.icon || plugin.defaultListIcon;
    const rawImages = Array.isArray(payload?.images)
      ? payload.images
      : payload?.img
        ? [payload.img]
        : [];
    if (!listName || rawImages.length === 0) return;

    // Capture card/tweet metadata synchronously before the site updates or
    // unmounts elements after its own Save/Bookmark click completes.
    const prepared = [];
    const seenKeys = new Set();
    for (const img of rawImages) {
      const url = img?.currentSrc || img?.src || "";
      if (!url || !plugin.isEligibleImage(img)) continue;
      const candidates = buildImageCandidates(img, plugin);
      if (candidates.length === 0) continue;
      const imageKey = plugin.getImageKey(url);
      if (!imageKey || seenKeys.has(imageKey)) continue;
      seenKeys.add(imageKey);
      prepared.push({
        imageKey,
        candidates,
        title: pickTitle(plugin.getTitleCandidates(img), plugin.label, plugin),
        sourceUrl: plugin.getSourcePageUrl(img),
      });
    }
    if (prepared.length === 0) return;

    const uniqueTitles = disambiguateTitles(prepared.map((item) => item.title));
    const items = prepared.map((item, idx) => ({
      ...item,
      title: uniqueTitles[idx],
    }));

    await enqueue(async () => {
      let resolved;
      try {
        resolved = await findOrCreateListByName(listName, { icon: listIcon });
      } catch (error) {
        console.warn("[karakeep] couldn't resolve matching list", error);
        if (error instanceof SaveError && error.code === "auth") {
          needsAuth = error.status === 401;
          overlay.showNotice(
            error.status === 403
              ? "Karakeep sync needs lists:read and lists:readwrite API scopes."
              : "Karakeep rejected the API key. Check settings.",
          );
        } else {
          overlay.showNotice(`Karakeep list "${listName}" couldn't be synced.`);
        }
        return;
      }

      let savedCount = 0;
      let attachedCount = 0;
      let warning;
      let lastFailure = null;

      for (const item of items) {
        const existingBookmarkId = getKarakeepBookmarkId(item.imageKey);
        if (existingBookmarkId) {
          try {
            await addBookmarkToList(resolved.list.id, existingBookmarkId);
            attachedCount += 1;
          } catch (error) {
            if (error instanceof SaveError && error.status === 404) {
              clearListsCache();
              try {
                resolved = await findOrCreateListByName(listName, {
                  icon: listIcon,
                  forceRefresh: true,
                });
                await addBookmarkToList(resolved.list.id, existingBookmarkId);
                attachedCount += 1;
              } catch (retryError) {
                console.warn(
                  "[karakeep] couldn't attach saved item to list",
                  retryError,
                );
                if (!warning) warning = describeListError(retryError);
              }
            } else {
              console.warn(
                "[karakeep] couldn't attach saved item to list",
                error,
              );
              if (!warning) warning = describeListError(error);
            }
          }
          continue;
        }

        const tags = dest.autoTag
          ? buildAutoTags({
              site: plugin.id,
              collection:
                listName !== plugin.defaultListName ? listName : undefined,
            })
          : undefined;

        const result = await performSave({
          candidates: item.candidates,
          imageKey: item.imageKey,
          title: item.title,
          sourceUrl: item.sourceUrl,
          listId: resolved.list.id,
          tags,
        });

        if (result.ok) {
          needsAuth = false;
          savedCount += 1;
          let itemWarning = result.warning;
          if (result.listNotFound && result.bookmarkId) {
            clearListsCache();
            try {
              resolved = await findOrCreateListByName(listName, {
                icon: listIcon,
                forceRefresh: true,
              });
              await addBookmarkToList(resolved.list.id, result.bookmarkId);
              itemWarning = undefined;
            } catch (retryError) {
              itemWarning = describeListError(retryError);
            }
          }
          if (itemWarning && !warning) warning = itemWarning;
          continue;
        }

        lastFailure = result;
        if (result.code === "auth") {
          needsAuth = true;
          break;
        }
        if (result.code === "rate_limited") {
          break;
        }
      }

      const totalDone = savedCount + attachedCount;
      if (totalDone > 0) {
        const countLabel = totalDone > 1 ? ` ${totalDone} images` : "";
        let notice;
        if (warning) {
          notice = warning;
        } else if (resolved.created) {
          notice = `Created Karakeep list "${resolved.list.name}" & saved${countLabel || " image"}`;
        } else if (savedCount > 0) {
          notice = `Saved${countLabel} to Karakeep list "${resolved.list.name}"`;
        } else {
          notice = `Added${countLabel} to Karakeep list "${resolved.list.name}"`;
        }
        overlay.showNotice(notice);
        inlineManager?.syncAll();
        return;
      }

      if (lastFailure) {
        overlay.showNotice(
          `Karakeep sync failed: ${lastFailure.message || ERROR_MESSAGES[lastFailure.code] || ERROR_MESSAGES.other}`,
        );
      } else if (warning) {
        overlay.showNotice(warning);
      }
    });
  }

  if (typeof plugin.observeNativeSave === "function") {
    plugin.observeNativeSave((payload) => {
      void handleNativeSave(payload);
    });
  }

  if (isInlineMode) {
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
      onActivate: (entry) => void activateInline(entry),
      onContextMenu: (entry, x, y) => {
        activeInlineEntry = entry;
        void overlay.openMenu(x, y, buildInlineMenuActions(entry));
      },
    });
    inlineManager.start();
    console.info(`[karakeep] image saver ready (${plugin.label}, inline)`);
    return;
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
  document.addEventListener("mouseleave", () => {
    lastPointer = null;
    hideNow();
  });

  function scheduleHoverSync() {
    if (hoverFrame) return;
    hoverFrame = window.requestAnimationFrame(() => {
      hoverFrame = 0;
      if (!lastPointer) {
        hideNow();
        return;
      }
      syncHoverAt(lastPointer.x, lastPointer.y);
    });
  }

  function syncHoverAt(x, y) {
    if (overlay.settingsOpen || overlay.menuOpen || busy) return;
    if (buttonHovered) {
      if (current?.img?.isConnected) {
        overlay.positionButton(current.img.getBoundingClientRect());
      }
      return;
    }

    const img = findImageAt(x, y, overlay.host);
    if (!img) {
      hideNow();
      return;
    }
    if (current?.img === img) {
      overlay.positionButton(img.getBoundingClientRect());
      return;
    }
    showFor(img);
  }

  function onPointerMove(event) {
    lastPointer = { x: event.clientX, y: event.clientY };
    if (overlay.settingsOpen || overlay.menuOpen || busy) return;
    scheduleHoverSync();
  }

  function showFor(img) {
    cancelFlash();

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
    const dest = getDestination(plugin.id);
    current = { img, key };
    if (isSavedForMode(key, dest.mode)) {
      overlay.showButton(rect, "saved", "Already saved");
    } else if (dest.mode === "local") {
      const target = dest.folder ? `Downloads/${dest.folder}` : "Downloads";
      overlay.showButton(
        rect,
        "idle",
        `Save image to ${target} (right-click for options)`,
      );
    } else {
      overlay.showButton(rect, "idle");
    }
  }

  function pointerStillOn(img) {
    if (buttonHovered) return true;
    if (!lastPointer) return false;
    return findImageAt(lastPointer.x, lastPointer.y, overlay.host) === img;
  }

  function reconcilePointerAfterBusy(previousImg, showDelayMs) {
    if (overlay.settingsOpen || overlay.menuOpen) return;

    if (lastPointer && !buttonHovered) {
      const hovered = findImageAt(lastPointer.x, lastPointer.y, overlay.host);
      if (hovered && hovered !== previousImg) {
        showFor(hovered);
        return;
      }
      if (!hovered) {
        scheduleFlashHide(current?.key, showDelayMs);
        return;
      }
    }

    if (showDelayMs > 0) {
      scheduleFlashHide(current?.key, showDelayMs);
    }
  }

  async function activate() {
    if (!current) return;
    if (!ensureReadyToSave()) return;
    const dest = getDestination(plugin.id);
    if (busy || isSavedForMode(current.key, dest.mode)) return;

    const { img, key } = current;
    const candidates = buildImageCandidates(img, plugin);
    if (candidates.length === 0) return;

    const title = pickTitle(
      plugin.getTitleCandidates(img),
      plugin.label,
      plugin,
    );
    const sourceUrl = plugin.getSourcePageUrl(img);

    busy = true;
    pendingList = undefined;
    cancelFlash();
    overlay.setState("saving");
    const defaultList =
      dest.mode === "karakeep"
        ? await resolveEffectiveDefaultList()
        : undefined;

    const result = await enqueue(() =>
      dest.mode === "local"
        ? performLocalSave({
            candidates,
            imageKey: key,
            title,
            folder: dest.folder,
            mediaType: "image",
          })
        : performSave({
            candidates,
            imageKey: key,
            title,
            sourceUrl,
            listId: defaultList?.id,
          }),
    );

    // Apply a list chosen mid-save to the newly created bookmark (Karakeep mode).
    let statusMessage;
    if (result.ok && dest.mode === "karakeep") {
      if (result.listNotFound) {
        setDefaultList(plugin.id, null, { clear: true });
      }

      if (pendingList !== undefined) {
        const chosen = pendingList;
        pendingList = undefined;
        if (chosen?.id && chosen.id !== defaultList?.id) {
          try {
            await enqueue(() =>
              addBookmarkToList(chosen.id, result.bookmarkId),
            );
            statusMessage = `Saved to ${chosen.name}`;
          } catch (error) {
            if (error instanceof SaveError && error.status === 404) {
              setDefaultList(plugin.id, null, { clear: true });
            }
            console.warn(
              "[karakeep] saved, but couldn't add to the chosen list",
              error,
            );
            statusMessage = describeListError(error);
          }
        }
      }
    } else {
      pendingList = undefined;
    }

    busy = false;

    if (result.ok) {
      needsAuth = false;
      const label =
        dest.mode === "local"
          ? `Saved to ${dest.folder ? `Downloads/${dest.folder}` : "Downloads"}`
          : (statusMessage ??
            result.warning ??
            (defaultList?.name ? `Saved to ${defaultList.name}` : undefined));
      if (current?.key === key) {
        overlay.setState("saved", label);
      }
      reconcilePointerAfterBusy(img, SAVED_FLASH_MS);
      return;
    }

    needsAuth = result.code === "auth";
    if (current?.key === key) {
      overlay.setState(
        "error",
        result.message || ERROR_MESSAGES[result.code] || ERROR_MESSAGES.other,
      );
    }
    if (needsAuth) {
      overlay.openSettings("Karakeep rejected the API key. Check it below.");
      return;
    }
    if (!pointerStillOn(img)) {
      reconcilePointerAfterBusy(img, SAVED_FLASH_MS);
    }
  }

  function scheduleFlashHide(expectedKey, delayMs) {
    cancelFlash();
    flashTimer = window.setTimeout(() => {
      flashTimer = undefined;
      if (current?.key === expectedKey && !overlay.menuOpen && !busy) {
        hideNow();
      }
    }, delayMs);
  }

  function cancelFlash() {
    if (flashTimer !== undefined) {
      window.clearTimeout(flashTimer);
      flashTimer = undefined;
    }
  }

  function onScrollOrResize() {
    overlay.closeMenu();
    if (busy && current?.img?.isConnected) {
      const rect = current.img.getBoundingClientRect();
      const inView = rect.bottom > 0 && rect.top < window.innerHeight;
      if (inView) {
        overlay.positionButton(rect);
      }
      overlay.setButtonVisible(inView);
      return;
    }
    if (!lastPointer) {
      hideNow();
      return;
    }
    // Keep the button locked to whichever image is currently under the cursor
    // as the page scrolls, or hide immediately when scrolling onto blank space.
    scheduleHoverSync();
  }

  function hideNow() {
    if (busy) return;
    cancelFlash();
    overlay.closeMenu();
    current = null;
    overlay.hideButton();
  }

  async function selectList(list) {
    if (!list) {
      setDefaultList(plugin.id, null);
      if (busy) {
        pendingList = null;
        return;
      }
      if (current) {
        const dest = getDestination(plugin.id);
        overlay.setState(
          isSavedForMode(current.key, dest.mode) ? "saved" : "idle",
          "New saves from this site go to your inbox",
        );
      }
      return;
    }

    if (list.autoDefault) {
      setDefaultList(plugin.id, null, { clear: true });
      overlay.showNotice(
        `New saves from ${plugin.label} will auto-save to "${list.name}".`,
      );
      if (current && !busy) {
        await activate();
      }
      return;
    }

    setDefaultList(plugin.id, list);
    if (!getConfig() || !current) return;

    if (busy) {
      pendingList = list;
      return;
    }

    const targetKey = current.key;
    const bookmarkId = getKarakeepBookmarkId(targetKey);
    if (bookmarkId) {
      // Already saved to Karakeep: attach the existing bookmark to the list.
      try {
        await enqueue(() => addBookmarkToList(list.id, bookmarkId));
        if (current?.key === targetKey) {
          overlay.setState("saved", `Added to ${list.name}`);
        }
      } catch (error) {
        if (error instanceof SaveError && error.status === 404) {
          setDefaultList(plugin.id, null, { clear: true });
        }
        console.warn("[karakeep] couldn't add to the list", error);
        if (current?.key === targetKey) {
          overlay.setState("error", describeListError(error));
        }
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
