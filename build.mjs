/**
 * Bundles `src/` into the single installable userscript.
 *
 *   node build.mjs           write karakeep-image-saver.user.js
 *   node build.mjs --check   fail if the committed bundle is stale
 *
 * The metadata block is generated from the plugin registry, so `@match` and
 * `@include` can't drift from the plugins.
 */

import { readFile, writeFile } from "node:fs/promises";

import { build } from "esbuild";

import { REQUIRED_PLUGIN_FIELDS } from "./src/plugin-api.js";
import { SITE_PLUGINS } from "./src/plugins/index.js";

const OUT_FILE = "karakeep-image-saver.user.js";
const pkg = JSON.parse(await readFile("package.json", "utf8"));

function sampleHostFromMatch(pattern) {
  const match = /^[a-z]+:\/\/([^/]+)\//i.exec(pattern);
  if (!match) return undefined;
  const host = match[1];
  if (!host.includes("*")) return host;
  if (!host.startsWith("*.")) return undefined;
  return `www.${host.slice(2)}`;
}

function validatePlugins() {
  const owners = new Map();

  for (const plugin of SITE_PLUGINS) {
    for (const field of REQUIRED_PLUGIN_FIELDS) {
      if (!plugin[field]) {
        throw new Error(`plugin "${plugin.id}" is missing "${field}"`);
      }
    }
    for (const pattern of plugin.pageMatches) {
      const owner = owners.get(pattern);
      if (owner) {
        throw new Error(
          `@match ${pattern} is claimed by both "${owner}" and "${plugin.id}"`,
        );
      }
      owners.set(pattern, plugin.id);

      // `pageMatches` drives @match while `matchesHost` drives runtime
      // selection; catch the two drifting apart (DES-1).
      const host = sampleHostFromMatch(pattern);
      if (host && !plugin.matchesHost(host)) {
        throw new Error(
          `plugin "${plugin.id}" declares @match ${pattern} but matchesHost("${host}") returns false`,
        );
      }
    }
  }
}

function banner() {
  const matches = [
    ...new Set(SITE_PLUGINS.flatMap((p) => p.pageMatches)),
  ].sort();
  const includes = [
    ...new Set(
      SITE_PLUGINS.flatMap((p) => (p.pageIncludePatterns ?? []).map(String)),
    ),
  ].sort();

  const repoUrl = "https://github.com/Kritical-Dev/karakeep-image-saver";
  const rawScriptUrl =
    "https://raw.githubusercontent.com/Kritical-Dev/karakeep-image-saver/main/karakeep-image-saver.user.js";

  const lines = [
    "// ==UserScript==",
    "// @name         Karakeep: save images",
    "// @namespace    karakeep.image-saver",
    `// @version      ${pkg.version}`,
    `// @license      ${pkg.license}`,
    "// @description  Save images from supported sites to Karakeep or local folders with one click.",
    `// @homepageURL  ${repoUrl}`,
    `// @supportURL   ${repoUrl}/issues`,
    `// @updateURL    ${rawScriptUrl}`,
    `// @downloadURL  ${rawScriptUrl}`,
    "// @run-at       document-idle",
    "// @noframes",
    ...matches.map((pattern) => `// @match        ${pattern}`),
    ...includes.map((pattern) => `// @include      ${pattern}`),
    "// @grant        GM_getValue",
    "// @grant        GM_setValue",
    "// @grant        GM_registerMenuCommand",
    "// @grant        GM_xmlhttpRequest",
    "// @grant        GM_download",
    "// @connect      *",
    "// ==/UserScript==",
    "//",
    "// GENERATED FILE — edit src/ and run `node build.mjs`.",
    '"use strict";',
    "",
  ];

  return lines.join("\n");
}

async function bundle() {
  const result = await build({
    entryPoints: ["src/core/index.js"],
    bundle: true,
    format: "iife",
    platform: "browser",
    target: "es2022",
    write: false,
    banner: { js: banner() },
    legalComments: "none",
    logLevel: "warning",
  });

  return result.outputFiles[0].text;
}

validatePlugins();
const output = await bundle();

if (process.argv.includes("--check")) {
  let current = "";
  try {
    current = await readFile(OUT_FILE, "utf8");
  } catch {
    // Missing file is just another kind of stale.
  }
  if (current !== output) {
    console.error(`✗ ${OUT_FILE} is stale. Run \`node build.mjs\`.`);
    process.exit(1);
  }
  console.log(`✓ ${OUT_FILE} is up to date`);
} else {
  await writeFile(OUT_FILE, output);
  const plugins = SITE_PLUGINS.map((plugin) => plugin.id).join(", ");
  console.log(
    `✓ wrote ${OUT_FILE} (${output.length} bytes, plugins: ${plugins})`,
  );
}
