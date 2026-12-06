/**
 * The save pipeline: try each image copy in order, upload, create the
 * bookmark, and attach it to the default list.
 */

import { SaveError } from "./http.js";
import {
  addBookmarkToList,
  attachTagsToBookmark,
  createBookmark,
  downloadImage,
  uploadAsset,
} from "./karakeep.js";
import { buildFileName } from "./naming.js";
import { markSaved } from "./saved.js";

export const ERROR_MESSAGES = {
  auth: "Sign in to Karakeep — click to open settings",
  grant_missing: "Enable GM_xmlhttpRequest in your userscript manager",
  unsupported: "Couldn't save this image — click to retry",
  too_large: "Image is too large for Karakeep",
  rate_limited: "Too many saves — try again in a minute",
  network: "Couldn't save — click to retry",
  other: "Couldn't save — click to retry",
};

export function describeListError(error) {
  if (error instanceof SaveError) {
    if (error.code === "auth") {
      return "Saved, but the key can't edit lists";
    }
    if (error.status === 404) {
      return "Saved, but that list no longer exists";
    }
    if (error.detail) {
      return `Saved, but not added to the list: ${error.detail}`;
    }
  }
  return "Saved, but not added to the list";
}

/**
 * Save one specific copy of the image.
 *
 * Once the bookmark exists this must not throw for a list problem: the caller
 * would otherwise retry with a different copy and create a duplicate.
 */
async function saveOne(imageUrl, { imageKey, title, sourceUrl, listId, tags }) {
  const image = await downloadImage(imageUrl);
  const fileName = buildFileName(title, image.contentType);
  const { assetId } = await uploadAsset(
    image.blob,
    fileName,
    image.contentType,
  );
  const bookmark = await createBookmark({
    assetId,
    fileName,
    title,
    sourceUrl,
  });
  markSaved(imageKey, bookmark.id);

  let listNotFound = false;
  let warning;

  if (listId) {
    try {
      await addBookmarkToList(listId, bookmark.id);
    } catch (error) {
      console.warn("[karakeep] saved, but couldn't add to the list", error);
      listNotFound = error instanceof SaveError && error.status === 404;
      warning = describeListError(error);
    }
  }

  if (Array.isArray(tags) && tags.length > 0) {
    try {
      await attachTagsToBookmark(bookmark.id, tags);
    } catch (error) {
      console.warn("[karakeep] saved, but couldn't attach tags", error);
    }
  }

  return {
    bookmarkId: bookmark.id,
    ...(listNotFound ? { listNotFound } : {}),
    ...(warning ? { warning } : {}),
  };
}

/**
 * Try each candidate copy, biggest first, until one saves. Only failures where
 * a smaller copy could help (`retryable`) move on; auth and rate-limit problems
 * stop immediately.
 *
 * `saveImage` is injectable so the ladder can be tested without the network.
 */
export async function performSave({
  candidates,
  imageKey,
  title,
  sourceUrl,
  listId,
  tags,
  saveImage = saveOne,
}) {
  let lastError = null;

  for (const imageUrl of candidates) {
    try {
      const result = await saveImage(imageUrl, {
        imageKey,
        title,
        sourceUrl,
        listId,
        tags,
      });
      return { ok: true, ...result };
    } catch (error) {
      lastError = error;
      if (!(error instanceof SaveError) || !error.retryable) {
        break;
      }
      console.warn(
        `[karakeep] trying a smaller copy after ${error.code}: ${imageUrl}`,
      );
    }
  }

  if (lastError instanceof SaveError) {
    if (lastError.detail) {
      console.warn(
        `[karakeep] save failed (${lastError.code}): ${lastError.detail}`,
      );
    }
    return {
      ok: false,
      code: lastError.code,
      message: lastError.message,
    };
  }

  console.error("[karakeep] save failed", lastError);
  return { ok: false, code: "other" };
}
