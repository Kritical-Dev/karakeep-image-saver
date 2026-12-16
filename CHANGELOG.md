# Changelog

All notable changes to **Karakeep: save images** are documented here.

## 0.14.1 — 2026-12-16

### Changed
- Reddit shows one icon at the start of the post action bar in Card view, Compact view and comments. On Old Reddit the icon appears with the post links.
- Removed the floating media button. Expanding a post, changing views or replacing the player keeps the action attached to the post.

## 0.14.0 — 2026-12-16

### Changed
- Reddit now shows an icon over the upper-left corner of supported images, galleries and videos. It follows the visible media as you scroll and works independently of the post menu and action row.
- The script checks for media again when lazy images and video players load. It also detects supported standalone media and skips sidebar thumbnails.

## 0.13.2 — 2026-12-16

### Fixed
- Reddit comments pages now put the icon beside the post header’s three-dot menu, independent of the controls in Reddit’s action row. Local downloads use a down arrow and Karakeep saves use a bookmark-plus.
- The script restores a removed inline button even when the surrounding controls stay in place.

## 0.13.1 — 2026-12-16

### Fixed
- **Reddit download button** now appears beside Share when available, follows the action row as it loads, and returns if Reddit replaces the row or removes the button.
- **Reddit media detection** picks up lazy image sources and resolves video links to playable files without downloading the poster or streaming playlist as a photo.
- **Reddit native Save sync** now supplies the subreddit and author for collection lists and auto-tags, and skips video thumbnails.

## 0.13.0 — 2026-12-05

### Fixed
- **Preserved local download history on Karakeep server/key change (`LOGIC-2`):** Rotating a Karakeep API key or switching servers now calls `resetKarakeepSaved()` instead of wiping `karakeep.saved`, clearing stale Karakeep bookmark IDs while keeping all local-folder download records (`localPath`) intact.
- **Hardened batch saving (`LOGIC-1`):** `saveAllVisiblePosts()` now preflights grants/auth once up front (preventing repeated Settings popups when unconfigured), stops immediately on `429 rate_limited`, `auth`, or `grant_missing`, and reports accurate saved/failed/stopped counts.
- **Video & local naming templates accessible in Karakeep mode (`UX-1`):** Local folder, filename template, and gallery-subfolder controls are now available under a collapsible **"Video & local naming templates (optional)"** section in Karakeep mode and saved alongside Karakeep settings.
- **Collection list routing & 404 cache recovery (`LOGIC-3`, `REL-1`):** Collection mode resolves the site default list lazily (avoiding auto-creating unused default lists), refreshes `listsCache` and retries on stale collection-list `404`, and native-save sync now respects collection routing and includes `author` tags.
- **Template naming & rendered folder toasts (`LOGIC-4`, `LOGIC-5`):** Stripped duplicate `(1/N)` suffixes when `filenameTemplate` already includes `{index}` or when `folder` uses `{title}` (while preserving disambiguation when `{index}` is omitted), showed actual rendered folder paths in saved toasts, preserved `.webm` video extensions, deduped concurrent RedGIFs 401 token refreshes, and made RedGIFs oEmbed provider detection case-insensitive.
- **Backup import hardening (`SEC-2`) & reliability (`REL-2`, `REL-3`):** Capped backup JSON imports at 2 MB, blocked `__proto__`/`constructor`/`prototype` keys and oversized strings, avoided false success notices on empty backups, pre-opened tabs synchronously for async `"Open full-res in new tab"` video lookups to prevent popup blocking, and added a 120s video timeout + JS watchdog to `gmDownloadOnce`.

### Performance & Architecture
- **Snapshot-based inline scanning (`PERF-1`):** `InlineManager.scan()` and `syncAll()` now read `karakeep.saved` and per-site destination options once per pass (`O(1)` storage reads instead of `O(posts × items)`) and skip redundant `<svg>` icon rebuilds when button state and label are unchanged.
- **Removed legacy hover mode & modularized core/plugins (`DES-1`, `TEST-1`):** Removed the unused fixed-position hover overlay from `index.js`, `ui.js`, and `targeting.js`, required `findInlineTargets` in `plugin-api.js` (dropping unused `onDocumentStart`), extracted injectable `src/core/save-controller.js`, extracted shared plugin helpers under `src/plugins/shared/` (`react-fiber.js`, `srcset.js`, `dedupe.js`), added accessibility polish (modal focus trap/restore, outside-click close, menu keyboard navigation), added `permissions: { contents: read }` to `.github/workflows/verify.yml`, and expanded the test suite to 122 passing tests (including `test/save-controller.test.js` and `npm run test:coverage`).

## 0.12.1 — 2026-12-05

### Added
- **Direct RedGIFs MP4 support on Reddit (zero `ffmpeg.wasm`):** Detects RedGIFs embeds (`<shreddit-embed providername="RedGIFs">`, `<iframe>`, `redgifs.com/watch/<id>` links) on both Shreddit and Old Reddit and resolves direct HD/SD `.mp4` streams via RedGIFs' public guest v2 API (`GET /v2/auth/temporary` → `GET /v2/gifs/<id>`, using anonymous `GM_xmlhttpRequest`, in-memory guest token caching with automatic 401 refresh, and strict `media|files|thumbs*.redgifs.com` allowlist).

## 0.12.0 — 2026-12-05

### Added
- **Normalized folder & filename templates (all sites):** Local folder paths and optional filenames now support `{site}`, `{collection}` (`{subreddit}` / `{board}`), `{author}` (`{username}`), `{date}`, `{id}`, `{title}`, and `{index}` tokens with live Settings preview, Unicode `\p{Cf}` format-character stripping, and an optional **"Put multi-item posts in subfolders"** toggle.
- **Unified right-click menu (all sites):** Displays the site's auto-created default list (e.g. `📷 Instagram (default)`, `🤖 Reddit (default)`) as checked even before first save, plus quick actions in both Karakeep and Local modes: **Open full-res in new tab**, **Force re-save / re-download**, and **Save all slides in post** (for Instagram carousels).
- **Unified Karakeep organization & auto-tagging:** Per-site list routing between **Site default list** and **Collection list** (board / subreddit / `@handle`, auto-created as needed), plus an optional **Auto-tag bookmarks** toggle (`POST /api/v1/bookmarks/:id/tags`).
- **Batch save & JSON backup/restore:** Added Tampermonkey menu command **Karakeep: save all visible posts on page** (run again to cancel) and Settings **Export / Import backup (JSON)** for per-site settings and saved-item history (strictly excluding API keys and custom headers).

## 0.11.1 — 2026-12-05

### Fixed
- **Reddit feed card click interception:** Positioned the inline Save button host (`position: relative; z-index: 5`) and swallowed pointer/click events on the host element so clicking the Save button on Reddit's main feed sits above `<shreddit-post>`'s stretched `<a slot="full-post-link">` overlay instead of opening the post.

## 0.11.0 — 2026-12-05

### Added
- **Reddit plugin (`src/plugins/reddit.js`, `src/plugins/reddit-media.js`):** Injects an inline Save button into Shreddit (`www.reddit.com`, `sh.reddit.com`, `new.reddit.com` — inside `<shreddit-post>`'s open Shadow DOM action row) and Old Reddit (`old.reddit.com` — inside `ul.flat-list.buttons`).
  - Single images and multi-image `gallery-carousel` posts save to Karakeep list **`Reddit`** (`🤖`, auto-created if missing) or local `Downloads/reddit/`, upgrading `preview.redd.it` URLs (including `-v0-` gallery previews) to full-resolution `i.redd.it` originals with `srcset`/`data-lazy-srcset` fallback and unified dedupe keys.
  - Reddit-hosted videos and GIFs always download locally as `.mp4`, preferring Shreddit's muxed `packaged-media-json` MP4s (`packaged-media.redd.it`, with audio) before falling back to direct `<video>` sources (light and shadow DOM) and same-origin `/comments/<id>/.json?raw_json=1` (with crosspost unwrapping, 15s timeout, in-flight deduplication, and bounded cache).
  - **Reddit native Save sync:** Clicking Reddit's native **Save** control (Shreddit overflow menu via `composedPath()` or Old Reddit `.link-save-button`) mirrors photo/gallery posts to Karakeep list **`Reddit`** (ignoring `Unsave` and video posts; toggleable in **Karakeep: settings**).

## 0.10.0 — 2026-12-05

### Added
- **Instagram plugin (`src/plugins/instagram.js`, `src/plugins/instagram-media.js`):** Injects an inline Save button into Instagram feed posts, carousels (tracking the active slide), lightbox modals, post detail views, multi-card `/reels/` feeds, and `/stories/` views.
  - Photos save to Karakeep list **`Instagram`** (`📷`, auto-created if missing) or local `Downloads/instagram/`, selecting the widest `srcset` copy and collapsing rotating CDN hosts/expiring signatures for reliable deduplication.
  - Videos, Reels, and video Stories always download locally as highest-resolution `.mp4` via zero-monkey-patch layered extraction: direct `<video>` URLs → Firefox `wrappedJSObject`-safe React fiber/hook inspection → embedded `<script type="application/json">` Relay JSON scanning → same-origin `/api/v1/media/<id>/info/` fallback (with 15s timeout, in-flight deduplication, and bounded normalized cache).
  - **Instagram native Save sync:** Clicking Instagram's native **Save** bookmark button on a photo post or carousel slide mirrors the photo to Karakeep list **`Instagram`** (ignoring unsaving/`Remove`, video slides, and form submit buttons; toggleable in **Karakeep: settings**).

## 0.9.1 — 2026-12-05

### Fixed
- **X video `"Couldn't find a downloadable video stream"` error on Firefox:** Replaced `.map()` / iterator / spread calls on page-compartment `wrappedJSObject` arrays in `x-video.js` with plain indexed reads so Firefox's Xray sandbox never throws `Permission denied` while inspecting React props; continued walking `__reactFiber$` when `__reactProps$` is also present on React 18 DOM nodes; inspected React hook `memoizedState` and nested `<video>` / `[data-testid="videoPlayer"]` descendants; increased fiber/object scan budgets with media-key prioritization; and isolated X metadata fallback errors from Karakeep API/auth error mapping.

## 0.9.0 — 2026-12-05

### Added
- **Default Karakeep lists per site (`X` and `Pinterest`):** Saving via our inline button now automatically matches or creates a Karakeep list named **`X`** (`𝕏`) on X and **`Pinterest`** (`📌`) on Pinterest until you pick another list or explicitly choose **No list (inbox)** via right-click.
- **X native Bookmark sync:** When X's destination is set to Karakeep, clicking X's native **Bookmark** button (`data-testid="bookmark"`) on a photo tweet or media lightbox automatically saves all photos from that tweet to Karakeep list **`X`** (ignores unbookmarking, text-only, and video-only tweets; toggleable in **Karakeep: settings**).

## 0.8.2 — 2026-12-05

### Changed
- **Pinterest default list name:** Map Pinterest's default `Profile` saves (and boardless quick-saves) to a Karakeep list named **`Pinterest`** instead of `Profile`.

## 0.8.1 — 2026-12-05

### Fixed
- **Pinterest board picker Save button extraction:** Skip Pinterest's inner `data-test-id="board-row-save-button-container"` wrapper when walking up from a clicked board-picker Save button so the actual parent `board-row-<BoardName>` is matched instead of creating a list named `save-button-container`.
- **Pinterest dropdown & toast parsing:** Added `board-selection-item-selected` and `board-picker-flyout` support, fixed `"Select a board to save to: ..."` aria-label stripping, prevented stale Pinterest toasts from bleeding into subsequent saves, and separated dropdown triggers from direct Save buttons.

## 0.8.0 — 2026-12-05

### Added
- **Pinterest Save-to-matching-Karakeep-list sync:** Clicking Pinterest's native **Save** button (or picking/creating a board in Pinterest's board picker) automatically saves the pin to a Karakeep list with the same name — including `Profile` — and auto-creates the Karakeep list (`📌`) if it doesn't exist yet. Only runs when Pinterest's destination is set to Karakeep (toggleable in **Karakeep: settings**).

## 0.7.1 — 2026-12-05

### Fixed
- **Zero-delay Pinterest hover button injection:** Scan synchronously inside the `MutationObserver` microtask (before first paint) when external DOM nodes are inserted, while ignoring our own `[data-karakeep-inline]` mounts and coalescing same-frame bursts to the next animation frame. The injected pill button now appears on the exact same frame as Pinterest's native hover buttons.

## 0.7.0 — 2026-12-05

### Changed
- **Pinterest inline action-bar injection:** Switched Pinterest from the floating fixed-position overlay to inline injection right beside Pinterest's native pin hover buttons (Share / More / Save) and pin closeup action bar, styled as a matching circular pill (`variant: "pill"`). The button now appears/disappears with Pinterest's own hover state and scrolls natively with each pin.

## 0.6.1 — 2026-12-05

### Changed
- **Pinterest hover button strictly tied to image hover:** Removed the 250 ms hide delay and synced hover/position via `requestAnimationFrame` on both pointer movement and scroll, so the button tracks the hovered pin smoothly while scrolling and hides immediately the moment the cursor leaves an image.

## 0.6.0 — 2026-12-05

### Added
- **Multi-video X tweet support:** Tweets containing multiple videos now emit one downloadable item per top-level player (sharing a single syndication lookup if needed).
- **Release metadata:** Added `@homepageURL`, `@supportURL`, `@updateURL`, and `@downloadURL` pointing to `https://github.com/Kritical-Dev/karakeep-image-saver`.

### Fixed
- **Captionless X filenames:** Include the tweet's numeric status ID (`@handle <statusId>`) when falling back to author handle so multiple captionless posts from the same account don't collide locally.
- **Pinterest mid-save scroll visibility:** Re-show an in-flight saving spinner if its pin is scrolled off-screen and back into view before the upload completes.

## 0.5.6 — 2026-12-05

### Fixed
- **Pinterest hover button sticking during scroll:** Hide the floating hover button immediately on scroll instead of repeatedly resetting the 250 ms hide timer; while a save is actively in flight, reposition the spinner to follow its pin instead of floating with the viewport.

## 0.5.5 — 2026-12-05

### Fixed
- **Independent Local vs. Karakeep saved-state tracking:** `saved.js` now tracks `localPath` and Karakeep bookmark `id` separately per item (backward-compatible with legacy `local:` entries), so switching a site between Local folder and Karakeep no longer blocks saving or breaks right-click list attachment.
- **X video dedupe keys:** Unified direct GIF and deferred video keys under `x:video/<statusId>` and derived unique poster/URL keys for permalink-less videos instead of sharing `"x:video/player"`.
- **Long multi-photo filenames:** Preserved batch index suffixes (`-1-of-N`, `-2-of-N`) before `slugify`'s 80-character limit so multi-photo tweets with long captions produce distinct filenames.
- **X URL & MP4 tightening:** Enforced X hostname validation in `parseTweetStatusUrl` and pathname `.endsWith(".mp4")` checks in `x-video.js`.
- **UI & inline polish:** Cleared pending `closeSettings` timers on reopen, surfaced a clear notice when right-clicking video-only tweets in Karakeep mode, guarded per-target mounting in `InlineManager.scan()`, and added `InlineManager.destroy()`.

## 0.5.4 — 2026-12-05

### Fixed
- **X scrolling & multi-tweet button discovery:** Deferred React fiber inspection to click time (so scrolling never touches React internals), isolated per-tweet scan errors, added passive `scroll` rescanning in `InlineManager`, scoped `div[role="link"]` checks to the tweet container, and detected video tweets before `<video>` mounts (`[data-testid="playButton"]`, `*_video_thumb/`).

## 0.5.3 — 2026-12-05

### Fixed
- **Trusted Types CSP compatibility on X (`innerHTML` blocked):** Replaced all `innerHTML` assignments in `src/core/ui.js` and `src/core/inline.js` with pure DOM/SVG element creation (`createElement` / `createElementNS`), preventing `TypeError: This document requires 'TrustedHTML' assignment` from aborting initialization on X in Firefox/Chrome.

## 0.5.2 — 2026-12-05

### Changed
- **X videos & GIFs always enabled:** Video and animated GIF tweets now always show the Save button on X regardless of whether photos are set to Karakeep or Local folder, and automatically download locally to `Downloads/<folder>/...` (default `Downloads/x/`).

## 0.5.1 — 2026-12-05

### Fixed
- **X page-load crash on Firefox + Tampermonkey ("Something went wrong. Try reloading."):** Removed `unsafeWindow.fetch` / `XMLHttpRequest` monkey-patching and restored `@run-at document-idle` (dropping `@grant unsafeWindow`). X video/GIF extraction now uses read-only React fiber inspection (`wrappedJSObject` on Firefox) + direct `<video>` + `cdn.syndication.twimg.com` fallback, so X's own network requests are never touched.

## 0.5.0 — 2026-12-05

### Added
- **Per-site Local folder mode (`src/core/destination.js`, `src/core/download.js`):** Each site can independently save directly to `Downloads/<folder>/...` via `GM_download` with no Karakeep server configured (designed for Firefox + Tampermonkey Browser API download mode, with traversal-safe folder sanitization).
- **X video & GIF `.mp4` downloads (`src/plugins/x-video.js`):** In Local folder mode on X, video and animated GIF tweets show the Save button and download the highest-bitrate `video.twimg.com` `.mp4` using a passive `@run-at document-start` GraphQL response cache (Firefox `exportFunction` compatible) with a `cdn.syndication.twimg.com` fallback.
- **Settings & context menu destination switching:** Settings panel lets each site pick between Karakeep server and Local folder (with live `Downloads/<folder>/<file>` preview); right-click menu adapts cleanly in Local mode and unconfigured states.

## 0.4.0 — 2026-12-05

### Added
- **X / Twitter plugin (`src/plugins/x.js`):** Injects a Karakeep Save button directly into X's native tweet action bar (`div[role="group"]`) and photo lightbox modal (matching TwitterMediaHarvest placement) on tweets with `pbs.twimg.com/media` photos.
- **Inline button mode (`src/core/inline.js`):** Optional `findInlineTargets` plugin hook for sites that place save buttons inline inside native UI rather than as a hover overlay, reusing the same core storage, API, right-click per-site list menu, and save pipeline.
- **Multi-image tweet saves:** Clicking the X action-bar button saves all unsaved photos attached to that tweet (excluding quoted-tweet media), disambiguates shared captions, and upgrades `pbs.twimg.com/media` URLs to `name=orig` with size fallbacks.
- **Plugin-scoped title cleanup:** Optional `cleanTitle` and `noiseTitles` plugin hooks keep `src/core/naming.js` completely site-agnostic.

## 0.3.0 — 2026-12-05

### Security
- Enforce strict `https://` + `isAllowedImageUrl` validation on all image candidates (including `srcset` entries) in both `pinterest.js` and `targeting.js`, closing regex and `srcset` SSRF bypasses over `@connect *`.
- Tighten Pinterest host matching to reject spoofed domain suffixes (e.g., `pinterest.com.evil.com`).
- Validate server URLs via `new URL()` (rejecting userinfo, query strings, fragments, and malformed hosts) and warn in settings on non-localhost `http://` servers.
- Fail closed when `GM_xmlhttpRequest` is unavailable instead of falling back to page-scoped `fetch()`.
- Stop pre-filling or retaining the raw API key inside the settings `<input>` after closing the panel.

### Fixed
- Lock pointer targeting while a save is in flight so hovering another image cannot mark an unsaved image as saved; apply mid-save list choices after the in-flight save finishes.
- Verify candidate credentials in **Save & test** before overwriting stored config or clearing saved-image memory, and clear old server list IDs on server/account switches.
- Fall back to `GET /api/v1/bookmarks?limit=1` when `users:read` is omitted during **Save & test**.
- Make HTTP `400` non-retryable by default (retried only on `/api/assets` uploads), preventing `POST /api/v1/bookmarks` 400 errors from uploading duplicate orphaned assets.
- Default missing `list.userRole` to `"owner"` for older Karakeep servers, handle `404` from list endpoints, and automatically clear deleted default lists.
- Merge `saved.js` and `config.js` with fresh manager storage on write to prevent multi-tab lost updates.
- Fix `getSourcePageUrl` fallback on overlay-structured pins, `openMenu` async request races, `SAVED_FLASH_MS` closing open list menus, and `status === 0` error mapping.

### Added
- Optional API-scoped **Extra headers (JSON)** in settings for self-hosted auth proxies (Cloudflare Access, SSO), sent only to the Karakeep server and never to image CDNs.
- Accessibility and UX improvements: `tabIndex`/`aria-hidden` toggling on hidden button, `aria-live` announcements, derived `<server>/settings/api-keys` link, and confirmation notice for forgetting saved images.
- Expanded unit tests (`saved.test.js`, `karakeep.test.js`, `targeting.test.js`), GitHub Actions CI (`.github/workflows/verify.yml`), `LICENSE` (`AGPL-3.0-or-later`), and `CHANGELOG.md`.

## 0.2.1 — 2026-12-05

- Never persist API keys outside manager storage (`GM_setValue`), and treat manager storage as the sole source of truth for non-secret data once grants are present.
- Per-site default lists, tested save ladder, and build-time `pageMatches` ↔ `matchesHost` drift guard.
