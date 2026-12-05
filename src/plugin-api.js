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
 * @property {(img: HTMLImageElement) => boolean} isEligibleImage
 * @property {(img: HTMLImageElement) => (string | null | undefined)[]} getTitleCandidates
 * @property {(img: HTMLImageElement) => string} getSourcePageUrl
 * @property {(imageUrl: string) => string} getImageKey
 * @property {(img: HTMLImageElement) => string[]} [getImageCandidates]
 */

/** Fields the build and the runtime require on every plugin. */
export const REQUIRED_PLUGIN_FIELDS = [
  "id",
  "label",
  "matchesHost",
  "isEligibleImage",
  "getTitleCandidates",
  "getSourcePageUrl",
  "getImageKey",
  "pageMatches",
];
