# Social Downloads for Firefox

Save images and direct video files from 30 social, messaging and photography
sites into Firefox’s Downloads folder. The extension runs locally. It needs
no userscript manager, server, API key or external conversion program.

## Try the development build

1. Use desktop Firefox 142 or later. Disable the previous userscript if it
   is still installed so that you see only the extension’s controls.
2. Open `about:debugging#/runtime/this-firefox` and choose **Load Temporary
   Add-on**. Select `dist/social-downloads-1.1.2.xpi` or the generated
   `dist/firefox/manifest.json`.
3. Reload any tabs that were already open. If prompted, grant site access
   for the sites you use. Open Firefox’s Extensions menu and pin
   **Social Downloads** for quick access.

[Temporary installation](https://extensionworkshop.com/documentation/develop/temporary-installation-in-firefox/)
lasts until Firefox restarts. A regular installation on Firefox Release needs
a [Mozilla-signed package](https://extensionworkshop.com/documentation/publish/signing-and-distribution-overview/).
See [distribution notes](DISTRIBUTION.md).

## Use it

Look for the down arrow over a tray. It comes first in Reddit's action bar
and follows the other actions on X and Instagram. A green check indicates completion or an
existing download. Hover over a red icon to read the error. **Shift-click**
to save another copy. Firefox’s download panel shows progress and lets you
cancel transfers.

The toolbar popup lists posts in the viewport, including detected posts
whose action bars are missing. Choose a post or **Download visible posts**.
The batch stays in the tab when the popup closes. Keep that tab open.
Use **Refresh posts** after scrolling.

On other HTTPS sites, or when a post has no button, right-click a direct
image or video and select **Save media with Social Downloads…**. Firefox
asks where to save that one file. This shortcut uses the exact media URL
from Firefox and skips automatic filenames, quality selection and history.
It needs a directly accessible HTTPS file and an available media context menu.

Under **Download settings**, choose a site and name its subfolder. Each
defaults to its site identifier, such as `Downloads/reddit/` or
`Downloads/bluesky/`. File names use the title, post identifier when
available and a number for each gallery item. Firefox handles name collisions.
Clearing duplicate history leaves the files on disk.

## Site coverage

The extension prefers the post action bar. Where a site has no suitable
row, it can put a single icon on an individual media tile. If neither
location fits, use the toolbar popup. On grid pages the available file
can be a preview. Open the detail page to check for a larger copy.

| Site | What to expect |
| --- | --- |
| Reddit | One icon at the start of the action bar in Card, Compact and comments views. Old Reddit uses the links under the post. Handles images, galleries, GIFs, packaged MP4s and recognized RedGIFs clips. |
| X / Twitter | The post action row handles photos and video. Images try the original size first. Videos can use the public post metadata when the player has no direct file. |
| Instagram | The action row or grid thumbnail handles photos, carousels, stories and reels. Available slides and MP4s depend on what the page and the current session expose. |
| Pinterest | Pin controls or an icon on the thumbnail. Tries original images and falls back to smaller copies. Videos need a direct file. |
| Bluesky, Mastodon | Feed images and direct files. Tries full-size images first when available. |
| Facebook | Look beside Like and Comment on posts and in the photo viewer. Photos grids have one icon per supported thumbnail. Open a photo for a larger copy. Videos need a direct file. |
| Threads, TikTok, Tumblr, LinkedIn | Rendered post photos and direct video sources. Play the clip or open the post to load more media. |
| YouTube | Community post images only. Video playback and Shorts are outside this module. |
| Pixelfed, Lemmy, Truth Social, VK, Weibo | Media in supported post layouts on recognized hosts. |
| Discord, Telegram | Direct Discord attachments and public Telegram channel previews on `t.me`. Signed links can expire. |
| Flickr, 500px, Unsplash, Pexels | Photo streams, galleries and individual images on supported pages. |
| Imgur, Tenor, GIPHY | Rendered gallery images, animations and direct clips. GIPHY can try the original GIF. |
| DeviantArt, ArtStation, Behance, Dribbble | Artwork tiles and rendered project media. |

Mastodon, Pixelfed and Lemmy have many independent servers. The integrated
modules cover the hosts listed in [the network registry](src/networks.js).
Use the right-click command for direct files on other servers.

The extension does not combine separate audio and video tracks. A Reddit
fallback stream may be silent. Sign-in requirements, unavailable files,
stream-only players, site layout changes and unsupported third-party embeds
can limit downloads. For incomplete galleries, open the post and let the
remaining slides load. External article thumbnails are not Reddit photos.

## Permissions and privacy

- **Downloads** starts file transfers and monitors completion. **Storage**
  holds folder names and up to 2,000 local hashes for duplicate detection.
  Removing files outside the extension does not reset this history.
- **Menus** adds the right-click command for a user-selected image or video.
  No content script runs on unlisted sites.
- Host access is scoped to supported sites, media CDNs and the metadata
  services listed in `src/sites.js` and `src/networks.js`. Page inspection happens locally.
  Requests for media and metadata begin when you request a download.
- Reddit and Instagram metadata requests can use the active site's session.
  Public X and RedGIFs lookups send the corresponding post or clip ID to
  their services. Media probes omit credentials. The actual transfers use
  Firefox's native download manager. There is no analytics service or upload
  destination.

## Development

Use Node.js 20 or newer, npm, `zip` and `unzip`.

```sh
npm ci
npm run verify
```

Verification runs lint, formatting checks, unit tests, the extension build
and a byte comparison of the generated files with the package. Only the
manifest, bundled scripts and popup assets go into the XPI.

For an optional live check, install Firefox and put Mozilla’s
[geckodriver](https://github.com/mozilla/geckodriver/releases) on PATH or
set the `GECKODRIVER` environment variable. Run `npm run test:firefox`.
This launches a temporary profile and checks X action-bar alignment and the
download click area on a local test page. It checks all 30 modules against
local examples at 620 and 320 pixels in light and dark layouts. The checks
cover visibility, hit testing, alignment, restoration after removal and
intercepted save messages. The test then visits the public
[Warframe regression post](https://www.reddit.com/r/Warframe/comments/1yl7fd5/i_went_to_test_new_cascade_its_a_troll_mode/),
checks alignment and spacing beside the vote button, removes the download
control, and clicks it once the extension restores it. The
test verifies the resulting PNG dimensions and removes its test download.
It depends on Reddit serving the post and the original image.

The content script in `src/content.js` maintains controls and the popup's
visible-post list. Site discovery lives in `src/reddit.js` and
`src/social.js`, with the additional site layouts in `src/networks.js` and
the shared collector in `src/collect.js`. The background script validates requests, probes candidate
files and tracks Firefox download events. `src/media.js` handles URL variants,
metadata and filenames. `build.mjs` generates the Manifest V3 package.
