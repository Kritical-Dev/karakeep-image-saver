# Karakeep: save images (userscript)

Hover an image on a supported site and a small Karakeep button appears at its
bottom-right. One click saves it as an **asset bookmark** — no popup, no dialog.

Right-click the button to pick which list new saves go into.

Supported sites: **Pinterest**. Adding another site is a single plugin file (see
[Adding a site](#adding-a-site)).

## Install

1. Install [Violentmonkey](https://violentmonkey.github.io/) (recommended) or
   Tampermonkey.
2. Build the script (or use the committed `karakeep-image-saver.user.js`):

   ```sh
   npm install
   npm run build
   ```

3. Open `karakeep-image-saver.user.js` in the browser — dragging it onto the
   window works, so does any local file/HTTP URL.

## Configure

1. In Karakeep: **Settings → API Keys → Add API key**, with these scopes:
   - `assets:readwrite` — upload the image
   - `bookmarks:readwrite` — create the bookmark
   - `lists:read` and `lists:readwrite` — the right-click list menu
   - `users:read` — optional, for “Save & test”

   `fullaccess` works too. A dedicated key is best: revoke it without touching
   anything else.

2. On a supported site, open the userscript manager's menu →
   **Karakeep: settings**, paste the server URL and key, then **Save & test**.

The panel also opens by itself on the first click without a configuration, and
whenever Karakeep rejects the key.

## Usage

- **Left click** the button: save the image. The button shows a spinner, then a
  green check. Hover an image that is already saved and it shows a check
  immediately.
- **Right click** the button: pick a list for **this site**. Each site keeps its
  own default (Pinterest → “Inspiration”, X → “Later”), and the choice is
  applied to the image under the button right away — saved now, or attached to
  the existing bookmark. **No list (inbox)** clears it for that site.
- **Manager menu → forget saved images** clears the local “already saved”
  memory, so a pin can be saved again (for example to replace a thumbnail saved
  before full-size support).

## What gets saved

- type: asset (image)
- title: image `alt` text → site-provided title → link label → page title
- fileName: slug of the title plus the real extension
- sourceUrl and note: the page the image came from
- **original first, then the next biggest**: the plugin swaps Pinterest's size
  segment (`/236x/`, `/736x/`, …) for `/originals/`, then walks down the
  standard buckets (`1200x` → `736x` → `474x`) and finally the copy the page is
  displaying. A missing variant, a non-image response, or the server's size
  limit (413) just moves to the next copy.

Duplicate protection is local (`karakeep.saved`, capped at 2000 entries) and
keyed on the image path with the size segment stripped, so every rendered size
of one image counts as the same image. The server only deduplicates link
bookmarks, not assets.

## Adding a site

1. Create `src/plugins/<site>.js` exporting a plugin object. See
   `src/plugin-api.js` for the contract; `src/plugins/pinterest.js` is a worked
   example. The parts that matter:

   ```js
   export const example = {
     id: "example",
     label: "Example",
     description: "Show a save button when you hover an image.",
     pageMatches: ["https://*.example.com/*"],
     pageIncludePatterns: [],       // optional extra @include regexes
     imageHosts: ["https://img.example.com/*"],
     matchesHost: (hostname) => hostname.endsWith("example.com"),
     isEligibleImage: (img) => img.currentSrc.includes("img.example.com"),
     getTitleCandidates: (img) => [img.alt, document.title],
     getSourcePageUrl: (img) => img.closest("a")?.href ?? location.href,
     getImageKey: (url) => new URL(url).pathname,
     getImageCandidates: (img) => [img.currentSrc], // optional
   };
   ```

2. Add it to `SITE_PLUGINS` in `src/plugins/index.js`.

3. `npm run build`. `@match`/`@include` are generated from the registry, so the
   header cannot drift. `npm run verify` also checks that plugins implement the
   contract and that no `@match` is claimed twice.

Plugins never touch storage or the network; the core owns those. Nothing in a
plugin runs unless its host matches, so bundling several plugins has no
cross-site effect.

## Development

```sh
npm run build        # src/ → karakeep-image-saver.user.js
npm run check        # fail if the committed bundle is stale
npm test             # node --test, pure helpers + plugin contract
npm run lint         # oxlint
npm run format       # oxfmt
npm run verify       # lint + format:check + test + check
```

`src/core/` is site-agnostic:

| File | Responsibility |
|---|---|
| `index.js` | bootstrap, pointer tracking, save/select-list orchestration |
| `config.js` | server, API key, default list |
| `storage.js` | `GM_*` with `localStorage` fallback |
| `saved.js` | local “already saved” memory |
| `naming.js` | titles and file names (pure) |
| `http.js` | transport, error mapping, `SaveError` |
| `karakeep.js` | API calls (assets, bookmarks, lists) |
| `save.js` | the save pipeline with the size fallback |
| `ui.js` | button, settings panel, list menu |

## Why `GM_xmlhttpRequest`

Some sites restrict `connect-src` in their CSP, which blocks a plain `fetch()`
from the page context from reaching your Karakeep server. `GM_xmlhttpRequest`
runs in the manager's context and is outside that policy, so all requests use it
(with a `fetch` fallback if the grant is missing).

The script declares `@connect *` because your server's hostname is configured at
runtime. It only ever contacts the image URL and the server URL you enter.

## Limitations

- Only `<img>` elements; CSS background images and video pins are ignored.
- `data:` / `blob:` image sources are skipped.
- One list at a time; the menu can't add the same image to several lists.
- No unsave/delete actions.
- Site selectors are best-effort and may need updating when a site changes its
  DOM.
- The default list and the saved-image memory are per browser (userscript
  storage), not shared with the extension or other devices.
- A site's default list is stored by plugin id; if you remove a plugin, its
  entry stays in storage but is unused.