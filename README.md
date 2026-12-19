# Social Downloads

[Social Downloads](social-downloads.user.js) is a single Tampermonkey userscript for **Reddit, X/Twitter, Instagram and Pinterest**. Save photos, galleries and direct videos locally. No Karakeep account, external server, build step or separate Social Downloads extension is needed.

## Install in Firefox

1. Disable the previous Social Downloads extension and any older Karakeep image saver script to avoid duplicate controls.
2. Open the [userscript](social-downloads.user.js). In Tampermonkey's dashboard, create a new script, replace the editor contents with the entire file (including the header), and save. A raw `.user.js` URL can also open Tampermonkey's installer.
3. Reload existing tabs. For subfolders inside Downloads, select **Browser API** as Tampermonkey’s download mode and allow downloads if prompted.

The new script uses a separate identity. It starts with empty history and default folders. It does not import old credentials or settings.

## Save media

Click the down arrow once to save a post. The button spins during the download and changes to a check when saved or previously downloaded. **Shift-click** saves another copy. Hover over an error icon for details. Retry a partial gallery normally to skip completed files.

Photo galleries process the first file on its own, then download up to three files at once across the tab. Filenames keep the original slide order. Cancelling a file stops new downloads for that gallery. Files already in progress may finish. Galleries that include video download one file at a time.

Open **Social Downloads · Visible posts and settings** in Tampermonkey's menu, or press **Alt + Shift + D** (Option + Shift + D on Mac). The panel lists detected posts in view, including those with no suitable action row. Download individual posts or the visible batch. Use **Stop after current post** to stop the queue. Keep the tab open while the batch runs. Press Escape to close the panel.

Use **Download settings** to choose a folder for each site or clear duplicate history. Folder names default to `reddit`, `x`, `instagram` and `pinterest`. The manager and browser decide where files are stored. Clearing history leaves existing files alone.

| Site | Placement and media |
| --- | --- |
| Reddit | One icon at the start of the action row for Card, Compact and comments views. Old Reddit uses the links under the post. Supports images, galleries, GIFs, packaged MP4s and recognized RedGIFs clips. |
| X / Twitter | The post action bar handles photos and video. Images try original size first. Videos may use public post metadata if the player has no direct file. |
| Instagram | Action bar or grid thumbnail for photos, carousels, stories and reels. Available files depend on the current session and rendered slides. |
| Pinterest | Pin controls or thumbnail. Tries the original image, then smaller copies. Direct video files only. |

When a file is missing, open the post, let the slides load or play the clip, then refresh the panel. Sign-in screens, unsupported embeds and stream-only players can limit availability. Separate audio and video tracks are not combined, so some fallback videos can be silent.

## Privacy

- The script runs in top-level HTTPS tabs matching the four sites in [the registry](src/sites.js). It loads no external code and sends no analytics.
- The script checks candidate files against site-specific media hosts. It requests media or post metadata when you choose to download. Instagram and Reddit can use your existing same-site session. Instagram photos may use Facebook’s media CDN. The script does not run on Facebook pages.
- Tampermonkey stores your folder preferences and up to 2,000 hashed media identifiers for duplicate detection. The script does not store post text or signed URLs in its history. Browser download history and saved filenames are separate.

## Development

Use Node.js 20 or newer. Run `npm ci`, edit `src/`, then run `npm run build` and `npm run verify`. The verification command checks linting, formatting, unit tests and the committed userscript. Commit the updated `social-downloads.user.js` alongside source changes.

Run `npm run test:firefox` with Firefox and geckodriver installed. Set `GECKODRIVER` to the executable if it is outside PATH. The offline suite runs the bundled code against local fixtures with simulated manager APIs. See [distribution and live testing](DISTRIBUTION.md).

Run `npm run benchmark` after building to measure feed updates and simulated gallery downloads. See [performance results and reproduction steps](PERFORMANCE.md).
