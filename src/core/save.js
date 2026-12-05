/**
 * The save pipeline: try each image copy in order, upload, create the
 * bookmark, and attach it to the default list.
 */

import { SaveError } from "./http.js";
import {
  addBookmarkToList,
  createBookmark,
  downloadImage,
  uploadAsset,
} from "./karakeep.js";
import { buildFileName } from "./naming.js";
import { markSaved } from "./saved.js";

export const ERROR_MESSAGES = {
  auth: "Sign in to Karakeep — click to open settings",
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
    if (error.detail) {
      return `Saved, but not added to the list: ${error.detail}`;
    }
  }
  return "Saved, but not added to the list";
}

export async function performSave({
  candidates,
  imageKey,
  title,
  sourceUrl,
  listId,
}) {
  let lastError = null;

  for (const imageUrl of candidates) {
    try {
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

      // The bookmark exists now, so never retry with another copy: that would
      // create a duplicate.
      if (listId) {
        try {
          await addBookmarkToList(listId, bookmark.id);
        } catch (error) {
          console.warn("[karakeep] saved, but couldn't add to the list", error);
          return {
            ok: true,
            bookmarkId: bookmark.id,
            warning: describeListError(error),
          };
        }
      }
      return { ok: true, bookmarkId: bookmark.id };
    } catch (error) {
      lastError = error;
      // Auth and rate-limit problems won't be fixed by a smaller copy.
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
