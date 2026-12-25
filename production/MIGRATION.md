# Private legacy migration and isolated staging

The offline Java import tool and its original catalog are available at commit `c555706`. Run the commands below from a separate checkout of that revision when handling historical demo data.

The owner's October 19, 2026 instruction “Just approve everything for me” authorized
item26 inventory, private preservation, routine selections of verified valid
originals and import into an isolated private copy. The implementer records the
exact selection, source manifest, plan and target under that standing authority.
This is separate from acceptance review, provider work (US-028), production
promotion and final launch sign-off (original US-029). No repeated approval is
needed for the authorized private work. A JSON approval receipt records a decision;
it cannot authenticate an owner or grant authority by itself.

## Preserve the currently available source

`production/scripts/legacy-migration.ts` is an offline operator tool. It never
opens runtime D1/R2 bindings, sends mail, charges, orders from Printful, starts or
stops Java, or selects a public output folder. Use Node 24/npm 11 from the repository
root. All generated records and source filenames remain private under ignored
`.codex/ralph/logs/us026-authorized/`, with directories mode 0700 and files mode 0600.
These private copies are not encrypted off-provider owner backups; transfer and
retention follow the owner custody process in [RECOVERY.md](RECOVERY.md).

First inspect the original host without restarting its demo. When it is running,
use the authenticated guide inbox to preserve every still-needed inquiry and its
original reference, timestamp, request/estimate and contact details in private
owner custody before any stop. Preserve the authenticated rendered inbox and
reconcile its displayed count/details privately. Never store cookies/passwords in
Git or treat a public receipt as an authoritative financial record. This script
does not automate that authenticated capture or infer inquiries from disk. Captured
inquiries need a separately reviewed historical/unconfirmed mapping; they are not
silently converted into production requests, approvals, quotes or payments.

For this execution the original host had no Java/javaw process and no port 8080
listener. No server was stopped or restarted. The two currently available `.data`
files were copied privately and independently hash-verified before this tool ran.
There was no live inbox to capture. Historical volatile inquiry contents, count
and custody are **unknown**, including whether any were previously saved; this
work does not assert zero, loss, or successful capture. The criterion to capture
still-needed live inquiries before our stop has no current running source/stop;
the historical recoverability limitation remains explicit for final launch review.

```sh
node production/scripts/legacy-migration.ts inventory selected-run /absolute/private/source-copy
node production/scripts/legacy-migration.ts dry-run selected-run /absolute/private/selection.json
node production/scripts/legacy-migration.ts import selected-run /absolute/private/approval.json
```

The inventory command requires an existing source directory and creates a **new**
private run directory; it rejects missing sources, links/special files, unsafe
filenames, oversized inputs and existing outputs. It preserves every source file,
including unknown/orphan uploads. It captures the checked-in public default catalog
separately because Java overlays only saved price overrides on that catalog. It
compares full path/byte/hash inventories before and after copying and verifies the
copied bytes. Concurrent edits fail the run; preserve that partial copy and create
a fresh run after resolving source consistency. Missing `.data` is never an empty
original. In this case the original catalog hash independently matches the remote
catalog. No original source directory is created, rewritten or deleted by the tool.

## Select, dry-run and reconcile

A private selection has exactly this shape (use actual approved IDs privately):

```json
{"prices":true,"stories":[],"historicalOrders":[]}
```

Each selected genuine story adds `{ "id": "<source UUID>", "alt": "...",
"credit": "...", "permission": true }` to `stories`. Historical orders are selected
by original UUID. Never select an implicit/explicit demo placeholder; missing
publication permission means exclude. The dry-run is read-only apart from a new
private `dry-run.json`. It parses Java UTF-8 Properties escapes/continuations,
checks all selected source references and validates production price schedules and
actual photo bytes. Unknown/duplicate selections and invalid selected records fail
instead of silently producing partial success. Re-running a dry-run cannot replace
its earlier evidence; use a fresh preserved run for changed selections.

Six original dollar fields map to one immutable production-shaped USD-cent price
schedule: half/full day each supply bass and crappie rates, white bass/hybrids has
its half-day rate, electronics its appointment rate, and extra-one/extra-two remain
separate surcharges. Every field retains its `site.properties` or default-catalog
source reference. Production's $75-deposit/minimum and safe-integer validation
still apply; an incompatible old schedule requires review rather than coercion.
Default mapping never invents an override or changes the original.

Selected genuine stories/photos retain original IDs, source publication state,
source paths, exact image checksum/bytes/dimensions and supplied permission/credit.
Staging visibility is always **draft**. Java's two implicit default testimonials,
placeholder flags and representative built-in testimonial photos are excluded.
Unapproved stories/photos remain in backup, without public publication. Merchandise
requires actual selected-provider options/photos/stock verification later; no local
merchandise item becomes a sellable Square product through this tool.

Selected orders retain original checkout/reference, timestamp, contact/notes,
line-item/options/cents/quantity and source workflow status. Even source `Completed`
is **historical unpaid/unconfirmed**, with messages suppressed and fulfillment
historical-only. No current booking, quote, hold, payment, outbox, supplier operation
or account identity is created. No available orders file means zero *available
persisted order rows in this source copy*, never zero all-time customer orders.

The private exclusion report gives reasons per source reference, including demo,
unapproved, unselected, merchandise awaiting provider verification, unknown files
and retained orphan uploads. Counts distinguish six source rate fields versus one
mapped schedule, source/selected stories, source/selected historical orders and
source/selected photos. Reconcile each category and the full preservation manifest;
file counts are not customer or historical volatile inquiry counts.

## Exact approved isolated target

After reviewing the private dry-run, record the already granted standing decision
against its **exact** source hash, plan hash (including selection/mapped payload),
and a new absolute `.sqlite` path under the private evidence root:

```json
{
  "version": 1,
  "authority": "owner-standing-item26",
  "scope": "isolated-private-staging",
  "sourceSha256": "<manifest SHA-256>",
  "planSha256": "<dry-run SHA-256>",
  "target": "/absolute/repository/.codex/ralph/logs/us026-authorized/selected.sqlite"
}
```

Import recomputes the source inventory/mapping before writing and rechecks source
integrity inside one SQLite transaction. The new private database has only three
staging tables: `migration_receipt`, `migration_records` and `migration_photos`.
It is an actual isolated copy of the selected mapped records/photos, **not** an
application D1 database, R2 bucket, provider catalog or active preview binding.
Production's runtime is unchanged. The receipt binds source, approval and plan;
retries open the exact target read-only and require all stored selected records
and photo hashes to match. Missing/stale approval, changed source/selection/target,
nonempty unrelated targets and symbolic links fail without replacing anything.
Partial failed targets remain private/unusable; create a new approved target after
review. Never attach these staging tables to a public app or treat their receipt
as production migration completion. Production promotion needs a reviewed runtime
mapping and external capability gates; this command has no promotion option.

## Actual selected source result and operational ownership

The preserved original `.data` copy has **2 files, 483,257 bytes**: one settings
file with no saved price overrides or registered merchandise, and one unreferenced
upload. There is no `orders.properties` in this copy. Java supplies two implicit
representative demo testimonials, both excluded. The selected six default rate
fields form one isolated price schedule. No genuine story/photo or historical
order row is available to select here. The unreferenced image stays byte-identical
in the private backup and is excluded from staging/public publication. This is a
limited available-source result; historical volatile inquiry custody stays unknown.
The exact manifests, selected plan, exclusion report, approval and isolated receipt
are private under `.codex/ralph/logs/us026-authorized/`; no originals or customer
inventory belongs in Git. Acceptance belongs to the parent/owner review.

Tyson/business owns original records, publication rights, source/export retention,
backup custody and independent recovery methods. Cooper is the separately invited
technical implementer and records approved migration/verification references; no
shared login or migration-created administrator is used. The [account register](LAUNCH.md)
keeps actual account/domain/invitations/recovery facts pending until attested.
The owner keeps original plus verified new copies until reviewed reconciliation
and retention permit disposal; this tool never disposes of originals.

For deployment reversal use [ROLLBACK.md](ROLLBACK.md): preserve **current** D1/R2,
new production records, immutable quotes, financial/event/deletion authority and
photo references; revert only a proven compatible code/assets target. Never replay
this legacy staging import as rollback or overwrite new production with a legacy
snapshot. Isolated disaster recovery remains [RECOVERY.md](RECOVERY.md), including
later payments/deletions and fresh account budgets before any activation. US-028
native provider proof still needs further authorization; final cutover stays blocked.

## Owner acceptance — November 3, 2026

The owner accepts the previously reported final counts and exclusions: 2 preserved files (483,257 bytes), 6 source default-rate fields represented by 1 isolated price schedule, 2 demo testimonials excluded, and 1 orphan image retained privately and excluded from publication. No genuine client stories/photos or persisted historical order rows were available in that report; historical volatile-inquiry custody remains unknown. This accepts the reported private migration result, not independent re-verification of absent private evidence or authorization to invent missing records. No testimonials are to be published at launch.

## Workspace and trip catalog migration

In an isolated copy, apply `0023_workspace_follow_up.sql` and `0024_trip_offerings.sql` through the normal migration command. The first migration computes the inbox follow-up count. The second copies the four current trip offerings from the saved price and seasonal readiness pointers. On an empty database it inserts the approved starting rates, with seasonal services closed for approval until configured.

Before and after migration, compare exported historical request and approval quotes, service names, prices, eligible lakes, and readiness. Verify both roles in Trips offered. Tyson alone can change season settings. With providers disabled, publish a synthetic trip, submit a public request, and review the saved quote and Tyson’s approval controls. The four migrated offerings use existing attributed website photos.

A current backup includes the catalog, its offering revisions, and referenced photo objects. When using a snapshot made before these migrations, restore it with the matching schema in an isolated database, then apply the two migrations to that copy and compare the catalog with the source records. See [Recovery](RECOVERY.md) and [Rollback](ROLLBACK.md).
