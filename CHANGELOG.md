# Changelog

All notable changes to **Karakeep: save images** are documented here.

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
