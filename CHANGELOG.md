# Social Downloads

## 2.1.0 — 2026-12-18

- Update changed posts together on the next frame. Scrolling an unchanged feed no longer triggers a page scan.
- Reuse button styles and parsed URLs, and update individual progress rows in the download panel.
- Process up to three photo downloads per tab after the first file in each gallery. Preserve slide numbering, duplicate checks and sequential downloads for galleries containing video.
- Add a repeatable Firefox benchmark and regression checks for recycled posts, late media and replaced action bars.

## 2.0.0 — 2026-12-18

- Return to a single Tampermonkey userscript for Reddit, X/Twitter, Instagram and Pinterest. Retire the Firefox package, browser-wide context menu and 26 additional site modules.
- Keep site-specific action icons, direct downloads, gallery numbering, per-site folders and duplicate detection.
- Open visible posts and settings from the Tampermonkey menu or Alt + Shift + D. A batch can stop after its current post.
- Use a new script identity with no import of previously stored settings or credentials.

## 1.1.2 — 2026-12-16

- Show the Facebook download icon beside Like and Comment on feed posts and in the photo viewer. Keep it out of the reaction counts and nested comments.
- Add a download control to each supported Facebook Photos grid thumbnail.
- Test Facebook's separate viewer sidebar, text-only actions and photo grid in Firefox.

## 1.1.1 — 2026-12-16

- Match nearby action icons’ size and color on feeds such as Bluesky and YouTube.
- Restore missing controls on Tenor, DeviantArt, Imgur, Pexels, Telegram and Lemmy. Use the visible photo tile on Flickr and the action row on narrow Unsplash pages.
- Allow direct Truth Social MP4 clips from video paths on `*.cdn.rumble.cloud`. This adds a media host permission.
- Check all 30 modules in Firefox at two widths, including hit testing and icon restoration after a page redraw.

## 1.1.0 — 2026-12-16

- Added 26 site modules, bringing the total to 30. Each has a folder setting and participates in visible-post downloads.
- Added a Firefox right-click command to save a selected HTTPS image or video on other sites.
- Added browser tests for the new layouts and checks for media hosts, signed links and unsupported streams.

## 1.0.3 — 2026-12-16

- Keep the X download button from making the action bar taller and leaving “Explain this post” above Bookmark.
- Removed the 1.0.2 header adjustment. The extension leaves X’s own icons untouched.

## 1.0.2 — 2026-12-16

- Correct small vertical offsets between X’s “Explain this post” icon and the adjacent More menu.
- Wait for X’s post action bar before adding the download control so it stays out of header menus.

## 1.0.1 — 2026-12-16

- Matched the download button to each site's controls and shared one download symbol across posts, the popup and the Firefox toolbar.
- Removed extra spacing on Reddit and placed downloads after the native actions on X and Instagram.

## 1.0.0 — 2026-12-16

- First Firefox extension release for local downloads from Reddit, X, Instagram and Pinterest.
- Added a single action-bar icon on Reddit, a toolbar list of visible posts, batch downloads and per-site folders.
- Added local duplicate protection and file type checks before saving.
- Replaced the previous userscript. Its settings and credentials are not imported. The earlier implementation remains in Git history at `efc97a4`.
