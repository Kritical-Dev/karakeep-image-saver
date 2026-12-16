/**
 * The contract a site plugin implements.
 *
 * A plugin is inert data plus small DOM/URL functions. Nothing in it runs until
 * the core decides this host matches, so plugins can be bundled together
 * without cross-site side effects.
 *
 * @typedef {Object} SitePlugin
 * @property {string} id                     Stable id, also used in docs/tests.
 * @property {string} label                  Human name, used in tooltips/fallbacks.
 * @property {string} description            One line for docs.
 * @property {string[]} pageMatches          Match patterns for `@match`.
 * @property {RegExp[]} [pageIncludePatterns] Extra `@include` regexes (country domains).
 * @property {string[]} imageHosts           Where image bytes come from (docs).
 * @property {(hostname: string) => boolean} matchesHost  Runtime page check.
 * @property {(imageUrl: string) => boolean} isAllowedImageUrl  Runtime media URL allowlist.
 * @property {(url: string) => boolean} [isAllowedMetadataUrl]  Optional metadata lookup allowlist.
 * @property {(img: HTMLImageElement) => boolean} isEligibleImage
 * @property {(img: HTMLImageElement) => (string | null | undefined)[]} getTitleCandidates
 * @property {(img: HTMLImageElement) => string} getSourcePageUrl
 * @property {(imageUrl: string) => string} getImageKey
 * @property {(img: HTMLImageElement) => MediaItemMeta} [getItemMeta]
 * @property {string[]} [inlineAttributes]     Additional media attributes that trigger a rescan.
 * @property {(img: HTMLImageElement) => string[]} [getImageCandidates]
 * @property {(title: string) => string} [cleanTitle]       Strip site-specific title noise.
 * @property {string[]} [noiseTitles]                       Extra low-value titles to ignore.
 * @property {string} [defaultListName]                     Optional Karakeep list name auto-matched/created when no custom list is selected.
 * @property {string} [defaultListIcon]                     Optional emoji icon used when auto-creating `defaultListName`.
 * @property {string} [nativeSaveSyncLabel]                 Optional Settings toggle label when `observeNativeSave` is implemented.
 * @property {(onNativeSave: (payload: { img?: HTMLImageElement, images?: HTMLImageElement[], listName: string, icon?: string }) => void) => () => void} [observeNativeSave]
 *   Optional listener that reports when the user clicks the site's native Save
 *   or Bookmark button so the core can mirror it into a matching Karakeep list.
 * @property {(root: Document | Element, options?: { allowVideos?: boolean }) => InlineTarget[]} findInlineTargets
 *   Locate action bars / host containers where the core mounts an inline Save button.
 *
 * @typedef {Object} MediaItemMeta
 * @property {string} [site]                   Plugin id (`pinterest`, `x`, `instagram`, `reddit`).
 * @property {string} [collection]             Site grouping (board, subreddit, handle).
 * @property {string} [author]                 Creator username/handle.
 * @property {string} [id]                     Post/pin/tweet/media ID.
 * @property {string} [date]                   ISO date (`YYYY-MM-DD`).
 *
 * @typedef {Object} InlineMediaItem
 * @property {"image" | "video"} type
 * @property {string} key
 * @property {string[]} candidates
 * @property {(fetchJson: (url: string) => Promise<unknown>) => Promise<string[]>} [resolveCandidates]
 * @property {string} title
 * @property {string} sourceUrl
 * @property {MediaItemMeta} [meta]
 *
 * @typedef {Object} InlineTarget
 * @property {Element} container               Action bar / host element to append the button into.
 * @property {Element} [before]               Direct child to insert before.
 * @property {(host: Element, rescan: () => void) => () => void} [observeMount] Watch changes outside the document observer until unmount.
 * @property {() => HTMLImageElement[]} [getImages]
 * @property {(options?: { allowVideos?: boolean, allSlides?: boolean }) => InlineMediaItem[]} [getMediaItems]
 * @property {string} [color]                  Optional CSS color for the idle icon (matched to native icons).
 * @property {"ghost" | "pill"} [variant]      Visual style: `"ghost"` (X action bar) or `"pill"` (Pinterest overlay).
 */

/** Fields the build and the runtime require on every plugin. */
export const REQUIRED_PLUGIN_FIELDS = [
  "id",
  "label",
  "matchesHost",
  "isAllowedImageUrl",
  "isEligibleImage",
  "getTitleCandidates",
  "getSourcePageUrl",
  "getImageKey",
  "findInlineTargets",
  "pageMatches",
];
