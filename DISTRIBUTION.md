# Releasing Social Downloads

The only installable artifact is `social-downloads.user.js`. The build derives its version from `package.json` and its site and connection permissions from `src/sites.js`. There is no extension signing step.

1. Update the version, lockfile and changelog. Run `npm ci`, `npm run build`, `npm run verify` and `npm run test:firefox`. Review permission changes in the generated header.
2. In a disposable Firefox profile with Tampermonkey, install the complete file. Turn off other copies. Check the menu and keyboard shortcut, one action per post, a saved file, a skipped repeat, Shift-click, folder changes, batching and history clearing.
3. Check the [Warframe comments post](https://www.reddit.com/r/Warframe/comments/1yl7fd5/i_went_to_test_new_cascade_its_a_troll_mode/) and Reddit Home in Card and Compact views. Try a public X post, an Instagram carousel and a Pinterest grid. Verify media types and sizes in Downloads. Record login gates separately from successful tests.
4. Commit the script, source, tests and documentation together. Only distribute a reviewed build. Use a raw HTTPS URL ending in `.user.js` for direct installation.
