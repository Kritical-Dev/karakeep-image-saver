# Firefox distribution

Run `npm ci` and `npm run verify` on a clean checkout. The package at
`dist/social-downloads-<version>.xpi` is an unsigned ZIP with
`manifest.json` at its root. Test it with **Load Temporary Add-on** in Firefox.
The build runs locally and does not publish anything.

Before distributing a build, use Mozilla’s [signing process](https://extensionworkshop.com/documentation/publish/signing-and-distribution-overview/).
For private distribution, choose the unlisted, self-distributed option at
[Mozilla Add-ons](https://addons.mozilla.org/developers/). Upload the built package.
Provide the matching source, package lock and build instructions for review.
Use the signed XPI returned by Mozilla for normal installation. Keep the
extension ID stable and increment the version in both npm files for updates.

To reproduce the package contents, use the Node and npm toolchain described
in [README.md](README.md). Run `npx web-ext lint --source-dir dist/firefox`
for Mozilla’s extension validation. The optional live test is separate from
the offline build and is not required for packaging.
