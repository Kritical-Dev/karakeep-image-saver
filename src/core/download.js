/**
 * Local file downloads via `GM_download`.
 *
 * On Firefox + Tampermonkey (Download Mode: Browser API), relative paths like
 * `x/caption.mp4` save directly into `Downloads/x/caption.mp4`.
 */

import { sanitizeFolderPath } from "./destination.js";
import { FETCH_TIMEOUT_MS, SaveError } from "./http.js";
import { buildFileName, renderPathTemplate, slugify } from "./naming.js";
import { markSaved } from "./saved.js";

const FORMAT_TO_EXT = {
  jpg: ".jpg",
  jpeg: ".jpg",
  png: ".png",
  webp: ".webp",
  gif: ".gif",
  mp4: ".mp4",
};

const EXT_TO_CONTENT_TYPE = {
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".mp4": "video/mp4",
};

export function hasGmDownload() {
  return typeof GM_download === "function";
}

export function inferExtensionFromUrl(rawUrl, mediaType) {
  if (mediaType === "video") return ".mp4";
  try {
    const url = new URL(rawUrl);
    const queryFormat = (url.searchParams.get("format") || "").toLowerCase();
    if (FORMAT_TO_EXT[queryFormat]) return FORMAT_TO_EXT[queryFormat];

    const lastSegment = (url.pathname.split("/").pop() || "").split(":")[0];
    const dot = lastSegment.lastIndexOf(".");
    if (dot > 0) {
      const ext = lastSegment.slice(dot + 1).toLowerCase();
      if (FORMAT_TO_EXT[ext]) return FORMAT_TO_EXT[ext];
    }
  } catch {
    // Fall back to default extension.
  }
  return ".jpg";
}

/**
 * Resolve the relative download path (`<folder>/<fileName>`), supporting
 * normalized `{site}`, `{collection}`, `{author}`, `{date}`, `{id}`, `{title}`,
 * and `{index}` templates plus optional multi-item gallery subfolders.
 */
export function buildDownloadPath({
  folder,
  filenameTemplate,
  gallerySubfolder,
  title,
  url,
  mediaType,
  meta,
  index,
}) {
  const ext = inferExtensionFromUrl(url, mediaType);
  const contentType = EXT_TO_CONTENT_TYPE[ext];
  const templateContext = {
    ...meta,
    title,
    index,
  };

  let fileName;
  if (typeof filenameTemplate === "string" && filenameTemplate.trim()) {
    const renderedStem = renderPathTemplate(filenameTemplate, templateContext, {
      allowSlashes: false,
      maxLength: 80,
    });
    if (renderedStem) {
      fileName = `${renderedStem}${ext}`;
    }
  }
  if (!fileName) {
    fileName = buildFileName(
      title,
      contentType,
      mediaType === "video" ? "video" : "image",
    );
  }
  const safeFile = fileName.replace(/[\\/]/g, "_");

  const renderedFolder =
    typeof folder === "string" && folder.includes("{")
      ? renderPathTemplate(folder, templateContext, { allowSlashes: true })
      : folder;
  const parts = [];
  const safeFolder = sanitizeFolderPath(renderedFolder);
  if (safeFolder) parts.push(safeFolder);
  if (gallerySubfolder) {
    const safeGallery = sanitizeFolderPath(slugify(gallerySubfolder, 60));
    if (safeGallery) parts.push(safeGallery);
  }
  parts.push(safeFile);
  return parts.join("/");
}

export function gmDownloadOnce({ url, name, mediaType }) {
  if (!hasGmDownload()) {
    return Promise.reject(
      new SaveError(
        "grant_missing",
        "This userscript manager isn't providing GM_download. Enable the grant and reload.",
      ),
    );
  }

  return new Promise((resolve, reject) => {
    try {
      const options = {
        url,
        name,
        saveAs: false,
        timeout: FETCH_TIMEOUT_MS,
        onload: () => resolve(),
        onerror: (detail) => {
          const reason =
            typeof detail?.error === "string"
              ? detail.error
              : typeof detail?.details === "string"
                ? detail.details
                : "";
          reject(
            new SaveError(
              "network",
              reason ? `Download failed (${reason})` : "Couldn't download file",
              reason,
              true,
            ),
          );
        },
        ontimeout: () =>
          reject(new SaveError("network", "The download timed out", "", true)),
      };
      if (mediaType !== "video") {
        options.headers = {
          Accept: "image/jpeg,image/png,image/webp,image/gif",
        };
      }
      GM_download(options);
    } catch (error) {
      reject(
        new SaveError(
          "network",
          error?.message || "Couldn't start download",
          "",
          false,
        ),
      );
    }
  });
}

/**
 * Download the first working candidate URL to the user's configured subfolder.
 * `downloadFile` is injectable so the fallback ladder can be unit tested.
 */
export async function performLocalSave({
  candidates,
  imageKey,
  title,
  folder,
  filenameTemplate,
  gallerySubfolder,
  meta,
  index,
  mediaType = "image",
  downloadFile = gmDownloadOnce,
}) {
  if (!candidates || candidates.length === 0) {
    return {
      ok: false,
      code: "unsupported",
      message: "No downloadable media URL found",
    };
  }

  let lastError = null;
  for (const url of candidates) {
    const path = buildDownloadPath({
      folder,
      filenameTemplate,
      gallerySubfolder,
      title,
      url,
      mediaType,
      meta,
      index,
    });
    try {
      await downloadFile({ url, name: path, mediaType });
      markSaved(imageKey, path, { mode: "local" });
      return { ok: true, path };
    } catch (error) {
      lastError = error;
      if (!(error instanceof SaveError) || !error.retryable) {
        break;
      }
      console.warn(
        `[karakeep] trying a smaller local download copy after ${error.code}: ${url}`,
      );
    }
  }

  if (lastError instanceof SaveError) {
    return {
      ok: false,
      code: lastError.code,
      message: lastError.message,
    };
  }
  console.error("[karakeep] local download failed", lastError);
  return { ok: false, code: "other", message: "Couldn't download file" };
}
