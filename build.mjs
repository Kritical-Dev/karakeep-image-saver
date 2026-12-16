import { glyphs } from "./src/icon.js";
import { build } from "esbuild";
import { readFile, writeFile, mkdir, rename } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { matches, cdns, resolvers } from "./src/sites.js";

const { version, description } = JSON.parse(await readFile("package.json"));
const manifest = {
  manifest_version: 3,
  name: "Social Downloads",
  version,
  description,
  browser_specific_settings: {
    gecko: {
      id: "social-downloads@kritical-dev",
      strict_min_version: "142.0",
      data_collection_permissions: { required: ["none"] },
    },
  },
  permissions: ["downloads", "storage", "menus"],
  host_permissions: [
    ...new Set([
      ...matches,
      ...[...Object.values(cdns).flat(), ...resolvers].map(
        (h) => "https://" + h + "/*",
      ),
    ]),
  ],
  icons: { 48: "icon.svg", 96: "icon.svg" },
  action: {
    default_title: "Social Downloads",
    default_icon: "icon.svg",
    default_popup: "popup.html",
  },
  background: { scripts: ["background.js"] },
  content_scripts: [{ matches, js: ["content.js"], run_at: "document_idle" }],
};
const dir = "dist/firefox";
const output = await build({
  entryPoints: ["src/content.js", "src/background.js", "src/popup.js"],
  bundle: true,
  loader: { ".css": "text" },
  format: "iife",
  outdir: dir,
  write: false,
  target: "firefox140",
  legalComments: "none",
});
const files = new Map([
  ["manifest.json", Buffer.from(JSON.stringify(manifest, null, 2) + "\n")],
]);
for (const file of output.outputFiles)
  files.set(file.path.split("/").at(-1), Buffer.from(file.contents));
const toolbarIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">
 <rect x="1" y="1" width="46" height="46" rx="13" fill="#11634f"/>
 <path d="${glyphs.ready}" transform="translate(6 6) scale(1.5)" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;
files.set("icon.svg", Buffer.from(toolbarIcon));
for (const name of ["popup.html", "popup.css"])
  files.set(name, await readFile("public/" + name));
const archive = "social-downloads-" + version + ".xpi";
const check = process.argv.includes("--check");
if (!check) await mkdir(dir, { recursive: true });
for (const [name, bytes] of files) {
  const path = dir + "/" + name;
  if (check) {
    if (
      !(await readFile(path)).equals(bytes) ||
      !execFileSync("unzip", ["-p", "dist/" + archive, name]).equals(bytes)
    )
      throw new Error("Stale build: " + name);
  } else await writeFile(path, bytes);
}
if (!check) {
  const temp = "../package-" + process.pid + ".zip";
  execFileSync("zip", ["-Xq", temp, ...files.keys()], { cwd: dir });
  await rename(dir + "/" + temp, "dist/" + archive);
}
console.log(check ? "Verified Firefox package" : "Built dist/" + archive);
