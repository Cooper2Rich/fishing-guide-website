# Public website review release

The separate public review entry serves the accepted informational website with honest **Public preview** wording, approved photos and attribution, phone contact, unavailable current rates, closed seasonal requests and empty approved story/merchandise collections. Online intake, messages, purchases, identity, customer/staff records and payment functions remain unavailable. Original US-028 and US-029 transactional launch gates remain open.

`src/public-review.ts` exports only `fetch`. It permits GET/HEAD for the explicit public page map, 12 approved static files and known public-only legacy redirects. Other methods return 405; private, authentication, customer and unlisted asset paths return 404. Query flags never publish demo stories. All responses retain security/no-store/noindex headers, with scripts, connections and forms disabled by CSP. There are no D1, R2, provider, secret, environment activation or scheduled bindings.

## Remote preparation and verification

Run only in the authorized remote repository:

```sh
npm --prefix production run public-review:build
npm --prefix production run public-review:dev
npm --prefix production run check
```

The separate local preview uses loopback port 8788, leaving the existing private port 8787 untouched. The exact mandatory check builds both the existing offline Worker and the public release. The build validates the exact package file list, routes and Direct Upload limits, then emits:

- `production/dist/tyson-public-review.zip`: 15 files at ZIP root, with `_worker.js`, `_routes.json`, a matching home fallback and the 12 allowlisted assets. No source maps, configuration, private scripts, secrets or evidence are packaged.
- `production/dist/public-review-release-manifest.json`: per-file SHA-256/bytes, ZIP SHA-256/bytes and the public path map.
- `production/dist/public-review-worker/`: portable offline Worker build; `wrangler.public-review.jsonc` scopes a separate Worker to the approved business account if CLI deployment is used later.

## Authorized public publication

Parent handles authenticated Cloudflare Pages Direct Upload into the separate business-owned `tyson-public-review` project. Upload only the finished ZIP; choose the free plan. Advanced-mode `_worker.js` handles every path (`_routes.json` includes `/*`, excludes nothing) and obtains approved static bytes through `env.ASSETS.fetch`. No new credentials or bindings are required. This does not replace the existing `tyson-admin-setup` Worker or alter its domain/calendar routes.

Verify the new HTTPS `pages.dev` URL, all page/asset statuses and hashes, phone links, public wording, keyboard/mobile navigation, and refusal of private/mutation routes before considering any separate domain mapping. Record the actual deployment/revision and remaining original gates in Ralph evidence; preparation alone is not successful publication. Existing private preview, Java, `.data`, current D1/R2 and all business providers remain untouched.

Rollback before any domain change is removal of the new Pages deployment/project only. If a later domain mapping is authorized, first capture its exact prior state and restore that mapping before removing this service. Do not reset, delete or restore any existing business records or services as part of this informational release.
