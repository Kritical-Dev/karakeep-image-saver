/**
 * Site plugin registry.
 *
 * Adding a site: create `plugins/<site>.js` exporting a plugin object (see
 * `../plugin-api.js`), then add it here. The build derives `@match`/`@include`
 * from the registry, so the header can't drift.
 */

import { pinterest } from "./pinterest.js";
import { x } from "./x.js";

export const SITE_PLUGINS = [pinterest, x];

export function getPluginForHost(hostname) {
  return SITE_PLUGINS.find((plugin) => plugin.matchesHost(hostname));
}
