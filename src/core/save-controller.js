/**
 * Injectable core save orchestration: media URL validation, metadata proxy,
 * serialized Karakeep/local saving, collection list routing, batch saving,
 * right-click actions, and native-save mirroring.
 */

import {
  getConfig,
  getDefaultList,
  isExplicitInbox,
  setDefaultList,
} from "./config.js";
import { getDestination } from "./destination.js";
import { hasGmDownload, performLocalSave } from "./download.js";
import { SaveError, apiRequest, hasGmRequest } from "./http.js";
import {
  addBookmarkToList,
  clearListsCache,
  findOrCreateListByName,
} from "./karakeep.js";
import { buildAutoTags, disambiguateTitles, pickTitle } from "./naming.js";
import { ERROR_MESSAGES, describeListError, performSave } from "./save.js";
import { getKarakeepBookmarkId, isSavedForMode } from "./saved.js";
import { hasGmStorage } from "./storage.js";
import { buildImageCandidates, isHttpsUrl } from "./targeting.js";

function folderOfPath(path) {
  if (typeof path !== "string" || !path) return "";
  const slash = path.lastIndexOf("/");
  return slash > 0 ? path.slice(0, slash) : "";
}

function formatDownloadsDest(folder) {
  return folder ? `Downloads/${folder}` : "Downloads";
}

export function createSaveController({
  plugin,
  overlay,
  getInlineManager = () => null,
  openWindow = (...args) =>
    typeof window !== "undefined" ? window.open(...args) : null,
  deps = {},
}) {
  const d = {
    getConfig,
    getDefaultList,
    isExplicitInbox,
    setDefaultList,
    getDestination,
    hasGmDownload,
    performLocalSave,
    apiRequest,
    hasGmRequest,
    addBookmarkToList,
    clearListsCache,
    findOrCreateListByName,
    performSave,
    getKarakeepBookmarkId,
    isSavedForMode,
    hasGmStorage,
    ...deps,
  };

  let activeInlineEntry = null;
  let needsAuth = false;
  let batchCancel = null;

  // Saves are serialized: one image costs two API calls and Karakeep allows
  // ~30 of each per minute.
  let queue = Promise.resolve();
  function enqueue(task) {
    const run = queue.then(task, task);
    queue = run.catch(() => {});
    return run;
  }

  function setNeedsAuth(value) {
    needsAuth = Boolean(value);
  }

  function setActiveInlineEntry(entry) {
    activeInlineEntry = entry;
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
      response = await d.apiRequest({ method: "GET", url, headers });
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

  function ensureReadyForItems(items) {
    const dest = d.getDestination(plugin.id);
    const needsLocal = items.some(
      (item) => dest.mode === "local" || item.type === "video",
    );
    const needsKarakeep = items.some(
      (item) => dest.mode === "karakeep" && item.type !== "video",
    );

    if (needsLocal && !d.hasGmDownload()) {
      overlay.openSettings(
        "Enable GM_download in your userscript manager to save locally.",
        "local",
      );
      return false;
    }

    if (needsKarakeep) {
      if (!d.hasGmStorage() || !d.hasGmRequest()) {
        overlay.openSettings();
        return false;
      }
      if (!d.getConfig()) {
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

  async function resolveCollectionList(
    collectionName,
    { forceRefresh = false } = {},
  ) {
    if (!collectionName) return undefined;
    try {
      const resolved = await enqueue(() =>
        d.findOrCreateListByName(collectionName, {
          icon: plugin.defaultListIcon || "📌",
          forceRefresh,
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

  async function resolveEffectiveDefaultList() {
    const configured = d.getDefaultList(plugin.id);
    if (configured) return configured;
    if (d.isExplicitInbox(plugin.id) || !plugin.defaultListName) {
      return undefined;
    }

    try {
      const resolved = await enqueue(() =>
        d.findOrCreateListByName(plugin.defaultListName, {
          icon: plugin.defaultListIcon,
        }),
      );
      d.setDefaultList(plugin.id, resolved.list);
      return resolved.list;
    } catch (error) {
      console.warn(
        `[karakeep] couldn't auto-resolve default list "${plugin.defaultListName}"`,
        error,
      );
      return undefined;
    }
  }

  async function saveMediaItems(
    rawItems,
    { list, resolveDefaultList, force = false, onProgress } = {},
  ) {
    const dest = d.getDestination(plugin.id);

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
        return !d.isSavedForMode(item.key, itemMode);
      });

    const gallerySubfolder =
      dest.gallerySubfolders && prepared.length > 1 ? rawTitles[0] : undefined;

    let cachedDefaultList = list;
    let defaultListResolved = list !== undefined;
    const getFallbackList = async () => {
      if (!defaultListResolved) {
        defaultListResolved = true;
        cachedDefaultList =
          typeof resolveDefaultList === "function"
            ? await resolveDefaultList()
            : undefined;
      }
      return cachedDefaultList;
    };

    let savedCount = 0;
    let localCount = 0;
    let karakeepCount = 0;
    let warning;
    let lastFailure = null;
    let lastListName = list?.name;
    let lastRenderedFolder;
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
      let targetList;
      let usedCollection = false;
      if (!saveLocally) {
        if (dest.karakeepListMode === "collection" && item.meta?.collection) {
          targetList = await resolveCollectionList(item.meta.collection);
          usedCollection = Boolean(targetList);
        }
        if (!targetList) {
          targetList = await getFallbackList();
        }
      }
      if (targetList?.name) lastListName = targetList.name;

      const tags =
        !saveLocally && dest.autoTag
          ? buildAutoTags({ site: plugin.id, ...item.meta })
          : undefined;

      const result = await enqueue(() =>
        saveLocally
          ? d.performLocalSave({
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
          : d.performSave({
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
        if (saveLocally) {
          localCount += 1;
          if (typeof result.path === "string") {
            lastRenderedFolder = folderOfPath(result.path);
          }
        } else {
          karakeepCount += 1;
        }
        if (result.bookmarkId) bookmarkIds.push(result.bookmarkId);

        let itemWarning = result.warning;
        if (result.listNotFound) {
          if (usedCollection && result.bookmarkId && item.meta?.collection) {
            d.clearListsCache();
            const refreshed = await resolveCollectionList(
              item.meta.collection,
              { forceRefresh: true },
            );
            if (refreshed?.id) {
              try {
                await enqueue(() =>
                  d.addBookmarkToList(refreshed.id, result.bookmarkId),
                );
                lastListName = refreshed.name || lastListName;
                itemWarning = undefined;
              } catch (retryError) {
                itemWarning = describeListError(retryError);
              }
            }
          } else if (targetList?.id === cachedDefaultList?.id) {
            d.setDefaultList(plugin.id, null, { clear: true });
          }
        }
        if (itemWarning && !warning) {
          warning = itemWarning;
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
      renderedFolder:
        lastRenderedFolder !== undefined ? lastRenderedFolder : dest.folder,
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

  async function openEntryOriginal(entry) {
    const items = getEntryMediaItems(entry);
    const first = items[0];
    if (!first) return;
    let candidates = filterAllowedMediaUrls(first.candidates);
    if (candidates[0]) {
      openWindow(candidates[0], "_blank", "noopener,noreferrer");
      return;
    }

    if (typeof first.resolveCandidates !== "function") {
      overlay.showNotice("Couldn't find a full-resolution media URL.");
      return;
    }

    // Open a blank tab synchronously during the user gesture so browsers'
    // popup blockers do not suppress navigation after the async metadata fetch.
    const popup = openWindow("", "_blank");
    if (popup) {
      try {
        popup.opener = null;
      } catch {
        // Ignore cross-compartment setter issues.
      }
    }

    try {
      candidates = filterAllowedMediaUrls(
        await first.resolveCandidates(fetchPluginMetadataJson),
      );
    } catch (error) {
      console.warn("[karakeep] couldn't resolve media URL", error);
    }

    if (candidates[0]) {
      if (popup && !popup.closed) {
        popup.location.replace(candidates[0]);
      } else {
        openWindow(candidates[0], "_blank", "noopener,noreferrer");
      }
    } else {
      if (popup && !popup.closed) {
        popup.close();
      }
      overlay.showNotice("Couldn't find a full-resolution media URL.");
    }
  }

  async function activateInline(
    entry,
    { force = false, allSlides = false } = {},
  ) {
    if (entry.busy) return { ok: false, code: "busy", savedCount: 0 };

    const items = getEntryMediaItems(entry, { allSlides });
    if (items.length === 0) {
      return { ok: true, skipped: true, savedCount: 0 };
    }

    const dest = d.getDestination(plugin.id);
    const unsavedItems = force
      ? items
      : items.filter((item) => {
          const itemMode =
            dest.mode === "local" || item.type === "video"
              ? "local"
              : "karakeep";
          return !d.isSavedForMode(item.key, itemMode);
        });
    if (unsavedItems.length === 0) {
      getInlineManager()?.syncAll();
      return { ok: true, skipped: true, savedCount: 0 };
    }

    if (!ensureReadyForItems(unsavedItems)) {
      return { ok: false, code: "not_ready", savedCount: 0 };
    }

    entry.busy = true;
    entry.control.setState("saving");

    const summary = await saveMediaItems(items, {
      resolveDefaultList: resolveEffectiveDefaultList,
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
      const destText = formatDownloadsDest(summary.renderedFolder);
      const listDisplay = summary.listName;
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
      getInlineManager()?.syncAll();
      return { ok: true, savedCount: summary.savedCount };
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
    getInlineManager()?.syncAll();
    return {
      ok: false,
      code: failure?.code || "other",
      savedCount: summary.savedCount,
    };
  }

  async function saveAllVisiblePosts() {
    const inlineManager = getInlineManager();
    if (!inlineManager) return;
    if (batchCancel) {
      batchCancel();
      overlay.showNotice("Stopped batch save.");
      return;
    }

    inlineManager.scan();
    const dest = d.getDestination(plugin.id);
    const pendingEntries = [];
    const pendingItems = [];

    for (const entry of inlineManager.entries) {
      if (entry.busy || !entry.control.host.isConnected) continue;
      const items = getEntryMediaItems(entry);
      const unsaved = items.filter((item) => {
        const mode =
          dest.mode === "local" || item.type === "video" ? "local" : "karakeep";
        return !d.isSavedForMode(item.key, mode);
      });
      if (unsaved.length > 0) {
        pendingEntries.push(entry);
        pendingItems.push(...unsaved);
      }
    }

    if (pendingEntries.length === 0) {
      overlay.showNotice("All visible posts are already saved.");
      return;
    }

    // Preflight grants/auth once before looping so an unconfigured user never
    // gets the settings dialog reopened for every visible post.
    if (!ensureReadyForItems(pendingItems)) return;

    let cancelled = false;
    batchCancel = () => {
      cancelled = true;
    };

    let succeeded = 0;
    let failed = 0;
    let stoppedReason = "";
    try {
      for (let i = 0; i < pendingEntries.length; i += 1) {
        if (cancelled || needsAuth) break;
        overlay.showNotice(
          `Batch saving ${i + 1}/${pendingEntries.length} (run menu command again to stop)…`,
        );
        const outcome = await activateInline(pendingEntries[i]);
        if (outcome?.ok) {
          if (!outcome.skipped) succeeded += 1;
        } else if (outcome) {
          if (outcome.code !== "busy") failed += 1;
          if (outcome.code === "rate_limited") {
            stoppedReason = `Batch save paused: Karakeep rate limit reached (${succeeded} saved).`;
            break;
          }
          if (
            outcome.code === "auth" ||
            outcome.code === "grant_missing" ||
            outcome.code === "not_ready"
          ) {
            stoppedReason = `Batch save stopped (${succeeded} saved).`;
            break;
          }
        }
      }
    } finally {
      batchCancel = null;
    }

    if (!cancelled) {
      overlay.showNotice(
        stoppedReason ||
          `Batch save finished (${succeeded} saved${failed ? `, ${failed} failed` : ""}).`,
      );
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
      d.setDefaultList(plugin.id, null);
      overlay.showNotice(`New saves from ${plugin.label} go to your inbox.`);
      return;
    }

    if (list.autoDefault) {
      d.setDefaultList(plugin.id, null, { clear: true });
      overlay.showNotice(
        `New saves from ${plugin.label} will auto-save to "${list.name}".`,
      );
      if (entry) {
        await activateInline(entry);
      }
      return;
    }

    d.setDefaultList(plugin.id, list);
    if (!entry || !d.getConfig()) return;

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
      const bookmarkId = d.getKarakeepBookmarkId(item.key);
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
          await enqueue(() => d.addBookmarkToList(list.id, bookmarkId));
        } catch (error) {
          if (error instanceof SaveError && error.status === 404) {
            d.setDefaultList(plugin.id, null, { clear: true });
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
        getInlineManager()?.syncAll();
        return;
      }
    }

    if (hasUnsaved) {
      await activateInline(entry);
    }
  }

  async function handleNativeSave(payload) {
    const dest = d.getDestination(plugin.id);
    if (dest.mode !== "karakeep" || !dest.syncNativeSave) return;
    if (!d.getConfig() || !d.hasGmStorage() || !d.hasGmRequest() || needsAuth) {
      return;
    }

    const rawListName = payload?.listName;
    const listIcon = payload?.icon || plugin.defaultListIcon;
    const rawImages = Array.isArray(payload?.images)
      ? payload.images
      : payload?.img
        ? [payload.img]
        : [];
    if (!rawListName || rawImages.length === 0) return;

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
        meta: plugin.getItemMeta?.(img) || { site: plugin.id },
      });
    }
    if (prepared.length === 0) return;

    // Respect `karakeepListMode === "collection"` for native saves when the
    // plugin passed its generic site default list name (e.g. Reddit/X/IG) and
    // the item carries a concrete collection (subreddit/@handle).
    const firstCollection = prepared.find((item) => item.meta?.collection)?.meta
      ?.collection;
    const listName =
      dest.karakeepListMode === "collection" &&
      firstCollection &&
      rawListName === plugin.defaultListName
        ? firstCollection
        : rawListName;

    const uniqueTitles = disambiguateTitles(prepared.map((item) => item.title));
    const items = prepared.map((item, idx) => ({
      ...item,
      title: uniqueTitles[idx],
    }));

    await enqueue(async () => {
      let resolved;
      try {
        resolved = await d.findOrCreateListByName(listName, { icon: listIcon });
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
        const existingBookmarkId = d.getKarakeepBookmarkId(item.imageKey);
        if (existingBookmarkId) {
          try {
            await d.addBookmarkToList(resolved.list.id, existingBookmarkId);
            attachedCount += 1;
          } catch (error) {
            if (error instanceof SaveError && error.status === 404) {
              d.clearListsCache();
              try {
                resolved = await d.findOrCreateListByName(listName, {
                  icon: listIcon,
                  forceRefresh: true,
                });
                await d.addBookmarkToList(resolved.list.id, existingBookmarkId);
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
              ...item.meta,
              collection:
                item.meta?.collection ||
                (listName !== plugin.defaultListName ? listName : undefined),
            })
          : undefined;

        const result = await d.performSave({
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
            d.clearListsCache();
            try {
              resolved = await d.findOrCreateListByName(listName, {
                icon: listIcon,
                forceRefresh: true,
              });
              await d.addBookmarkToList(resolved.list.id, result.bookmarkId);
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
        getInlineManager()?.syncAll();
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

  return {
    filterAllowedMediaUrls,
    fetchPluginMetadataJson,
    ensureReadyForItems,
    saveMediaItems,
    getEntryMediaItems,
    openEntryOriginal,
    activateInline,
    saveAllVisiblePosts,
    buildInlineMenuActions,
    selectInlineList,
    handleNativeSave,
    setNeedsAuth,
    setActiveInlineEntry,
  };
}
