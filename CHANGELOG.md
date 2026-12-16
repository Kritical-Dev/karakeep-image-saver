# Social Downloads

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
