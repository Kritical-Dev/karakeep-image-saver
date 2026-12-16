# Karakeep: save images (userscript)

One-click saving for supported sites — either to your self-hosted **Karakeep**
server as an asset bookmark, or **directly to a local folder** inside your
browser's `Downloads` directory (no Karakeep server required).

Supported sites: **Pinterest** (inline button beside Pinterest's pin hover &
closeup action buttons), **X / Twitter** (inline button in the tweet action
bar and photo lightbox, matching TwitterMediaHarvest placement),
**Instagram** (inline button in post, carousel, modal, reel, and story action
bars), and **Reddit** (an icon over images, galleries, GIFs, and
Reddit-hosted MP4 videos on modern and Old Reddit). Photos save to
Karakeep or a local folder; videos, GIFs, and reels always download locally as
`.mp4`. Adding another site is a single plugin file (see
[Adding a site](#adding-a-site)).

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
`GM_download` (e.g., `Downloads/pinterest/`, `Downloads/x/`,
`Downloads/instagram/`, and `Downloads/reddit/`):

1. In **Tampermonkey** (recommended on Firefox for subfolders): open
   **Settings → Downloads → Download Mode** and set it to **Browser API**.
2. On Pinterest, X, Instagram, or Reddit, open **Karakeep: settings** (or
   right-click the Save button → **Save locally to folder…**), set
   **Destination** to **Local folder (Downloads)**, enter the subfolder for that
   site (defaults to `pinterest` / `x` / `instagram` / `reddit`), and click
   **Save folder settings**.

On X, Instagram, and Reddit, videos, animated GIFs, and reels always display the
Save button and download the highest-resolution `.mp4` stream locally (without
modifying site network prototypes).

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
  list on Pinterest, an **`X`** list on X, an **`Instagram`** list on
  Instagram, and a **`Reddit`** list on Reddit (auto-created if missing) until
  you pick another list or **No list (inbox)** via right-click.
- On **Reddit**, the icon stays in the upper-left corner of the visible media
  in feeds and on comments pages. No hover is needed. The down arrow downloads
  locally and the bookmark-plus saves to Karakeep. One click saves a gallery.
  A green check means the media is already saved to the selected destination.
- **Native Save / Bookmark sync:** When a site's destination is set to Karakeep:
  - On **Pinterest**, clicking Pinterest's own **Save** button (or
    picking/creating a board in Pinterest's board dropdown) also saves the pin
    to a Karakeep list with the same name (auto-creating it if needed;
    Pinterest's default `Profile` maps to **`Pinterest`**).
  - On **X**, clicking X's native **Bookmark** button on a photo tweet or
    lightbox also saves the tweet's photos to Karakeep list **`X`**.
  - On **Instagram**, clicking Instagram's native **Save** button on a photo
    post or carousel slide also saves the active photo to Karakeep list
    **`Instagram`** (unsaving/`Remove` and video slides are ignored).
  - On **Reddit**, clicking Reddit's native **Save** button (Shreddit overflow
    menu or Old Reddit `save`) on a photo/gallery post mirrors its photos to
    Karakeep list **`Reddit`** (`Unsave` and video posts are ignored).
  - All four can be toggled anytime in **Karakeep: settings**.
- **Right click** the button: pick a list for **this site** (the site's default
  list is shown checked even before first creation), or use quick actions:
  **Open full-res in new tab**, **Force re-save / re-download**, and **Save all
  slides in post** (on Instagram carousels). **No list (inbox)** sends saves to
  Karakeep's uncategorized inbox.
- **Per-site templates & organization (Karakeep: settings):**
  - **Local folder & filename templates:** Use `{site}`, `{collection}`
    (`{subreddit}` / `{board}`), `{author}` (`{username}`), `{date}`, `{id}`,
    `{title}`, and `{index}`, plus an optional **Put multi-item posts in
    subfolders** toggle. Also accessible under **Video & local naming templates
    (optional)** while in Karakeep mode (since videos always download locally).
  - **Karakeep list routing & auto-tags:** Switch a site between **Site default
    list** and **Collection list** (auto-matching/creating lists per subreddit,
    board, or `@handle`), and optionally auto-tag bookmarks (`site`,
    `collection`, `author`).
  - **Backup & restore:** Export/import per-site settings and saved-item history
    as JSON (API keys and custom headers are never exported).
- **Manager menu → save all visible posts on page** saves every unsaved post
  currently mounted on the page (run the command again to cancel).
- **Manager menu → forget saved images** clears the local “already saved”
  memory and shows a confirmation notice, so an item can be saved again.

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
  - **Instagram**: selects the widest `srcset` copy on Instagram's media CDNs
    (`*.cdninstagram.com`, `scontent*/video*/instagram*.fbcdn.net`), tracks the
    active carousel slide, and extracts highest-resolution MP4 streams for
    videos, reels, and stories.
  - **Reddit**: upgrades `preview.redd.it` images to uncompressed `i.redd.it`
    originals (falling back to widest `srcset` / preview copy), saves all slides
    in `gallery-carousel` posts in one click, downloads Reddit-hosted videos
    preferring Shreddit's muxed `packaged-media.redd.it` MP4s (with audio)
    before falling back to `v.redd.it` via `/comments/<id>/.json`, and resolves
    embedded **RedGIFs** posts directly to HD/SD `.mp4` via RedGIFs' guest v2
    API (no `ffmpeg.wasm` needed).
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
  and never sent with image downloads. All Karakeep and CDN requests use
  `anonymous: true` (no browser cookies). On Instagram and Reddit, if DOM/page
  data doesn't expose a video's MP4 URL, the fallback issues a strictly
  same-origin metadata `GET` (`/api/v1/media/<id>/info/` on `instagram.com`,
  `/comments/<id>/.json?raw_json=1` on `reddit.com`) using your existing browser
  session (`credentials: "same-origin"`), never leaving that site or touching
  Karakeep credentials.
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
     description: "Inject an inline save button into each post action bar.",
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
     findInlineTargets: (root) => [], // return { container, getImages / getMediaItems }[]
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
npm run build         # src/ → karakeep-image-saver.user.js
npm run check         # fail if the committed bundle is stale
npm test              # node --test, pure helpers + plugin contract
npm run test:coverage # node --test with built-in V8 coverage report
npm run lint          # oxlint
npm run format        # oxfmt
npm run verify        # lint + format:check + test + check
```

`src/core/` is site-agnostic:

| File | Responsibility |
|---|---|
| `index.js` | bootstrap: plugin lookup, inline manager, native sync, GM menu wiring |
| `save-controller.js` | injectable save orchestration, collection routing, batch saves, native sync |
| `inline.js` | Shadow DOM buttons, media discovery and updates |
| `media-overlays.js` | positioning media buttons during scrolling, resizing and layout changes |
| `destination.js` | per-site destination mode (`karakeep` / `local`) and folder sanitizer |
| `download.js` | local `GM_download` transport with candidate fallback + watchdog |
| `targeting.js` | size threshold and HTTPS/CDN URL allowlist gating |
| `config.js` | server URL, API key, custom headers, per-site default lists |
| `storage.js` | `GM_*` secret storage (fail-closed) and non-secret storage |
| `saved.js` | local “already saved” memory (tab-safe merge, 2000 cap, snapshot reads) |
| `naming.js` | titles, path templates, auto-tags, and file names (pure) |
| `http.js` | `GM_xmlhttpRequest` transport (fail-closed), `SaveError` |
| `karakeep.js` | API calls (assets, bookmarks, lists, tags, connection test) |
| `save.js` | the save pipeline with the size fallback |
| `ui.js` | closed Shadow DOM settings dialog, right-click menu, and notices |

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
