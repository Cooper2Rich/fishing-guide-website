# Operational code and assets rollback

## November 3, 2026 recorded launch target

The full public Worker launch version is `8158489e-2551-4672-9c50-488021d4eb41`. The exact pre-launch preparation-wrapper version is `91fb4921-d493-4e56-9a30-9a605993d8c3` (deployment `85c937c2-c49e-4cd7-8909-86d386450d5a`). Version metadata was retained privately before publication. A code-only rollback returns the preparation wrapper, not an older database: preserve the current D1/R2 bindings and migrations 0020/0021. No rollback or data restoration was executed. Recheck compatibility and intervening work before using this target. Historical preparation text below predates the recorded deployment.

This runbook prepares a decision; it authorizes no deployment, provider action,
import, data restoration or destructive command. There is no attested current
production deployment or compatible previous target in this checkout. Record
actual provider deployment/version identifiers only after an authorized deployment.
A Git commit alone does not prove a deployable rollback target.

Tyson/business owns the rollback decision, domain/provider access, customer impact
and independent recovery custody. The implementer (Cooper or an explicitly assigned
operator) assesses compatibility, gathers private evidence and executes only the
approved operational change. Owner and implementer review the reconciliation
result before any traffic/workflow resumes. Keep deployment/account/backup/event
records in private owner custody; publish only reviewed non-secret references.

## Preserve current durable state first

An operational rollback changes compatible Worker code and its matching static
assets while retaining the **current** D1 database and private R2 bucket, including
all newly collected production inquiries, immutable quotes, holds, payments,
refunds/credits, access revocations, operation/idempotency journals, outbox intents,
audit entries, deletion markers and photo/backup references. Do not replace them
with an older export, recreate bindings or switch to an empty/local database.
Do not rewrite immutable history, rewind migration ledgers, clear reservations or
republish an old photo that a later reviewed deletion removed.

Before any approved change, the operator records privately:

1. Incident/time, current exact Worker deployment and static asset version, Git
   revision/source fingerprint, environment and actual D1/R2 binding identities.
   Record the proposed real target and its code/assets provenance; **unknown target
   means stop**. Preserve the prior and current artifacts without putting customer
   data or secrets in Git. No prior target is asserted by this document.
2. Current migration ledger and schema fingerprint, pending migrations, target's
   required schema/features, trusted current account-wide capacity, current backup
   manifest/photo checksums and off-provider copy custody. Coordinate the export:
   migrations/deployment must not overlap a snapshot. A failed/capped/stale backup
   is not success; resolve risk with the owner, never truncate data to fit.
3. All active approvals/deadlines/calendar allocations, checkout generations,
   unknown/pending Stripe operations/events/refunds, retained financial exceptions,
   leases/reservations, queued/recent mail, deletion jobs/markers and R2 references.
   Use protected bounded views and authorized private records, not public exports.
   Preserve original provider keys and identifiers. An elapsed lease/deadline is
   not proof of unpaid truth or released capacity.

Pause affected **new** work using reviewed operational controls while keeping
capable signed inbox/reconciliation and backup handling available. A budget pause
alone does not fence all cron jobs, writes, in-flight requests, provider events or
mail. The implementer must explicitly assess/fence each affected path, drain or
reconcile in-flight leases, and arrange continued authenticated event receipt or
an owner-approved private queue before changing incompatible handlers. No global
maintenance/fencing command is implemented by this preparation. If safe fencing
is unavailable, stop and prepare a forward fix/owner-approved maintenance plan.
Never turn off webhooks and assume no payments occurred; retain event authority
through the entire interval. Unknown money retains holds and original keys.

## Compatibility decision before reverting code

Compare the actual current schema/data with the target in a disposable isolated
copy within owner-approved custody, using synthetic fixtures first. Verify:

- Every migration already applied is supported by the target's reads/writes,
  enum/state handling, constraints, triggers and prepared SQL. Extra additive
  columns/tables are safe only after proof; do not assume older code tolerates
  new semantics. This repository has forward ordered migrations, no reviewed down
  migrations. Keep the migration ledger/current data; use a reviewed forward
  compatibility fix if needed.
- Target code understands all currently durable workflow states, checkout
  generations, original deadlines, changed quote/readiness versions, deletion
  quarantine, recovery isolation and idempotency/event journals. It must never
  duplicate confirmation, checkout, refund, email or supplier actions, resurrect
  deleted details, issue stale grants or release unknown financial holds.
- Worker and static assets match each other, current routes/forms/security headers
  and deployed asset URLs. Retain current R2 photos and later deletion/reference
  policy. Verify available referenced objects/checksums without making R2 public.
- Runtime binding **identities** remain current; secret values stay private. Target
  uses compatible key/signature versions, scoped authorization and current two
  identities/roles. Rotate credentials only under a separate reviewed recovery
  decision; silently swapping secrets can strand grants/events.
- Required synthetic tests, exact candidate check and relevant browser checks pass.
  Actual native provider/CPU compatibility still requires authorized evidence;
  an offline test cannot substitute for it.

Stop if any target/reference, backup/journal provenance, schema support, safe
fencing, referenced asset, fresh budget, payment/refund outcome, later deletion
marker or custody is missing/uncertain. Retain current records and reconciliation
state, tell Tyson which capability is unavailable, and prefer a reviewed forward
fix. Never force rollback by dropping tables, deleting R2, resetting counters,
expiring unknown sessions or changing provider idempotency keys.

## Approved execution and reconciliation record

After all gates and explicit owner approval, the assigned implementer uses the
business-controlled infrastructure's reviewed version mechanism to select only
the verified compatible Worker/assets target. This document intentionally has no
executable provider/deploy/destructive command. Record who approved what target,
why, when, current/target fingerprints and binding/schema/asset checks. Keep D1/R2
attached to their current state and preserve all records created during the
incident/change. Do not replay old source imports as a rollback step.

Verify health, substantive pages, protected roles/forms, schema reads/writes,
unchanged record counts/invariants and current photos under controlled authorized
access. Reconcile every original pending/unknown checkout, event, payment/refund,
mail intent, deletion job and capacity reservation from authoritative later facts;
check original deadlines and allocations again. Reuse original operation keys;
verify terminal unpaid truth before releasing a hold or creating a replacement.
Suppress duplicate customer sends and never treat a browser return as payment.
If an outcome remains unknown, keep that capability paused and its exception
visible. Owner reviews the recorded capability states and staged resumption;
rollback success never supplies missing US-026/028 proof or US-029 launch approval.

## Separate disaster recovery boundary

Code/assets rollback does **not** restore an old database. If data are corrupt/lost,
stop operational rollback and use [private backups and isolated recovery](RECOVERY.md).
That process imports only into a new empty isolated database, verifies snapshot and
photo hashes, revokes restored sessions/links, suppresses pending mail and marks
capacity unknown. It must replay trusted **later deletion markers and authoritative
payment/refund events** before any separate activation decision. Missing later
authority requires provider-dashboard reconciliation, never an assumption of no
later activity. See also [reviewed deletion/export](README.md#selected-exports-and-reviewed-deletion-us-023)
and [Stripe original-operation reconciliation](README.md#stripe-server-boundary-us-013).
An isolated restore is neither an in-place rollback nor permission to attach old
state to live traffic. US-026 private source preservation and selected isolated staging are authorized; see [migration boundaries](MIGRATION.md). Acceptance review remains separate from production promotion and launch.

## Reversing the trip workspace release

Preserve the current D1 database and R2 objects. The catalog migrations are additive and keep old requests, approvals, and quotes intact. A Worker from before the trip catalog still reads the fixed list and legacy price and season pointers. Before switching to such a version, compare its public offerings with the current catalog. If any trip, price, lake, season, or photo differs, keep intake paused and use a catalog-aware build until the owner reviews the discrepancy.

In isolated verification, restore a current snapshot and confirm current and removed trip versions and their photo references, the shared third-angler price, and historical quotes. Rehearse the Worker-only reversal with the isolated data. Follow the separate recovery procedure for a snapshot restore, including later deletion and financial events.
