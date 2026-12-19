# Social Downloads performance

## What changed in 2.1.0

- A [mutation observer](https://developer.mozilla.org/en-US/docs/Web/API/MutationRecord/addedNodes) collects changed posts in a set. One animation frame handles overlapping updates together. Ordinary [scroll events](https://developer.mozilla.org/en-US/docs/Web/API/Document/scroll_event) only check for a changed page URL. Navigation, manual refresh, resizing and ambiguous layouts can still trigger a full scan.
- The script [groups layout reads before writes](https://web.dev/articles/avoid-large-complex-layouts-and-layout-thrashing), [shares the button stylesheet](https://developer.mozilla.org/en-US/docs/Web/API/Document/adoptedStyleSheets) where supported and updates individual progress rows. Before saving it processes pending changes so a recycled card can be checked against the original selection.
- A small first-in, first-out queue [limits concurrent work](https://github.com/sindresorhus/p-limit) to three file jobs per tab. Each photo gallery starts with one file to catch an initial cancellation or permission error. Slide numbers come from the original order. Galleries with video stay sequential. No new runtime library or permission is needed.

## Firefox comparison

The benchmark runs the 2.0.0 and 2.1.0 bundles in the same headless Firefox session. Each local feed has 150 posts. A content security policy blocks external media. The test counts calls to `querySelectorAll` on documents and elements. These counts exclude other DOM operations.

Initial mount measures synchronous script startup on five fresh pages. Scroll counts cover 20 synthetic events spaced 20 ms apart with no content changes. Recovery measures nine individual icon removals, polling every 4 ms until the missing icon returns. All times and recovery query counts are medians.

Results from Firefox 162.0.1 on December 18, 2026. Each pair shows 2.0.0 → 2.1.0.

| Feed | Initial mount (ms) | Scroll queries | Queries per recovery | Icon recovery (ms) |
| --- | ---: | ---: | ---: | ---: |
| Reddit | 34 → 27 | 604 → 0 | 151 → 2 | 131 → 8 |
| X | 26 → 27 | 1,804 → 0 | 451 → 4 | 128 → 8 |
| Instagram | 41 → 31 | 2,412 → 0 | 603 → 6 | 133 → 7 |
| Pinterest | 29 → 30 | 604 → 0 | 151 → 2 | 123 → 7 |

All four feeds retained 150 controls. Startup varied between runs, with X and Pinterest each taking 1 ms longer in this comparison. The consistent gain was in updating an existing feed.

A nine-photo simulation took **509 ms → 236 ms** from click to last transfer, using the median of three trials with a 20 ms header check and a 35 ms download callback per file. This measures scheduling overhead and overlap. Real download times depend on the server, connection, browser and file size.

In a separate live test, Firefox with Tampermonkey 5.5.1 saved seven numbered JPEGs from an Instagram carousel. A second click reported seven already saved and left the same seven files on disk.

## Reproduce

Install Firefox, geckodriver and Node.js 20 or newer. Set `GECKODRIVER` to the executable path if needed. From the repository root, run

```sh
npm ci
npm run build
baseline=$(mktemp)
git show 489de1f:social-downloads.user.js > "$baseline"
BASELINE="$baseline" npm run benchmark
```

Omit `BASELINE` to test only the current build. The benchmark checks the number of controls, rejects rescans during unchanged scrolling and flags excessive queries on a single update. It then runs the six Firefox layout checks. Elapsed times vary with machine load and browser scheduling.
