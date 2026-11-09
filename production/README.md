# Production website implementation

For the October 19 business-account setup and restricted administrator deployment,
see [ADMIN-SETUP.md](ADMIN-SETUP.md). The local preview and production launch gates
below remain separate from that account setup.

This TypeScript Cloudflare Worker is a separate local preview of the approved
[production PRD](../docs/PRODUCTION-WEBSITE-PRD.md). The foundation currently serves
JSON liveness, safe errors and static assets, plus service/quote rules and a
versioned storage/repository layer, transactional outbox and conservative capacity
primitives. The public page map now preserves the demo’s visual baseline, real
photographs and attribution, with server-rendered service information and native
FAQ disclosures. Fishing/electronics intake now stores private requests, immutable
estimates and Tyson-only alert intent atomically; approval and provider adapters
are later work. Administrator Google verification and secure sessions are implemented,
with activation disabled until approved account setup. A healthy response means the
preview process is running; it does not claim database or provider readiness.

## Local commands

Use Node 24 and npm 11. From the repository root in PowerShell:

```powershell
npm --prefix production ci
npm --prefix production run dev
```

Open `http://127.0.0.1:8787/` for the website or `/api/health` for liveness;
`/robots.txt` exercises the static binding. Unknown routes return a JSON 404
with the phone fallback. Stop with Ctrl+C.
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

The seven direct navigation tabs lead to all public pages, including lake detail,
bass, seasonal, story and electronics paths. Old crappie links redirect to Seasonal
Trips; old demo commerce URLs lead to the empty merchandise showcase. Local cart,
checkout and editing behavior is retired. `/photo-credits` leads to the footer’s
attribution disclosure; `/photo-sources.json` retains the complete source metadata.
The copied logo and photographs are byte-identical to the supplied assets.

The testimonials page renders approved published stories; an empty collection
intentionally shows a useful fallback. Both administrators can edit private
one-photo drafts and publication state in the protected Testimonials area. See
[TESTIMONIALS.md](TESTIMONIALS.md) for upload limits, capacity IDs and recovery.
The original two
representative slides are available at `/testimonials?demo=1` only in preview,
each explicitly labeled as a demo, with next/previous/count/pause controls and a
five-second interval. Reduced-motion preference starts playback paused and
disables CSS animation. Both slides remain horizontally readable without script.
Substantive public content and native request forms work without JavaScript;
the gallery enhancement is optional.
Public pages explain the request → Tyson approval → $75 deposit → confirmed
reservation sequence. Local intake requires explicit offline setup below;
payments and message delivery remain unavailable. Seasonal requests remain call-only until Tyson
configures windows and equipment. Biography, portrait, real stories and actual
merchandise remain unpublished until supplied and approved. License/access text
links to official TPWD sources and remains review-gated before public launch.

## Bindings and private local state

### Offline request exercise

Run `npm --prefix production run intake:local`, then restart `npm --prefix production run dev`
if the key file was just created. Setup applies only local migrations, generates
a random ignored `.dev.vars.preview` intake HMAC key and refreshes explicitly
local counted envelopes for five minutes. These are synthetic offline allowances,
not measured provider/account capacity. Renewal preserves all prior consumed usage
and reservations, even across daily/monthly window changes; it never forgives
unknown costs. Run setup again after freshness expires. Missing/stale/capped
capacity gives a phone fallback without accepting new work. The live environment
has no intake key or storage and remains unavailable.

The half-day/full-day/electronics forms validate and preserve corrections on the
server. Update estimate performs a round trip without submitting; changed rates
or service selection require an explicit revised-breakdown review. The write
transaction repeats the current-price check, reserves bounded request/D1/storage/
CPU/mail costs, charges abuse quota, stores the request/immutable quote/private
receipt and queues only Tyson's staff-alert intent. A late failure rolls back all
of it. No calendar hold, customer email, payment or provider dispatch is created.
Accepted intent replay reads the original receipt before validation/capacity and
never overwrites the quote or spends a second quota/mail intent.

`/lakes/other-texas` provides the shorter recommendation form with all 41 approved
waters and an Other lake/town field. It uses the same signed browser intents,
bounded body, quota and atomic capacity/outbox boundary, but saves no quote or hold.
Its distinct `/recommendation-received` receipt retains the original water and
offers phone follow-up only. Name/email are required; phone and notes are optional.
The internal conversion draft requires validated booking details/callback and a
server quote, preserves the original recommendation link/water and awaits Tyson's
feasibility, final-quote and slot approval. A nonstandard water must remain an
explicit discussion selection rather than silently becoming another destination.
There is no conversion/checkout public endpoint or staff approval UI yet.

The random browser cookie is HttpOnly, SameSite=Strict and Secure under HTTPS.
Signed two-hour form intents bind that browser and form path. POSTs require an
exact same-origin Origin, trusted connection IP, bounded URL-encoded body and
unambiguous fields. Receipts require a browser-derived HMAC access digest plus
the opaque reference and expire after 24 hours; contact/notes never appear there.
Default responses retain `Referrer-Policy: no-referrer`. Only public intake HTML
uses `same-origin`, because Chromium otherwise sends `Origin: null` for native
no-cors POST forms. External referrers stay suppressed. Never relax private link
pages' policy as a shortcut for future authenticated forms.

For disposable browser fault checks only, `node production/test/booking-browser-fixture.ts`
starts `http://localhost:8788/book-a-trip/half-day` with an isolated in-memory
database. `/__fixture/status` provides synthetic rate/write/replay controls.
This harness is outside the Worker source/bundle, sends no mail and reads no
preview/customer database. Use `localhost` here and `127.0.0.1:8787` for Wrangler
to isolate cookies by host. Stop it with Ctrl+C.

`wrangler.jsonc` is the binding source of truth:

| Environment | Data and assets | Provider behavior |
| --- | --- | --- |
| Default/unconfigured | No database or bucket | Returns 503 |
| `preview` | Local D1 `DB`, local R2 `MEDIA`, static `ASSETS` | All providers and sender unavailable |
| `live` | No database, bucket, domain, account or credentials configured | Returns 503 |

Preview D1 has a dummy all-zero UUID ending in `1`, not a real resource ID. The
preview bucket name is a local identifier. Both bindings explicitly set
`remote: false`. Local data stays in ignored `production/.wrangler/state/`,
separate from the Java demo's `.data/`. Apply the local schema as described below.
`public/` is exclusively public static content: never place uploads, private
records, environment files or backup copies there. The Worker runs before assets
so security headers and preview isolation apply to every response.

All foundation responses are private/no-store with anti-sniffing, framing,
referrer and indexing protection. HTTPS receives HSTS. Exceptions return a
generic message and do not log private URLs, contacts, tokens or error details.
No analytics, outbound provider requests or sender is implemented.

## Persistent records and local migrations

From the repository root, after `npm --prefix production ci`:

```powershell
npm --prefix production run db:status
npm --prefix production run db:migrate
npm --prefix production run db:migrate
npm --prefix production run check
```

`db:status` lists pending versions. `db:migrate` applies ordered `migrations/*.sql`
to the preview binding `DB` under ignored `.wrangler/state/`. The second invocation
reports no pending migrations: Wrangler's `d1_migrations` ledger applies each
version once. These wrappers pin `--local --env preview`, disable telemetry and
metadata fetching, and reject additional arguments. They cannot select a cloud
database. Do not run the raw SQL twice; do not change a migration after it has
been applied to shared data. Add a new ordered migration for subsequent changes.
The schema has no seeded identities, customers, provider records or demo imports.
No `.data/` file is opened by these commands or tests.

The automated fixtures use Node 24's native `node:sqlite` with foreign keys
enabled and a fresh in-memory database per test. They execute the same SQL and
prepared repository statements, covering actual constraints, immutable quotes,
stale compare-and-swap edits, archive independence, operation/provider dedupe,
calendar overlap protection, keyset pagination and its query plan. They never
connect to D1 cloud, providers, or the local preview's persisted records.

`src/storage/records.ts` defines the core database row types. `repositories.ts`
provides typed, prepared `insert`/primary-key `get` for each table, an intent lookup,
immutable domain quote/price persistence, version-checked archive/follow-up edits,
and bounded request/quote pages. A page takes 1–100 records (default 25), reads at
most one additional row for the next cursor and uses indexed `(created_at, id)`
keysets rather than offsets. Its cursor is the last returned timestamp/id. The
archive filter has its own index. Exact email lookup and operation/due-work
indexes support later scoped search and workflow repositories; no unbounded
customer list or public-page scan is provided.

All times ending in `_at` are integer **UTC epoch milliseconds**, constrained to
the supported calendar range. Display conversion to America/Chicago belongs to
the application. Integer USD cents, positive versions, allowed states, JSON
shape, foreign keys and unique operation/provider references are enforced in the
schema. Quotes keep the complete domain snapshot as well as checked monetary
columns; price/quote updates and direct quote-history deletion are rejected.
New quotes use a new revision. Reviewed deletion drains eligible linked history
in bounded stages; financial/calendar admission guards prevent casual deletion.
An original recommendation link cannot be edited, but deleting that eligible
recommendation may clear the FK without deleting its converted booking. The
reviewed deletion workflow retains the non-sensitive deletion/audit marker.

The approval's immutable `booking_deadline_at` is distinct from a checkout
generation's `native_expires_at`; a shorter session cannot rewrite the original
deadline. Full-record access has its own 24-hour bound, payment-only access has
its own expiry/revocation, and sessions have an eight-hour database ceiling.
Access/session/CSRF fields accept lowercase SHA-256 hex digests, never plaintext
bearer tokens. Hash generation, idle checks, link authorization, permission checks
and provider verification belong to the later access/workflow services. No card
data columns, password columns or raw webhook payload storage exist.

Storage ownership and boundaries:

| Records | Owner and invariant |
| --- | --- |
| `administrators`, `sessions`, `private_access` | Identity/access services; verified stable subjects and scoped digests only. No identity is provisioned by migration. |
| `inquiries` | Intake/workspace services; recommendations share the durable reference/contact envelope, conversions link to their original, archive/version stays separate from business state. |
| `price_versions`, `quotes` | Pricing service; append immutable request/approval revisions, preserving exact rates and gear/service selection in snapshots. |
| `approvals`, `calendar_allocations` | Tyson approval/calendar service; approval snapshots require an enabled Tyson identity. Active half-open intervals cannot overlap, including archived bookings. Explicitly release expired holds before allocating again. |
| `checkout_attempts`, `payments`, `refunds`, `credits`, `change_requests` | Booking/payment services; separate provider/session generations, independent financial and review states, original receipt and transfer links. |
| `content`, `assets` | Content service and private R2; permissions, preview/live visibility, source/credit and photo metadata. Retained backup references protect photos. |
| `square_cache` | Square adapter; expendable featured public references with 15-minute fresh/30-minute stale limits. Square owns merchandise and orders. |
| `outbox`, `provider_events` | Delivery/reconciliation services; recipient/event dedupe, due-work indexes, finite retry metadata and visible exceptions. No sends occur here. |
| `audit_entries`, `deletion_markers` | Auditing/reviewed deletion services; actor/operation attribution and non-sensitive restore deletion replay. Never put contacts, credentials or tokens in audit details. |
| `usage_budgets`, `budget_reservations`, `submission_counters` | Capacity service; usage windows, backup headroom, operation reservations and short-lived hashed submission counters. |
| `backup_manifests`, `backup_asset_references` | Recovery service; version, timestamp, checksum, size, outcome, seven-day retention and retained photo references. R2 stores private snapshot objects. |

Repositories are internal persistence primitives, not authorized HTTP endpoints.
Workflow services must enforce actors, transitions, recent authentication and
transactional multi-record operations (D1 `batch`/conditional SQL), append audit
and outbox intent atomically, and interpret provider outcomes before success.
A failed insert propagates; a stale `editInquiry` returns false and leaves the
newer record intact. Do not serialize raw rows into public responses, exports or
logs: they include personal fields and secret digests. Use explicit selected-scope
export DTOs from record-export.ts. This layer does not activate
booking, authentication, payments, notifications, deletion or backups by itself.

## Transactional delivery and capacity primitives

Migration `0002_operations.sql` adds capacity accounting triggers and opaque
submission receipts (26 application tables in total). Existing usage measurements
gain `fresh_until_at=0`, so old/unknown measurements cannot authorize new work.
No usage, quotas, customer records or email are invented by this migration.

Create one `atomicDatabaseForD1(env.DB)` port per workflow. The port owns its
prepared statements and calls real D1 `batch`; mixing database connections is
rejected. Compose `SubmissionQuota.acceptStatement`,
`Capacity.reserveStatements`, the business/immutable quote statements and
`Outbox.enqueueStatement` in that **same atomic batch**. A cap or write failure
rolls back the receipt, both counters, all reservations and mail intent. Look up
`SubmissionQuota.accepted(intentHash)` first and return its original reference
on accepted retries. Preserve the same inquiry intent, reservation operation and
outbox event/recipient keys; never manufacture a new key after a lost response.
Business services still own validation, actor/recipient rules and workflow state.

`capacityStatus` exposes ready/warning/paused/unavailable and the callable
`Call Tyson at (903) 286-3878` fallback. SQL checks the policy again atomically;
an advisory read cannot authorize a write. Request/D1 read/write usage warns at
50% and pauses projected new work at 75%. D1 storage warns at 150,000,000 bytes
and pauses new growth at 200,000,000. Resend uses separate daily and monthly
budgets: 50/75 daily and 50%/75% monthly (maximum initial free limits 100/day,
3,000/month). Every operation's worst-case plan must include its SQL overhead,
provider retries and future confirmation/expiry messages for open holds. Existing
reservations keep those future messages protected. Staff alerts also cost email.

R2 admission includes measured account storage, active upload reservations and
positive backup headroom, keeps total storage strictly below 6,000,000,000 bytes,
caps published/private website assets plus upload reservations at 2,000,000,000,
and caps Class A at 100/day. Media reservations declare `mediaUnits` as part of
their total storage units; finalize the asset and settle its reservation in one
batch. Backup operations use the protected headroom. Byte units are decimal
MB/GB. R2 read budgets remain explicit operation costs; testimonial media uses
at most one ordinary R2 read and reserves recovery reads separately.

Measurements must cover the account, including preview/other use; provider
counters outside this app cannot be constrained by app counters. A fresh snapshot
lasts at most five minutes and only within its budget window. Missing, stale,
unknown or explicitly paused measurements refuse the affected work. Existing
booking/recovery operations may use the capacity protected from new work, still
subject to known hard limits. `measurementStatement` provides version-checked
refresh/re-enable without erasing reservations; a concurrent settlement forces a
new observation. No paid overage or automatic history deletion is performed.
`finishStatement` settles or releases exactly once; concurrent finishes cannot
subtract twice. Expired reservations are listed in bounded pages and require
reconciliation before explicit release, because a provider may already have used
their allowance. These primitives do not silently release unknown outcomes.

`SubmissionQuota` limits distinct accepted intents to 10 per IP/UTC hour and 50
per site/UTC day. `privateIpHourDigest` uses a server-only 256-bit HMAC key plus
the hour, so no raw IP or stable cross-hour IP digest is stored. Use only the
trusted Cloudflare connection IP, never a browser field. A one-minute maintenance
pass should run its bounded cleanup statements: erase expired IP digests and
counters while retaining contact-free accepted receipt identity. Accepted retries
remain free even after cleanup. No cleanup deletes business history.

`Outbox` deduplicates event/recipient intent across template changes, uses CAS
leases, and distinguishes sent/delivered/bounced/failed. `dispatchMail` defaults
to an unavailable transport that never calls an API; a future configured adapter
must resolve only the permitted recipient, reserve both email windows, and
revalidate booking/deadline state before **every** dispatch. Obsolete messages
are suppressed. Transient retries wait 1, 5, 15, 60 minutes, then hourly, never
past the original 24-hour window. Calls have a 10-second timeout/abort and use
the canonical persisted message ID as the provider idempotency key after lease
recovery. Permanent/bounced/exhausted messages remain in bounded exception
queries; a successful API response is only sent, never delivered. Provider-event
recovery similarly retains unresolved financial exceptions after its retry window.
Mail failure never changes payment or booking state.

The future one-minute reconciliation/workspace services consume due/expired
pages and warning/exception states; this story adds no scheduler or public UI.
Tests run exact SQL in native SQLite, including independent worker-thread
connections released at one barrier, and in an isolated local D1 runtime with
`persist:false`/`remoteBindings:false`. They prove races, rollback, thresholds,
privacy cleanup and unavailable delivery without mail or live provider APIs.

## Environment placeholders and launch boundary

Non-secret switches are `APP_ENV=preview` and `PROVIDER_MODE=disabled` in the
preview config. Missing or unexpected values fail closed. Copy
`.dev.vars.example` to ignored `.dev.vars` only when a later story needs local
sandbox credentials; no copy or values are needed now. Its empty placeholders
cover Google client/administrator subjects, Stripe secret/webhook key, Resend
key/sender, Square token and Printful token. Google names are consumed only behind
the explicit authentication gate described below; other provider names remain future
placeholders and do not activate anything. Keep any real values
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

## Administrator authentication boundary

`/guide` and `/guide/login` return a safe unavailable page unless all of these
server-owned prerequisites exist: `GOOGLE_AUTH_ENABLED=true`, the web OAuth
`GOOGLE_CLIENT_ID`, distinct stable `GOOGLE_TYSON_SUBJECT` and
`GOOGLE_COOPER_SUBJECT`, and two enabled, pre-provisioned `administrators` rows
matching those exact subjects and roles. The activation binding defaults to
`false` in every Wrangler environment. The live environment remains closed by
the existing environment gate. Merely adding identities or a client ID cannot
enable authentication. Health may say Google `configured` when activation and
bindings are present; this is liveness/configuration shape, never proof of database
provisioning, provider availability, account ownership, or launch readiness.

P-029 still requires owner-verified actual Tyson/Cooper accounts, separate recovery,
two-step/passkey setup, approved domain/origins and OAuth branding before activation.
No identities have been invented or provisioned. The application cannot register,
promote, or provision an administrator. Account/subject changes require reviewed
business-controlled recovery. No email/domain allowlist, shared password or test
identity is accepted by the Worker. The GIS popup flow uses a public client ID;
it needs no OAuth client secret in the browser or an application shared password.
Keep configured subjects in server bindings and actual credentials in secret bindings.

`staff-auth.ts` exports `requireAdmin`, `requireTyson`, and `requireRecent` for
every later private route and direct mutation. The guards validate current
configuration and provisioned roles on every call. Unsafe methods require the
submitted `csrf` value plus the matching HttpOnly cookie and durable hash, and
same-origin evidence. Ordinary same-origin Origin is accepted; an opaque
`Origin:null` is accepted only with browser-controlled `Sec-Fetch-Site:same-origin`
and the bound CSRF secret. Missing, unrelated, or cross-site origin evidence fails.
Each later endpoint must call its appropriate guard; hiding a UI control is insufficient.

Staff bearer and CSRF values are 256-bit random, stored only as SHA-256 hashes in
D1; cookies use `__Host-`, Secure, HttpOnly, SameSite=Strict and Path=/.
Sessions expire at eight hours absolute or 30 minutes idle, with atomic activity
checks; sensitive actions call `requireRecent` for the ten-minute verified sign-in
limit. A new successful sign-in rotates this browser's old session. Logout revokes
durably and records the actor even after Google activation/configuration is removed.
If storage is unavailable, an origin/CSRF-verified logout clears this browser's
cookies but explicitly reports that server revocation could not be confirmed.
Sign-in/out audit contains actor, action, operation ID and time, never credentials.
Recent sign-in is not evidence of per-session MFA; account two-step setup remains
an independently verified launch requirement.

Google credentials pass `jose@6.2.12` RS256 verification, fixed accepted issuers,
exact audience/authorized-party checks, expiry/issue-time checks and a single-use
ten-minute browser-bound nonce/CSRF challenge before an existing subject can select
a role. Key fetches use only Google's hardwired HTTPS JWKS endpoint: three-second
abort, 32 KiB/ten-key bounds, no redirects, one in-flight request, 30-second cooldown,
and provider Cache-Control age conservatively capped at one hour. Unknown signing
keys trigger a bounded refresh after cooldown; failures deny access. Tokens cannot
select a key URL. There is no tokeninfo call, live token fixture, public runtime
fault flag or client-supplied role.

Only a successfully configured fixed `/guide/login` response allows the documented
GIS script/style/frame/connect sources. It sends origin-compatible referrer policy
(`strict-origin-when-cross-origin` on HTTPS, origin-only on HTTP loopback), with no
private data or bearer token in its URL. Workspace, callback, logout, expired
redirect and unavailable responses retain no-referrer/no-store. Google script
loading and actual account sign-in remain owner-operated provider setup checks;
offline browser fixtures prove application handling, not Google activation.

Offline verification: `npm --prefix production run check` includes generated RSA
tokens and controlled JWKS fetches, real SQLite and isolated D1 challenge/session
transactions. For disposable browser QA only, run
`node production/test/staff-browser-fixture.ts` and open
`http://localhost:8788/guide/login`. This test-only server replaces the GIS button
with signed synthetic credentials; the real server token verification, nonce,
CSRF, role and persistence pipeline still runs with local public keys. It is never
imported into the Worker and cannot select a production identity. Stop the fixture
after QA. No test contacts Google, provisions accounts, or uses a provider credential.

References reviewed 2026-10-19: [Google token verification](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token),
[GIS setup, CSP and origin policy](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid),
[jose JWT verification](https://github.com/panva/jose/blob/main/docs/jwt/verify/functions/jwtVerify.md).

### Requests and retained history

Both approved administrators enter `/guide/requests` after sign-in. Requests and
`/guide/history` have native, script-free search, kind and active/archived/all
filters. Search matches a name, email or reference prefix (no wildcard query).
Pages use a creation-time/id keyset and return at most 25 records. Quote history
also uses 25-record keyset pages; linked conversions return at most 26 links.
Contact, original customer notes, readable submitted arrangements, original quote
breakdowns and staff follow-up are visible on protected detail pages.

Migration `0005_workspace.sql` adds expression indexes for prefix search. Each
search branch returns at most 26 rows; merging at most six branches bounds the
application result to 156 rows before deduplication. SQLite may examine/sort more
matching rows to apply chronology and kind filters. These response bounds are not
an assertion of a fixed D1 read cost; operational usage measurement and circuit
controls remain part of Service status (US-025). Empty queries use the existing
inbox index. No OFFSET, user SQL identifier or interpolated search text is used.

Follow-up and archive/unarchive are separate optimistic edits. Every successful
edit records the approved actor, opaque operation key and payload fingerprint in
an atomic D1 batch with its version comparison. Identical retries cannot apply a
second edit or audit. Stale values remain in the form with the current values and
a reload/review instruction. Archive/unarchive update only `archived` and
`version`, plus audit: they cannot change business/payment state, calendar
allocations, quotes, notes, source linkage or messages. There is no approval,
confirmation, export or deletion action in this story.

Testimonials and Service status are protected navigation
pages that clearly show their tools are forthcoming. History/Exports currently
provides retained history and selected exports under US-023. Optional owner-set
`SQUARE_DASHBOARD_URL`, `PRINTFUL_DASHBOARD_URL` and `STRIPE_DASHBOARD_URL` show
read-only dashboard links only when a valid HTTPS URL without embedded credentials
is configured. No dashboard URL is guessed and no provider API is called.

The disposable RSA browser fixture includes synthetic requests, a linked
recommendation, immutable quotes, a calendar reservation, payment and outbox row.
It runs entirely on port 8788 in memory; it never enables staff access in the
Worker. Tests cover exact SQL/index plans, all route guards, escaped corrections,
D1 CAS races, late audit-failure rollback and unchanged related records.

### Current trip prices

Both administrators can edit all six base service rates and the two fishing
party additions at `/guide/prices`. Native forms accept USD with at most two
decimal places, convert digits to integer cents without rounding, and validate
every service total against the fixed $75 deposit. Stale or failed saves preserve
the draft and require reload/review; they never report an unverified success.

Migration `0006_current_prices.sql` backfills one current pointer from existing
versions. An empty migrated database uses the approved starting schedule. Price
edits atomically append an immutable version, compare and replace that pointer,
and audit the actor and payload-bound operation key. An identical retry does not
create a second version or audit. Timestamps never select the current schedule
after migration. Request acceptance checks the same pointer inside its atomic
batch, so a concurrent rate change requires explicit customer estimate review.
Historical request/approval quotes, paid reservations and references are retained.

Public rate cards, per-service party totals and new request estimates read the
current schedule. A price-storage outage hides unverified rates and keeps static
information and the phone fallback readable; affected form drafts are retained.
Assets and public pages without prices do not query D1 for rates. The disposable
RSA browser fixture exercises these paths with synthetic identities and records;
it does not grant access to the Worker or activate any provider.

### Calendar intervals and unavailability

Both administrators use `/guide/calendar` to browse a bounded 1–31-day range,
open interval details and create/edit/release travel, preparation, time-off and
buffer blocks. Each form requires the actual start and end in America/Chicago.
The server stores UTC milliseconds; spring clock gaps are rejected and repeated
fall times require an explicit CDT/CST offset. There are no preset trip hours.
Intervals include their start and exclude their end; buffers occupy their own
interval. Released blocks retain their history and cannot be edited back active.

Migration `0007_calendar_blocks.sql` adds bounded block metadata to allocations.
Version comparisons, operation fingerprints and actor audit share the atomic D1
write. Existing overlap triggers serialize competing blocks, short provisional
locks (at most five minutes), unpaid holds and confirmed/manual reservations.
Archive remains independent of capacity. Requested inquiries reserve no time.
Elapsed active holds/locks remain protected until provider reconciliation; the
calendar reports this recovery requirement and never guesses a payment outcome.

`allocateBookingInterval` is an internal capacity seam for later approval and
phone-booking workflows. It requires an enabled Tyson identity and exact persisted
approval times/deadline for a hold/reservation. It does not change business or
payment state. This screen provides no booking-confirmation bypass: new and
replacement slots remain Tyson-only through their future complete workflows.
All calendar routes use the existing administrator, Origin and session-bound CSRF
guards; native forms need no JavaScript. Isolated D1 tests cover concurrent writes,
adjacency, buffers, archive/manual protection, unknown expired outcomes and DST.

### Seasonal readiness

`/guide/services` provides three bounded service/lake configurations: crappie on
Lake Athens and Cedar Creek (half/full day), and Cedar Creek White Bass / Hybrids
(half day). Both approved administrators can view; only Tyson can save. Each open
service requires inclusive actual dates and approach/equipment details. The empty
migration pointer is closed. No real seasonal windows are seeded. Future windows
allow requests for eligible future dates; expired, closed or unreadable readiness
stays call-only. No hours are inferred.

Migration `0008_service_readiness.sql` stores immutable versions and a current
pointer. Tyson's actor, permission, from/to version and operation fingerprint are
audited in the same CAS batch. Stale edits and storage failures preserve drafts.
Public seasonal cards and native forms use the current policy and exact species
rates. Customer estimate signatures bind seasonal version and selected date;
changes require explicit review. Acceptance repeats current policy and guards the
pointer in the same transaction as quota, inquiry, quote and outbox. Original
seasonal details are retained and readable in protected request detail. Storage
reservations include the actual serialized UTF-8 seasonal snapshot, JSON escapes
and row overhead in addition to the base intake envelope.

`currentServicePolicy` and `readinessContext` are the service eligibility seam for
future approval work: pass current Chicago date and trip date, then guard the
returned version in the eventual approval transaction. This story enables no
approval or payment action. Synthetic dates/details exist only in offline tests
and the disposable cryptographic browser fixture.

## Scoped customer access (US-012)

Migration `0009_customer_access.sql` adds issuance metadata and customer sessions.
Both administrators have reissue/revoke controls on previously approved trip
records. Requested/preparing-approval records, including drafts with an approval
row, cannot issue customer access. Full-record links expire 24 elapsed hours
after issuance; cancelled/expired previously approved records remain eligible for
full-record reissue. Payment links require the latest online approval, an unpaid
awaiting-deposit record and its original unelapsed deadline (at most 72 hours).
Successful deposit, cancellation, expiry, explicit revocation, a new approval or
same-scope reissue invalidates payment access on every request. Reissue changes
only access/audit records; it never changes approvals, quotes, calendar, checkout
attempts or business state. No customer email, provider checkout or approval is
implemented here. Expired provider attempts remain expired.

Set `CUSTOMER_ACCESS_SECRET` to an independent cryptographically generated
32-byte hex secret in an ignored local `.dev.vars.preview` or a Worker secret
binding. Never use the example's empty value, reuse the intake secret, pass a key
through a browser, or print a key. Missing configuration fails closed. The
offline browser fixture supplies its own synthetic key only in process memory;
it neither provisions real identities nor alters the main local database.

Capabilities are 256-bit HMAC-SHA-256 PRF outputs over an independent random
256-bit nonce plus immutable issuance ID, record, scope, approval and lifetimes.
Only SHA-256 bearer digests enter `private_access`. `customer_link_issuances`
stores the random **non-bearer** nonce and binding metadata; nonce disclosure
alone cannot recover a bearer without the separate 256-bit server secret.
Neither plaintext nor encrypted bearers/URLs are persisted. Keep that secret in
separate access-controlled secret storage, outside D1/R2/database backups and
exports. Treat issuance metadata as private; it must not enter public exports.
Before rotating/recovering a key, revoke existing customer capabilities/sessions
explicitly; do not assume changing the key alone revokes a previously issued
bearer. Losing the key prevents reconstruction; use explicit revocation/reissue.

`customerIssueStatements` is the internal future approval transaction seam:
append its guarded statements after the approval/quote/business writes and before
the initial outbox intent, in one atomic batch after successful initial provider
provisioning. It has no public issuance endpoint. Store only opaque issuance IDs
in `Outbox.enqueueStatement` payloads. Future mail rendering uses
`reconstructCustomerLink` in process memory, with the original outbox/provider
idempotency key; unchanged issuance metadata reconstructs an identical link and
email body after a lost send response. Revalidate **both** full/payment issuance
IDs before each initial-mail retry and suppress the entire obsolete initial
email if either is expired/revoked or the booking is no longer awaiting deposit.
Never replace an issuance during a send retry. Reissue operations bind the exact
actor/record/scope/action; replay cannot revoke a later issuance. The write batch
rechecks administrator enablement and current approved eligibility.

Email links use `/private/full/<id>#<capability>` and a separate
`/private/payment/<id>#<capability>`. Fragments never reach HTTP servers, access
logs or Referer. The same-origin script scrubs browser history before posting
the capability in a bounded form body, then redirects to the clean path. Without
JavaScript the substantive entry page provides an explicit private-link paste
form. Tokens in query strings are never accepted or reflected. All private HTML,
errors and redirects receive no-store, noindex and no-referrer headers. Application
errors do not log requests/exceptions. Before launch, disable edge/proxy/WAF/APM
request/response body capture and cookie logging on `/private/*` and the protected
admin link-result routes; never add analytics, session replay, URL/body tracing
or mail-body logging to these routes. Token scrubbing is not permission to record
POST bodies. Scrub query strings on these paths in any future observability
pipeline, including invalid client-supplied query tokens.

Secure HttpOnly SameSite=Lax cookies have separate full/payment names and narrow
scope paths; Lax supports normal top-level navigation from an email client.
Cookies contain only random 256-bit session material, never record/contact data.
Sessions store hashes, bind a capability and expire no later than it, with an
additional 24-hour session ceiling. Every read checks the capability's current
revocation and business eligibility. At most five session rows are retained per
capability; exchanges rotate older rows and clean at most 100 expired/revoked rows.
Unsafe exchange/close/admin actions require verified same-origin evidence;
session close and administrator actions additionally require bound CSRF tokens.
GET/HEAD never issue/revoke capability/session access or change booking state.
Payment HTML uses a strict approved-selection/money/time allowlist; full HTML
adds only the customer's own contact/original submission. Staff follow-up,
internal approval arrangements, audits, identities and provider details are never
serialized to guest pages. Invalid, mismatched, revoked and expired access share
the same safe next-step response without disclosing record existence.

Verification: `node --test test/customer-access.test.ts test/customer-d1.test.ts`
from `production/`; then `npm --prefix production run check` from the repo root.
The D1 test uses `persist:false`, `remoteBindings:false`, `envFiles:[]`, all
migrations, synthetic records and no provider calls. For browser verification,
run `node production/test/staff-browser-fixture.ts` on disposable port 8788,
sign in using the existing offline RSA/nonce verifier, and use the real protected
record controls. `/__fixture/customer-expire-full` and
`/__fixture/customer-expire-payment` advance only this disposable fixture's clock;
they are never part of the Worker bundle or runtime configuration.

## Stripe server boundary (US-013)

`stripe.ts` provides fixed-host, server-only Checkout/session, expire, full-deposit
refund and refund-query adapters. API and webhook endpoint version is pinned to
`2026-09-30.endive`. Requests have a 10-second hard timeout, abort stalled body
reads, reject redirects, cap response/event bodies at 64 KiB and redact provider
errors. Checkout uses one inline 7500-cent USD item, a card-only eligible-method filter
(`allowed_payment_method_types[0]=card`, including Stripe-supported immediate card wallets).
Link is explicitly hidden (`wallet_options[link][display]=never`) because it can
offer bank or deferred funding despite a card-only method list; saving a payment
method for future use stays disabled by default, with no Customer, saved-method
options, or future-usage setup sent. The saved-method option requires a Customer
and is deliberately omitted for this guest deposit. Checkout also uses disabled recovery,
adaptive pricing, tax and promotions, and no reusable Payment Link or future
usage setup. Only opaque booking/approval/attempt/generation/environment metadata
is sent. Both return URLs are the canonical application-owned private payment
entry; returning from Stripe never confirms payment.

Default configuration remains disabled, including preview. A later authorized
sandbox setup must provide all of `STRIPE_SANDBOX_ENABLED=true`,
`STRIPE_SECRET_KEY` (an `sk_test_` secret key or `rk_test_` restricted key, with a
16–200 character alphanumeric suffix), `STRIPE_WEBHOOK_SECRET` (the exact
endpoint's signing secret), and `STRIPE_RETURN_ORIGIN` (an exact HTTPS origin).
Keep private configuration in the actual remote execution environment using
private bindings or its ignored `production/.dev.vars.preview`; do not copy
credentials into the laptop checkout. Keep `APP_ENV=preview` and
`PROVIDER_MODE=disabled`; the independent Stripe switch enables only this server
boundary. Missing/mixed/malformed configuration, `sk_live_`/`rk_live_` keys,
OAuth tokens and unrelated key prefixes cannot call Stripe. Live activation
is unavailable. Never put real keys in fixtures, source, browser code or logs.
No keys/accounts or provider calls are needed for the automated checks.

Restricted-key syntax support (US-028A) does not verify the key's actual sandbox
permissions, native webhook delivery or end-to-end payment behavior. Those
controlled provider checks, shortest-window feasibility and the other original
US-028 readiness gates remain required before final launch review.

Migration `0010_stripe_operations.sql` adds the immutable operation journal and
normalized event facts. `StripeOperations` persists a resource/kind operation
before dispatch. A unique target and CAS lease serialize callers; the original
body/idempotency key survives lost responses and process crashes. Due retries
use the existing finite backoff (1/5/15/60 minutes, then hourly). A previously
unknown create can recover the same cached result even after its native expiry;
it must then be retrieved/reconciled before any redirect or business action.
At or beyond 24 hours, automatic dispatch stops with `reconcile-required` because
Stripe can prune its idempotency cache. Never replace that key, alter parameters,
release a provisional interval or issue another payable generation to conceal
an unresolved operation. Reconcile the original provider identifiers and journal
first. The bounded `due`/`exceptions` queries are future scheduler/status seams.

Checkout provisioning reads an existing reserved attempt and original approval
deadline. Preflight accepts 30 minutes through 24 hours and integral provider
seconds without rounding the deadline up. Returned Stripe `created`/`expires_at`
must actually satisfy the native minimum/maximum and exact persisted expiry,
which cannot exceed the reviewed booking deadline. The owner approved a
31-minute business minimum on October 21, 2026 after native latency made an
exact 30-minute business window unsafe. This gives one minute above Stripe's
separate 30-minute native minimum; excessive latency still fails closed without
extending the reviewed deadline. Actual shortest-window and 72-hour renewal
proof remain US-028 requirements; fixtures are not provider proof.

`POST /api/stripe/webhook` authenticates exact raw-body HMAC and delivery timestamp
(five-minute tolerance) before JSON parsing/SQL. It rejects live events, foreign
Connect account/context and mismatched API versions. The endpoint must be
configured with the pinned version and a sandbox endpoint secret. Occurrence
and receipt times are separate. It records each event ID/hash once in the same
transaction as its normalized allowlisted fact; a repeated ID with changed
bytes is rejected. Supported checkout/refund events must match the persisted
booking/approval/generation/session/payment, USD and exact $75 before becoming
`received` facts. Database triggers recheck identity during the write batch.
Wrong/unknown facts become durable `failed` reconciliation exceptions; only
opaque unresolved identifiers are retained, never their raw payload. In
particular, an early event can arrive before a lost creation response has bound
its session: recover the original operation/key, retrieve that session, then
reconcile the event reference. Do not treat an unmatched fact as payment proof.

This intake does not confirm reservations, release holds, mutate financial state,
issue customer access or send mail. US-014/US-019 own those authorized atomic
workflows and must consume only currently matched verified facts, preserving
event/payment uniqueness and rechecking business/deadline state. Query a created
session to obtain its current URL in memory; the journal never stores raw Stripe
URLs, card/contact data or credentials. Refund operations require a succeeded
Stripe $75 USD **deposit**, and one full-refund operation per original payment.
Provider `pending` stays pending; refund policy/recent-auth checks belong to the
authorizing refund workflow. The current private page retains its visible
Call Tyson fallback; there is no public create/refund endpoint.

Verification: from the repo root run
`node --test production/test/stripe.test.ts production/test/stripe-d1.test.ts`,
then `npm --prefix production run check`. D1 fixtures use isolated ephemeral
databases and synthetic transports, exercising dispatch/event races, rollback,
unknown/refund recovery and empty/repeat migration tracking. They make no real
Stripe requests. Sources checked October 20, 2026 (the pinned API accepts the card-only
`allowed_payment_method_types` filter; the removed `payment_method_types` request
parameter is never sent):
[versioning](https://docs.stripe.com/api/versioning),
[Checkout create](https://docs.stripe.com/api/checkout/sessions/create),
[idempotency](https://docs.stripe.com/api/idempotent_requests),
[webhooks](https://docs.stripe.com/webhooks),
[refund create](https://docs.stripe.com/api/refunds/create).

## Tyson approval and provisional recovery

Tyson opens **Prepare final approval** on a requested trip, enters its actual
Chicago start/end, final eligible service, meeting/gear and explicit personal-gear
permission, then reviews the current quote and exact deposit deadline in Chicago
and UTC. The inclusive business window remains 31 minutes–72 elapsed hours and
strictly before the start. Cooper cannot invoke the approval route directly.
Invalid/stale forms preserve corrections and require a fresh revised review.

Migration `0011_approval_preparations.sql` stores an internal immutable recipe,
with an indexed unique checkout-attempt identity. The preparation transaction
reserves measured account-wide capacity, a conflict-free provisional interval
of at most five minutes, and the durable Stripe operation before dispatch. It
creates no approval quote/row, customer grant or customer email. Finalization
rechecks the actor, inquiry version, exact allocation and current price/readiness
versions atomically after verified initial provider provisioning. Only that batch
creates the approval quote, fixed deadline/hold, initial checkout, both scoped
customer grants and one customer outbox intent. The intent stores opaque issuance
IDs; the existing link renderer reconstructs stable links without storing tokens
or raw provider URLs. This story queues no actual mail and processes no payment.

The preview scheduled handler runs a bounded 25-preparation recovery pass each
minute when sandbox configuration is explicitly available. Defaults remain
disabled. In local Wrangler, invoke its scheduled endpoint to exercise the hook;
local cron is not automatic. Tyson may also use **Reconcile preparation** or
**Abandon and safely release** on a pending record. Elapsed locks remain active
until a never-dispatched operation is fenced, a known first failure proves no
session was created, or a provider query/expiry verifies terminal unpaid truth.
Lost/unknown/paid outcomes retain capacity and visible recovery state. Cleanup
never extends deadlines, resets a newer preparation or expires a winning approved
session. The approved-hold replacement/payment/email lifecycle remains later work.

Offline checks: `node --test production/test/approval*.test.ts`, then the required
`npm --prefix production run check`. `node production/test/approval-browser-fixture.ts`
serves disposable RSA-authenticated synthetic records and an injected synthetic
Stripe transport on localhost:8788. It is absent from the production import graph;
no runtime authentication/provider bypass flag is added. Real sandbox clock and
shortest-window feasibility remain the US-028 owner verification gate.
### Approved checkout renewal and original deadline

`CheckoutLifecycle` owns approved online attempts behind the existing private payment
link. GET/HEAD only display the approved summary. A same-origin, scoped-session and
bound-CSRF POST to `/private/payment/:reference/pay` reconciles the provider before
handing off to its transient Stripe-hosted URL. Card data never enters this app.
The action is sandbox-only under the existing independent Stripe configuration;
unconfigured providers show the phone fallback. Draft business terms and actual
provider feasibility remain owner launch gates.

Migration `0012` adds a durable lease and indexed due queue, initializes existing
approved holds, and starts new queue entries atomically with approval. Attempt
generations increase across the inquiry's history. Renewal reserves the new
generation and immutable provider operation in one transaction, after all earlier
attempts are verified terminal and unpaid. Lost calls reuse the original operation
key/body; at 24 hours they require reconciliation rather than another dispatch.
Completed, paid, processing or unknown outcomes retain capacity for review.

The one-minute scheduler processes at most three due approvals, with a 45-second
elapsed-work guard. Healthy attempts schedule the next native expiry or final-window
boundary instead of polling every minute. Once at most 23h45 remain, it expires and
verifies any shorter open session before preparing one whose native expiry equals
the unchanged booking deadline. The final 30 minutes reuse that attempt. No operation
extends the quote, deadline, interval or customer approval email. Provider facts wake
the latest approval without reactivating superseded queue rows; lease and wake fences
protect concurrent visitors, deadline jobs and delayed events.

At the original deadline payment access fails closed independently of the job.
Reconciliation revokes the stored payment grant and releases an unpaid hold only
after fresh authoritative terminal receipts for every attempt and atomic checks for
payment/inbox races. Payment facts remain available to the later confirmation consumer;
late, duplicate or conflicting payments are review exceptions and cannot resurrect
an expired reservation. Staff record controls show the exception and explicit
reconciliation action. One deduplicated Tyson-only recovery alert intent is queued
per approval; delivery belongs to the separate outbox sender workflow.

Offline evidence: `node --test test/checkout-lifecycle.test.ts test/checkout-d1.test.ts`
from `production/` exercises synthetic provider responses against exact SQLite and
isolated actual D1. `node test/checkout-browser-fixture.ts` runs the disposable local
browser fixture on port 8788; it never contacts Stripe and intercepts handoff URLs.
Fixtures are isolated test dependencies, with no runtime provider bypass flag.
They do not prove Stripe clock/latency or real day-two/day-three payments. US-015's
actual sandbox proof remains incomplete until business-owned sandbox configuration
and an explicitly authorized provider test run establish the required lifecycle.

## Transactional email and reminders

The durable sender, signed Resend status inbox and one-minute reminder queue are
implemented with disabled defaults. Preview configuration can address only
Resend's four provider-owned test inboxes. Logical staff alerts resolve only to
the configured Tyson mailbox; customer notifications require a previously
approved record. No request or phone draft sends customer email. The initial
online approval reconstructs separate full-record and payment-only links from
issuance references; no bearer URL is stored in the outbox or request journal.

Run `node --test test/mail.test.ts test/mail-http.test.ts test/mail-d1.test.ts`
from `production/` for offline behavior, HTTP authorization and actual isolated
D1 coverage. `node test/mail-browser-fixture.ts` serves a disposable synthetic
RSA/native-form fixture on port8788 with scripts blocked and providers disabled.
The protected Service status page shows delivery progress, exceptions and an
audited, version-fenced mail circuit review. See [MAIL-DELIVERY.md](MAIL-DELIVERY.md)
for protocol sources, capacity accounting, retry limits and remaining launch gates.

## Square merchandise showcase

The branded `/merch` collection reads only explicit approved Square references.
Both administrators can feature, refresh and remove references at
`/guide/featured`; names, variants, inventory, carts and orders remain provider
owned. Exact published listing/photo matching, immutable approval revisions,
15-minute freshness and a strict 30-minute failed-refresh expiry protect the
public display. Tyson’s per-item readiness approval binds to the exact verified
USD variant display, and actual fulfillment/branding/return-link proof remains a
separate closed US-028/029 gate. No actual catalog call or sales activation was
performed. See [MERCHANDISE.md](MERCHANDISE.md) for configuration, primary protocol
sources, offline browser fixture commands and precise remaining owner gates.

## Selected exports and reviewed deletion (US-023)

Both approved administrators use History/Exports to select 1–10 exact record IDs
and confirm their count. A separate scope review reports all selected row counts.
Authenticated CSV downloads repeat current session/actor checks and refuse a
changed scope, missing or quarantined record, more than 1,000 rows or 1 MB.
History is never truncated. Explicit projections include contacts, notes, status,
immutable quote selections and full frozen price tables, arrangements, website
payment/refund references and audit timestamps. Raw JSON, credentials, access or
session digests, provider payloads and card data are excluded. Formula cells are
apostrophe-prefixed even behind whitespace/control characters. Private no-store
attachment downloads belong outside Git.

Archive changes visibility only. Deletion has separate eligibility/confirmation
screens, an explicit checkbox, reviewed version/actor binding and sign-in less
than ten minutes old. Atomic admission repeats current financial, trip, hold,
refund, credit and dispatch-lease checks. Uncertain money, retained refundable
credit and cross-record transfers block deletion; a completed/no-show consumed
deposit can be eligible. Provider records are untouched.

Confirmation admits a durable job and a non-sensitive intent marker. Quarantine
immediately blocks customer links/receipts, ordinary workspace actions, linked
writes and mail dispatch. Each continuation requires the original administrator's
current recent session and job CAS. Up to four dependency stages drain at most
100 rows each per request, with no lifetime cap on history. The native pending
screen offers Continue confirmed deletion until all thirty stages finish.
Admission preserves its financial eligibility witness as dependent confirmation
and payment rows disappear. An error rolls back that pass, not prior committed
passes. Finalization deletes the personal inquiry, retaining only non-sensitive
deleted audit/marker. Recommendation pointers are cleared without changing other
customers' personal fields. Delayed signed Stripe duplicates retain only an
unlinked opaque event ID/hash and cannot rebuild the deleted detail.

The server-only replayDeletion integration seam requires a paused isolated restore,
externally verified later committed marker provenance and reconciliation of later
authoritative facts. It has no HTTP force route. Snapshot versions may differ;
identity, timestamp and current financial eligibility still govern admission.
Large replay uses the same bounded stages. Live uncertain money cannot be forced
through. Seven-day snapshot rotation and weekly encrypted off-provider recovery
exports remain US-024/028 operational gates.

From production/, node --test test/privacy.test.ts test/privacy-d1.test.ts checks
exact SQLite SQL and actual isolated local D1: large histories, auth/CAS races,
late audit rollback, stale reviews, frozen CSV values, formula/secret exclusions,
bounds, trusted replay and delayed duplicates. The disposable browser fixture is
started with node production/test/privacy-browser-fixture.ts from the repository
root on localhost8788. It uses synthetic RSA identities, script-disabled production
handlers and no provider calls; it never enters the Worker graph.

## Private backups and recovery

The private Backups and recovery workspace displays daily snapshot/retention status
and Tyson's stale/failure alerts, with weekly owner encrypted export instructions.
See [RECOVERY.md](RECOVERY.md) for bounded private R2 snapshots, conservative
capacity reservations, isolated recovery, later deletion/payment replay and the
owner-controlled off-provider exercise. Local proof does not activate providers
or establish actual provider CPU/free-plan capacity.

## Service status and circuit review (US-025)

Both approved administrators can inspect `/guide/status` without JavaScript. It
shows fresh/unknown/stale account measurements, configured warning/pause limits,
reserved costs and backup headroom, bounded retained financial/outbox exceptions,
last backup and all ten owner launch-gate categories. The protected account
links lead to business dashboards; configuration never certifies owner approval.

Pause a budget's affected **new work** from its native form. The reservation
trigger repeats this circuit at authoritative atomic admission; unrelated budgets
and existing financial recovery keep their own allowances. The circuit does not
clear measurements, history, holds, original provider keys or reservations.
Re-enable requires a current authenticated session, matching measurement and
circuit versions, fresh trusted usage below the pause threshold and an atomic
audit receipt. No UI accepts guessed usage or a zero reset. The existing trusted
server-only `Capacity.measurementStatement` seam ingests provider/account usage;
it retains reservations and rejects a changed version. Account provisioning and
actual measurement ingestion remain owner setup gates. Expired reservations
require individual reconciliation, never automatic release.

Scheduled work uses one actual D1 preflight to choose a phase before heavy work.
A due one-minute reminder takes priority; otherwise verified deposit facts own a
populated tick except for a dedicated backup phase. Other phases rotate through
backup/refund/checkout/preparation/maintenance/mail, one phase per invocation.
Durable due queues retain postponed work and request handling still enforces the
original deadline. Each query and every statement in a batch counts against a
hard 50-statement scheduler ceiling; whole batches are refused before dispatch.
Synthetic populated renewal measured 46 statements including preflight;
final-window expiry/replacement measured 50; abandoned preparation rollback 41.
The final-window path has no spare statement capacity. Larger histories, different
provider outcomes or future SQL changes must be measured again. Existing unknown
outcomes remain durable and cannot be converted into free capacity.

These local results are not native Worker CPU measurements or a provider billing
cap. All live capabilities remain disabled; actual account usage, free-plan CPU,
provider and recovery proof remain US-028/029 gates. No automatic paid upgrade or
out-of-band usage guarantee is implemented.

## Integrated preview verification

See [VERIFICATION.md](VERIFICATION.md) for the P-004–P-030 acceptance map, repeatable offline browser lifecycle command, Java baseline regression disclosure, evidence format and precise owner/provider/migration launch gates. US-026 private preservation/isolated staging are authorized; production promotion needs separate review; successful preview checks do not approve production promotion or public launch.

## Offline launch preparation

[Launch/account register](LAUNCH.md) records exact owner/provider/migration gates
and `npm --prefix production run readiness` / `readiness:check` evidence commands.
[Operational rollback](ROLLBACK.md) preserves current D1/R2 and new production
records; isolated disaster recovery remains separate in [RECOVERY.md](RECOVERY.md).
Passing offline checks cannot approve launch. US-026 private preservation/isolated staging are authorized; production promotion needs separate review; US-028 remains deferred
for further authorization; final activation remains original US-029.

## Private legacy inventory and migration

Item26 now has owner authorization for private preservation, routine selection and
isolated staging. See [migration commands, selection, exclusions and evidence limits](MIGRATION.md).
The offline tool preserves all source bytes and only imports the exact approved
plan into a new private staging SQLite file; it has no provider or activation path.
Historical volatile inquiry custody remains unknown because the source demo was
already stopped. Acceptance review, US-028 authorization/proof and final US-029
launch approval remain separate.

Public read-only owner review release: see [PUBLIC-REVIEW.md](PUBLIC-REVIEW.md) for the separate provider-disabled entry, remote ZIP build, validation and Pages publication/rollback boundary.

## Website photos

The guide workspace includes **Photos** for replacing page images and shared logo/favicon branding. See [Website image management](PHOTOS.md) for cropping, restoration, storage, and recovery.
See the [photo release and rollback handoff](PHOTO-RELEASE.md) for integrated
verification and the safe Windows packaging command when existing output is locked.
