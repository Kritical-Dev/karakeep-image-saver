import { build } from "esbuild";
import { readFile, writeFile } from "node:fs/promises";
import { matches, cdns, resolvers } from "./src/sites.js";

const { version, description, license } = JSON.parse(
  await readFile("package.json"),
);
const file = "social-downloads.user.js";
const hosts = new Set(
  [...Object.values(cdns).flat(), ...resolvers].map((h) =>
    h.replace(/^\*\./, ""),
  ),
);
const meta = [
  "// ==UserScript==",
  "// @name         Social Downloads",
  "// @namespace    kritical-dev.social-downloads",
  "// @version      " + version,
  "// @description  " + description,
  "// @license      " + license,
  "// @run-at       document-idle",
  "// @noframes",
  ...matches.map((m) => "// @match        " + m),
  ...[...hosts].sort().map((h) => "// @connect      " + h),
  ...[
    "GM_download",
    "GM_xmlhttpRequest",
    "GM_getValue",
    "GM_setValue",
    "GM_registerMenuCommand",
  ].map((g) => "// @grant        " + g),
  "// ==/UserScript==",
  "// Generated from src/ by npm run build.",
  '"use strict";',
].join("\n");
const { outputFiles } = await build({
  entryPoints: ["src/content.js"],
  bundle: true,
  target: "es2022",
  format: "iife",
  loader: { ".css": "text" },
  banner: { js: meta },
  write: false,
  legalComments: "none",
});
const script = outputFiles[0].text;
if (process.argv.includes("--check")) {
  if ((await readFile(file, "utf8")) !== script)
    throw new Error("Stale userscript. Run npm run build.");
  console.log("Verified", file);
} else {
  await writeFile(file, script);
  console.log("Built", file);
}
