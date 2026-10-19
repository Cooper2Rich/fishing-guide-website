# Production website implementation

This TypeScript Cloudflare Worker is a separate local preview of the approved
[production PRD](../docs/PRODUCTION-WEBSITE-PRD.md). The foundation currently serves
JSON liveness, safe errors and static assets. Public pages, durable business
workflows and provider adapters are later work. A healthy response means the
preview process is running; it does not claim database or provider readiness.

## Local commands

Use Node 24 and npm 11. From the repository root in PowerShell:

```powershell
npm --prefix production ci
npm --prefix production run dev
```

Open `http://127.0.0.1:8787/api/health`; `/robots.txt` exercises the static binding.
Other routes return a JSON 404 with the phone fallback. Stop with Ctrl+C.
Installation needs npm registry access once. After installation, development,
tests and the build need no cloud credentials, login or remote resources.
The dev wrapper fixes `--local`, `--env preview`, loopback, port 8787 and local
persistence; extra arguments are rejected. Do not use remote development.

```powershell
npm --prefix production run typecheck
npm --prefix production run lint
npm --prefix production test
npm --prefix production run build
npm --prefix production run check
```

`check` runs all four gates in order. Tests use Node's native TypeScript support
and test runner. `build` runs Wrangler with `--dry-run` and writes the bundle to
ignored `production/dist/`; it does not upload or deploy. Wrangler telemetry is
disabled, and local Request.cf metadata uses Miniflare's built-in fallback
instead of fetching Cloudflare metadata. There is deliberately no deployment script.

## Bindings and private local state

`wrangler.jsonc` is the binding source of truth:

| Environment | Data and assets | Provider behavior |
| --- | --- | --- |
| Default/unconfigured | No database or bucket | Returns 503 |
| `preview` | Local D1 `DB`, local R2 `MEDIA`, static `ASSETS` | All providers and sender unavailable |
| `live` | No database, bucket, domain, account or credentials configured | Returns 503 |

Preview D1 has a dummy all-zero UUID ending in `1`, not a real resource ID. The
preview bucket name is a local identifier. Both bindings explicitly set
`remote: false`. Local data stays in ignored `production/.wrangler/state/`,
separate from the Java demo's `.data/`. Schemas/migrations arrive in a later story.
`public/` is exclusively public static content: never place uploads, private
records, environment files or backup copies there. The Worker runs before assets
so security headers and preview isolation apply to every response.

All foundation responses are private/no-store with anti-sniffing, framing,
referrer and indexing protection. HTTPS receives HSTS. Exceptions return a
generic message and do not log private URLs, contacts, tokens or error details.
No analytics, outbound provider requests or sender is implemented.

## Environment placeholders and launch boundary

Non-secret switches are `APP_ENV=preview` and `PROVIDER_MODE=disabled` in the
preview config. Missing or unexpected values fail closed. Copy
`.dev.vars.example` to ignored `.dev.vars` only when a later story needs local
sandbox credentials; no copy or values are needed now. Its empty placeholders
cover Google client/administrator subjects, Stripe secret/webhook key, Resend
key/sender, Square token and Printful token. They are future names, are not
consumed by this scaffold, and do not activate anything. Keep any real values
out of source control and public assets; future deployed credentials must use
Worker secret bindings. Never reuse live customer data or live credentials in
preview, or send real customer mail from preview.

The `live` environment intentionally has no storage/provider setup. Changing a
switch or adding a key cannot activate it. Live adapters must later enforce
separate provider modes/data/sender and the relevant P-029 gates: approved domain
and sender, both actual Google identities with recovery/2FA, scoped business
provider accounts, approved policy/content/merchandise, measured free-plan
budgets, restore/reconciliation proof, migration inventory and explicit owner
launch sign-off. No account creation, purchases, live mail/payments/supplier
orders, deployment or public cutover is part of these local commands.

## Demo preservation and future migration

The Java demo, design/source PRDs and `.data/` stay independent. No data has been
inventoried, copied, migrated or imported by this foundation. Before a future
approved migration or demo shutdown, privately inventory/back up `.data/` and
capture needed in-memory inquiries. Import only owner-approved content and keep
unpaid demo orders historical. The detailed inventory/restore exercise belongs
to the migration and launch gates.

For a future cutover, retain the previous deployment and its routing so it can
be restored while new production writes are paused and reconciled. Roll back
routing/application code without deleting or replacing the production D1/R2
data; preserve new records for reconciliation. This is the required boundary,
not a claim that a production deployment or recovery procedure already exists.
The existing root `run.ps1` continues to run the local Java demo independently.

Configuration references: [Wrangler configuration](https://developers.cloudflare.com/workers/wrangler/configuration/),
[local binding modes](https://developers.cloudflare.com/workers/local-development/bindings-per-env/),
[static asset binding](https://developers.cloudflare.com/workers/static-assets/binding/).
