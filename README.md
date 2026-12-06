# Karakeep: save images (userscript)

One-click saving for supported sites — either to your self-hosted **Karakeep**
server as an asset bookmark, or **directly to a local folder** inside your
browser's `Downloads` directory (no Karakeep server required).

Supported sites: **Pinterest** (inline button beside Pinterest's pin hover &
closeup action buttons) and **X / Twitter** (inline button in the tweet action
bar and photo lightbox, matching TwitterMediaHarvest placement; saves photos to
Karakeep or local folder, and always downloads videos & GIFs locally as `.mp4`).
Adding another site is a single plugin file (see [Adding a site](#adding-a-site)).

## Install

Supported userscript managers: **Violentmonkey** (recommended) and
**Tampermonkey**.

1. Install [Violentmonkey](https://violentmonkey.github.io/) or Tampermonkey.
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
   - `bookmarks:readwrite` — create the bookmark (and test the connection)
   - `lists:read` and `lists:readwrite` — the right-click list menu
   - `users:read` — optional; if omitted, “Save & test” falls back to
     `/api/v1/bookmarks?limit=1`

   `fullaccess` works too. A dedicated key is best: revoke it without touching
   anything else.

2. On a supported site, open the userscript manager's menu →
   **Karakeep: settings**, paste the server URL and key, then **Save & test**.
   Once a valid server URL is entered, the panel shows a direct link to
   `<server>/settings/api-keys`.

The panel also opens by itself on the first click without a configuration, and
whenever Karakeep rejects the key. Existing settings and saved-image memory are
only overwritten after **Save & test** succeeds.

### Local folder mode (no Karakeep required)

Each site can independently save to a local subfolder inside `Downloads/` via
`GM_download` (e.g., `Downloads/pinterest/` and `Downloads/x/`):

1. In **Tampermonkey** (recommended on Firefox for subfolders): open
   **Settings → Downloads → Download Mode** and set it to **Browser API**.
2. On Pinterest or X, open **Karakeep: settings** (or right-click the Save
   button → **Save locally to folder…**), set **Destination** to
   **Local folder (Downloads)**, enter the subfolder for that site (defaults to
   `pinterest` / `x`), and click **Save folder settings**.

In Local folder mode on X, video and animated GIF tweets also display the Save
button and download the highest-bitrate `.mp4` stream from `video.twimg.com`
(extracted read-only from React player props with a syndication API fallback,
without modifying X's network calls).

### Auth proxies (Cloudflare Access, Authelia, Authentik, etc.)

If your self-hosted Karakeep sits behind an auth proxy that expects custom
request headers, expand **Extra headers (auth proxy, optional)** in the settings
panel and enter a JSON object, e.g.:

```json
{
  "CF-Access-Client-Id": "your-client-id.access",
  "CF-Access-Client-Secret": "your-client-secret"
}
```

Extra headers are stored in manager storage alongside your API key, validated
against reserved headers (`Authorization`, `Content-Type`, `Host`,
`Content-Length`), and sent **only** to your Karakeep server — never to image
CDNs.

## Usage

- **Left click** the button: save the image. The button shows a spinner, then a
  green check. Hover an image that is already saved and it shows a check
  immediately. In Karakeep mode, saves automatically go to a **`Pinterest`**
  list on Pinterest and an **`X`** list on X (auto-created if missing) until
  you pick another list or **No list (inbox)** via right-click.
- **Native Save / Bookmark sync:** When a site's destination is set to Karakeep:
  - On **Pinterest**, clicking Pinterest's own **Save** button (or
    picking/creating a board in Pinterest's board dropdown) also saves the pin
    to a Karakeep list with the same name (auto-creating it if needed;
    Pinterest's default `Profile` maps to **`Pinterest`**).
  - On **X**, clicking X's native **Bookmark** button on a photo tweet or
    lightbox also saves the tweet's photos to Karakeep list **`X`**.
  - Both can be toggled anytime in **Karakeep: settings**.
- **Right click** the button: pick a list for **this site**. Each site keeps its
  own default (Pinterest → “Inspiration”, X → “Later”), and the choice is
  applied to the image under the button right away — saved now, attached after
  an in-flight save finishes, or attached to the existing bookmark. **No list
  (inbox)** clears it for that site.
- **Manager menu → forget saved images** clears the local “already saved”
  memory and shows a confirmation notice, so a pin can be saved again.

## What gets saved

- type: asset (image)
- title: image `alt` text → site-provided title → link label → page title
- fileName: slug of the title plus the real extension
- sourceUrl and note: the page the image came from
- **original first, then the next biggest**:
  - **Pinterest**: swaps the size segment (`/236x/`, `/736x/`, …) for
    `/originals/`, then walks down `1200x` → `736x` → `474x` and the displayed
    copy.
  - **X / Twitter**: upgrades `pbs.twimg.com/media/...` to `name=orig`, then
    walks down `4096x4096` → `large` → `medium` and the displayed copy. Multi-
    photo tweets save all unsaved photos in one click (and keep quoted-tweet
    photos separate).
  A missing variant, a non-image response, or the server's size limit (413)
  moves to the next copy.

Duplicate protection is local (`karakeep.saved`, capped at 2000 entries, merged
across open tabs) and keyed on the image path with the size segment stripped, so
every rendered size of one image counts as the same image. The server only
deduplicates link bookmarks, not assets.

## Privacy & Security

- **No telemetry or third-party servers:** requests go only to the matched
  site's allowed image CDN (e.g., `https://*.pinimg.com/`) and the Karakeep
  server URL you configure.
- **Strict image URL allowlist:** every candidate image URL (including `srcset`
  entries) must be `https://` and pass the active plugin's `isAllowedImageUrl`
  check before `GM_xmlhttpRequest` is called.
- **Credentials stay isolated:** the API key and extra headers are stored
  exclusively in userscript manager storage (`GM_getValue` / `GM_setValue`,
  never `localStorage`), never pre-filled into the DOM after closing settings,
  and never sent with image downloads. All requests use `anonymous: true` (no
  browser cookies).
- **Why `@connect *`:** your Karakeep server hostname is configured at runtime.
  Because `@connect *` is broad, `karakeep-image-saver.user.js` is published
  unminified so you can audit every line before installing.
- **Plaintext `http://` warning:** non-localhost `http://` servers trigger a
  warning in the settings panel because API keys would travel unencrypted.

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
     pageIncludePatterns: [], // optional extra @include regexes
     imageHosts: ["https://img.example.com/*"],
     matchesHost: (hostname) => hostname.endsWith("example.com"),
     isAllowedImageUrl: (url) => new URL(url).hostname === "img.example.com",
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
| `index.js` | bootstrap, hover/inline orchestration, batch saves, list selection |
| `inline.js` | inline action-bar Shadow DOM buttons + `MutationObserver` sync |
| `destination.js` | per-site destination mode (`karakeep` / `local`) and folder sanitizer |
| `download.js` | local `GM_download` transport with candidate fallback |
| `targeting.js` | pointer hit-testing, size threshold, URL allowlist gating |
| `config.js` | server URL, API key, custom headers, per-site default lists |
| `storage.js` | `GM_*` secret storage (fail-closed) and non-secret storage |
| `saved.js` | local “already saved” memory (tab-safe merge, 2000 cap) |
| `naming.js` | titles and file names (pure) |
| `http.js` | `GM_xmlhttpRequest` transport (fail-closed), `SaveError` |
| `karakeep.js` | API calls (assets, bookmarks, lists, connection test) |
| `save.js` | the save pipeline with the size fallback |
| `ui.js` | closed Shadow DOM button, settings panel, list menu, toasts |

## Limitations

- Requires **Violentmonkey** or **Tampermonkey** with `GM_getValue`,
  `GM_setValue`, and `GM_xmlhttpRequest` grants enabled.
- Self-signed TLS certificates are rejected by `GM_xmlhttpRequest`; use a
  trusted CA (e.g., Let's Encrypt or a local root CA installed in your OS/browser).
- Only `<img>` elements; CSS background images and video pins are ignored.
- `data:` / `blob:` image sources are skipped.
- One list at a time; the menu can't add the same image to several lists.
- No unsave/delete actions.
- Site selectors are best-effort and may need updating when a site changes its
  DOM.
- The default list and the saved-image memory are per browser (userscript
  storage), not shared with the extension or other devices.

## License

AGPL-3.0-or-later (matching upstream Karakeep). See `LICENSE`.