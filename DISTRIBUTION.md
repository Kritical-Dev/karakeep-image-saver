# Distribution plan: personal userscript → public tool for self-hosted Karakeep

Status: implemented (`0.13.0`) — Pinterest, X, Instagram, and Reddit inline plugins (with RedGIFs MP4 support), Karakeep + Local folder mode, unified naming templates, collection list routing, auto-tagging, batch saving, JSON backup/restore, zero `innerHTML` Trusted Types compliance, CI least-privilege verification, and canonical GitHub update URLs wired in `build.mjs`.
Repo state: `0.13.0`, AGPL-3.0-or-later, `https://github.com/Kritical-Dev/karakeep-image-saver`, Violentmonkey + Tampermonkey target, CI + 122 unit tests.
Scope: this file, `README.md`, `CHANGELOG.md`, `LICENSE`; `archive/` is excluded from all of it.

---

## 1. Purpose

The script currently assumes one user: me, one manager (Violentmonkey), one
server, one API key. The goal is for anyone running a self-hosted Karakeep to
install it and point it at their own server.

That changes three things, and none of them is the architecture:

- **Trust** — I stop being the only person whose API key is at risk.
- **Support surface** — unknown servers, unknown versions, unknown managers.
- **Contract** — README claims become promises other people build habits on.

---

## 2. Verdict

The design survives distribution unchanged: plugins are inert and host-gated,
egress goes only to the image CDN and the user's own server, the API key never
touches the DOM, and the build output is unminified and reviewable. What has to
change is release engineering, compatibility handling, and documentation.

Three items are prerequisites: manager capability detection, server-feature
degradation, and release integrity. Everything else is polish.

---

## 3. What changes

| Axis | Private | Public |
| --- | --- | --- |
| Whose key is at risk | mine | every installer's |
| Failures | I debug them | bug reports from strangers with unknown setups |
| Version skew | my server | any Karakeep version back to whenever asset bookmarks landed |
| Release integrity | irrelevant | a tampered release is mass credential theft |
| Manager support | Violentmonkey | whoever shows up |
| Reputation | none | the install URL and `@namespace` become trusted identifiers |

---

## 4. Threat model delta

Assets and exposure change; the trust boundaries do not.

| Asset | Where it lives | Private | Public |
| --- | --- | --- | --- |
| API key | manager storage (`karakeep.config`) | one | N, each for a different server |
| Script code | local file | static | network-fetched and updatable |
| `@connect *` grant | manifest | theoretical | blast radius of a malicious release |
| Server hostname | user-entered | mine | disclosed to whoever runs the update channel |

New actor: someone who can tamper with the update channel, or publish a
lookalike script with the same `@name`. Page-level attackers are unchanged —
page content is only read through `textContent`, the image URL is gated to the
plugin's CDN, and `GM_xmlhttpRequest` runs with `anonymous: true` (no cookies).

Not new, worth stating explicitly in the docs: no telemetry, no third-party
requests, and credentials never reach page JavaScript.

---

## 5. Findings, re-ranked for distribution

Line references are as of `26aa704` and will drift.

| ID | Severity | Issue | Location |
| --- | --- | --- | --- |
| COMPAT-1 | **High** | Older servers lack the lists endpoints or reject asset bookmarks; users get "Couldn't save" with no explanation | `src/core/karakeep.js:182,213` |
| COMPAT-2 | **High** | No custom headers or basic auth: self-hosted behind Cloudflare Access / SSO / an auth proxy cannot authenticate at all | `src/core/karakeep.js`, `src/core/ui.js:415` |
| OPS-2 | **Medium** | No update URL, changelog, checksums, or release process | repo root |
| SEC-2 | **Medium** | `@connect *` is unavoidable (runtime server), so release integrity *is* the control that protects users' keys | `build.mjs` banner |
| DOC-1 | **Medium** | No privacy/data-flow statement, minimum server version, or support section | `README.md` |
| MGR-1 | **Medium** | Manager portability unverified: legacy `GM_*` only, which some managers no longer provide | `src/core/storage.js:14` |
| TEST-1 | **Medium** | Pointer/DOM path untested — the most volatile surface | `src/core/index.js:24-66` |
| OPS-1 | **Medium** | No CI running `npm run verify`; the committed bundle can go stale unnoticed | repo root |
| SEC-3 | Low | `http://` servers accepted; the key would travel in plaintext | `src/core/config.js:42` |
| COMPAT-3 | Low | Self-signed certificates cannot work through `GM_xmlhttpRequest` | `src/core/http.js:97` |
| UX-3 | Low | Onboarding has no "get a key" link, though the URL is derivable (`<server>/settings/api-keys`) | `src/core/ui.js:415` |
| LIC-1 | Low | No `LICENSE`; without one nobody may legally redistribute it | repo root |
| UX-1 | Low | Hidden button stays focusable; state changes are not announced | `src/core/ui.js:479` |
| LOGIC-1 | Low | A list chosen mid-save is not applied to that image, though the README says it is | `src/core/index.js:185,259` |
| LOGIC-2 | Low | Button can linger after a failed save when the pointer already left | `src/core/index.js:233-252` |
| UX-2 | Low | "forget saved images" acts silently | `src/core/index.js:106` |
| TEST-2 | Low | Saved-image cache cap/prune untested | `src/core/saved.js:29` |
| TEST-3 | Low | No cross-manager smoke checklist | — |
| REL-2 | Info | Fallback abort timer never cleared | `src/core/http.js:26-31` |
| PERF-1 | Info | `elementsFromPoint` every 80 ms on a heavy SPA; unmeasured | `src/core/index.js:127-141` |

No Critical findings. The two things that *could* have been critical are already
closed: the key is manager-storage-only and fail-closed (see §7), and the image
URL is constrained to the plugin's CDN, so a hostile page cannot point the fetch
at a private address.

Note on severity: COMPAT-1 and COMPAT-2 are High because for a self-hosted
audience they are "the script does not work and there is nothing you can do
about it", not because they are exploitable.

---

## 6. Manager portability (MGR-1)

The script requires the legacy synchronous API, and `config.js` reads storage at
module load. That works on Violentmonkey (my setup) and Tampermonkey, and fails
under any manager that only exposes the namespaced, promise-returning `GM.*`.

| Manager | legacy `GM_*` | `GM.*` | `GM_xmlhttpRequest` | Menu command | Status |
| --- | --- | --- | --- | --- | --- |
| Violentmonkey (FF/Chrome) | yes | yes | yes | yes | works, tested |
| Tampermonkey | yes | partial | yes | yes | should work — NEEDS VERIFICATION |
| Greasemonkey 4 (FF) | no (dropped) | yes | `GM.xmlHttpRequest` | `GM.registerMenuCommand` | would fail — INFERRED |
| Safari "Userscripts" | partial | unknown | unknown | unknown | NEEDS VERIFICATION |

Fix: one capability layer, and make config loading async so promise-only
managers work.

```js
// src/core/storage.js
const gm = globalThis.GM;
const legacy = typeof GM_getValue === "function";

export function hasGmStorage() {
  return legacy || Boolean(gm?.getValue && gm?.setValue);
}

export async function readSecret(key, fallback) {
  try {
    if (legacy) return GM_getValue(key, fallback) ?? fallback;
    if (gm?.getValue) return (await gm.getValue(key, fallback)) ?? fallback;
  } catch (error) {
    console.warn("[karakeep] storage read failed", error);
  }
  return fallback;
}
```

Consequences to plan for:

- `config.js` becomes `loadConfig()` awaited by `start()`; every synchronous
  `getConfig()` caller keeps working because it runs after the await.
- Tests need `await loadConfig()` in setup, or an injected storage fake.
- `@grant` must list both API shapes if both are supported; unknown grants are
  tolerated by Violentmonkey/Tampermonkey but not guaranteed elsewhere — worth
  verifying per manager before declaring support.

Two smaller degradations:

- No `GM_registerMenuCommand`: the settings panel is still reachable (it opens
  on the first click without a config), but "forget saved images" becomes
  unreachable. Add a small gear entry in the overlay as a fallback.
- No `GM_xmlhttpRequest`: the current code falls back to `fetch`, which the
  site's CSP blocks, surfacing as a generic "Couldn't save". Detect it at
  startup and say which grant is missing instead.

Estimate: 1–2 hours including test updates.

---

## 7. Server compatibility (COMPAT-1)

`GET /api/version` exists and needs no auth (`archive/karakeep-upstream/packages/api/routes/version.ts`),
but it returns `serverVersion ?? "unknown"`, so parsing versions is unreliable.
Degrade on behaviour instead:

| Call | Failure | User-facing result |
| --- | --- | --- |
| `POST /api/v1/bookmarks` (`asset`) | 400 | "This server is too old to store images (asset bookmarks required)." |
| `GET /api/v1/lists` | 404 | hide the list menu; saving still works |
| `GET /api/v1/lists` | 403 + "scope" | "Your key needs `lists:read`." (already implemented) |
| `PUT /api/v1/lists/:id/bookmarks/:bid` | 404 | clear the stored default list and say it was removed |

Current behaviour to change: a 400 from the bookmarks endpoint is mapped to
`unsupported` ("Couldn't save this image — click to retry"), which is misleading
for an old server, and the list menu shows a permanent scope error on servers
that never had lists.

---

## 8. Self-hosted reality (COMPAT-2, SEC-3)

"Anyone with a self-hosted server" includes deployments behind an auth proxy,
and certificate setups the manager refuses.

1. **Extra headers (implemented in `0.3.0`)** — an optional JSON map in the
   settings panel, stored in manager secret storage (`karakeep.config`) and
   merged **only** into requests to `config.server` (never into third-party
   image CDN downloads), before `Authorization` and `Content-Type` so reserved
   headers cannot be overridden. Unblocks Cloudflare Access / SSO proxies.
2. **Why not `user:pass@host` HTTP Basic Auth** — HTTP Basic Auth uses the same
   `Authorization` header as Karakeep's `Authorization: Bearer <apiKey>`, so the
   two collide; server URLs with embedded userinfo are rejected.
3. **Warn on `http://` (implemented in `0.3.0`)** — accept it (some run on a
   LAN) but show a warning in the settings panel that the key travels
   unencrypted, except for `localhost` / `127.0.0.1` / `[::1]`.
4. **Document what cannot work (implemented in `0.3.0`)** — self-signed
   certificates through `GM_xmlhttpRequest`.

---

## 9. Release mechanics (SEC-2, OPS-2)

Since `@connect *` cannot be narrowed for a runtime-configured server, release
integrity is the control that protects users:

- Host the artifact at a stable HTTPS location under version control (a repo
  release or tag), and add `@updateURL` / `@downloadURL` to the generated
  banner so managers can update deliberately.
- Keep `@version` meaningful: one bump per behaviour change, plus a changelog.
- Publish a checksum in the release notes (`sha256sum karakeep-image-saver.user.js`).
  It is the only verification a userscript user has.
- Keep the bundle unminified (it already is): Greasy Fork requires readable
  code, and readability is the security argument for a credential-holding script.
- Publish one canonical install URL and say that `@namespace` is not a security
  boundary, so lookalikes can exist.
- Add `LICENSE` — MIT for least friction, AGPL-3.0 to match Karakeep's own
  licence and require forks to stay open.

---

## 10. What distribution does not change

- No architectural rework. Plugins stay inert and host-gated; a broken
  Instagram selector cannot affect Pinterest.
- The save ladder stays bounded (≤5 candidates) and, since `639b49d`, tested.
- The bookmark-exists-then-no-retry invariant stays structural (`saveOne` vs
  `performSave`).
- The API key stays manager-storage-only and fail-closed (see §11).

---

## 11. Already done (for context)

- `3ed9980` — multi-file core + per-site plugins, generated header, tests.
- `639b49d` — per-site default lists, injectable save pipeline with ladder
  tests, build guard for `pageMatches` ↔ `matchesHost` drift.
- `846489a` — API key never persisted outside manager storage; `saveConfig`
  fails closed; UI explains a missing grant.
- `26aa704` — manager storage is the sole source for non-secret data too, so a
  stale `localStorage` copy cannot resurface.

---

## 12. Checklist

**Must (blocking, in order)**

1. DECIDE the minimum Karakeep version, then COMPAT-1 degradation messages.
2. COMPAT-2 extra headers + userinfo in the URL.
3. OPS-2 update URL, checksums, changelog, `LICENSE`.
4. DOC-1 privacy/data-flow + minimum server + support sections in `README.md`.
5. OPS-1 CI running `npm run verify`.
6. TEST-1 targeting tests (extract `findImageAt` with an injected
   `elementsFromPoint`, test the overlay fallback and the size threshold).

**Should**

7. MGR-1 capability layer + async config (only if a target manager needs it).
8. SEC-3 `http://` warning.
9. UX-3 "open `<server>/settings/api-keys`" link in the settings panel.
10. UX-2 feedback for "forget saved images".
11. LOGIC-1/LOGIC-2 pointer/menu edge cases; UX-1 focus and announcement.
12. TEST-3 cross-manager smoke checklist; TEST-2 cache prune test.

**Nice**

13. DES-1: derive runtime host matching from `pageMatches` + includes in the
    registry, dropping `matchesHost` from the plugin contract.
14. Image dimensions probe, multi-list save, i18n.

---

## 13. Verification

```sh
npm install
npm run verify   # oxlint, oxfmt --check, node --test, build --check
npm run build    # regenerate karakeep-image-saver.user.js
```

Manual smoke matrix (TEST-3): manager × browser × {save, already-saved, list
menu, bad key, old server if available}.

---

## 14. Decisions & Remaining Open Items

1. **Supported managers (decided):** Violentmonkey and Tampermonkey only; sync
   `GM_*` APIs are kept and missing grants fail closed explicitly.
2. **Licence (decided):** `AGPL-3.0-or-later` (matching upstream Karakeep),
   added as `LICENSE`.
3. **Canonical install / update URL (implemented):** `@homepageURL`, `@supportURL`,
   `@updateURL`, and `@downloadURL` are wired in `build.mjs` (currently tracking
   `main`; can move to tagged release assets with `sha256sum` checksums as
   public adoption grows).

---

## 15. Handoff notes

Layout:

```text
src/core/     index.js config.js storage.js saved.js naming.js
              http.js karakeep.js save.js ui.js
src/plugins/  pinterest.js index.js   (registry drives @match)
src/plugin-api.js                     (contract + required fields)
test/                                 (34 tests, node --test)
build.mjs                             (esbuild bundle + header, --check)
karakeep-image-saver.user.js          (generated, committed)
README.md                             (user + dev docs)
archive/                              (old extension work, gitignored)
```

Conventions to keep: no new dependencies (esbuild/oxlint/oxfmt only), plugins
never touch storage or the network, every behaviour change bumps `@version`,
and `npm run verify` must stay green before a release.