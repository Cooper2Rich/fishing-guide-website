# Private backups and isolated recovery

The preview minute scheduler attempts one private daily D1/content/booking/audit/
operation snapshot. It returns before other scheduled financial/mail work whenever
backup or expiry work runs. Four bounded table aggregates per SQL statement share
one atomic D1 read batch; deployment/migrations must not overlap an export. All
business tables are discovered from the schema. Backup-control metadata is excluded
to prevent recursive copies. Private session/link hashes are included only inside
the private recovery object and are revoked during isolated import. Runtime keys,
provider credentials and browser configuration are not exported.

An export is limited to 200 rows per table and 256 KiB of actual UTF-8 JSON. An
oversized table, unsupported schema, failed budget admission or uncertain R2 write
is a failed export, never a partial success. The owner must resolve this explicit
free-plan conflict before relying on recovery; the service never prunes live
business/audit/operation history to fit a cap. Seven daily objects expire within
seven days. Retention processes one object per minute with a separately metered
DELETE attempt. Failed/unknown deletion keeps references and reservations, raises
a visible alert and needs owner review; the application cannot promise erasure
while the storage provider is unavailable. A durable five-minute retry backoff
leaves intervening scheduler ticks available to existing financial/mail recovery.

Storage admission preserves at least eight bounded exports (2 MiB), plus the
configured larger headroom, and two Class A operations for backup/rotation. Each
PUT reserves the full 256 KiB plus its D1/request/CPU plan before dispatch. No
unknown outcome releases its reservation automatically. Counters conservatively
retain consumed storage charges until a trusted account-wide measurement/review;
never reset usage to zero to make a backup fit. Media keeps its 2 GB allowance;
app-managed storage stays below 6 GB and Class A operations at 100/day. Current
photos are never garbage-collected by this implementation. Every current asset
is additionally referenced before the recovery PUT, including an unknown PUT.

The protected `/guide/backups` page displays the last success, latest attempt,
size/version, missing/over-26-hour alert, failed retention and isolation status.
The alert explicitly addresses Tyson; no additional mail provider is enabled.
Weekly off-provider copy instructions are available without JavaScript.

## Owner weekly encrypted copy

Using business-controlled provider recovery access, download the latest complete
private object and its manifest plus all referenced photos. Independently verify
the manifest SHA-256 and each photo's SHA-256 and byte length. Keep the verified
checksum separately from the export. Do not expose R2 through a public bucket,
`r2.dev`, static assets or a website download route. The infrastructure console
is the authorized owner export boundary; this feature does not add public backup
links or grant Cooper infrastructure ownership.

On an owner-controlled machine with GnuPG, archive the verified export, manifest,
photos, and trusted later deletion/provider journal, then encrypt interactively:

```sh
gpg --symmetric --cipher-algo AES256 --output recovery.tar.gpg recovery.tar
```

Use a strong owner passphrase stored separately from the encrypted copy. Verify
that decryption works in a private disposable directory before replacing the
previous off-provider copy. Record the date in the owner register. Expire recovery
copies, including weekly downloads, within seven days; replay later deletion
markers before activation. Delete temporary decrypted copies using the owner's
storage policy. Runtime private artifacts, journals, keys and exports stay outside
Git, public folders, email and chat. A snapshot checksum alone does not prove that
an uploaded file or a later journal is authentic.

## Isolated exercise and recovery

`src/recovery.ts` imports only into a new empty database with the exact reviewed
migration schema. It sets durable `isolated` status before inserting any personal
rows, validates snapshot checksum/version/table coverage, installs history triggers
only after restoring records and checks foreign keys. It revokes restored staff/
customer sessions and private links, suppresses previously pending mail and marks
all capacity measurements unknown. A partial failed database must be discarded;
it must never be attached to live traffic.

For a local, owner-controlled off-provider exercise:

```sh
node production/scripts/isolated-recovery.mjs SNAPSHOT CHECKSUM TRUSTED-JOURNAL SIGNATURE
```

The independent owner-held `OWNER_RECOVERY_KEY` must be supplied through the
process environment, never on a command line or in a file committed to Git. The
script only creates a new mode-0600 database under ignored `.codex/ralph/logs/us024/`.
It cannot import into an existing database, contact a provider or activate a site.
The recovery journal uses the `RecoveryJournal` schema in `src/recovery.ts`; its
HMAC-SHA256 covers the exact JSON serialization, actual snapshot checksum and
verified later watermark. It must be constructed and signed by trusted owner
infrastructure from surviving committed deletion records and authenticated
provider events. Never sign browser-supplied event JSON. Keep the signing key
independent of the provider account and snapshot. Lost or incomplete later
journals require provider-dashboard reconciliation and must not be treated as
proof of no later payments/deletions.

Normal financial ingestion replays later authoritative Stripe events using unique
event/payment/confirmation keys, without making provider calls or duplicate
financial effects. Failed or ignored financial outcomes are reported as unresolved.
Deletion markers retain bounded non-sensitive state/version/allocation witnesses
captured at the genuine reviewed deletion boundary. Trusted later witnesses can
reconcile an old active version; all ordinary financial/deletion eligibility
checks still apply. Older markers with no witness cannot resolve an active
restored record automatically. Missing later authority, marker conflicts or
unresolved finances keep recovery isolated.

Before any explicit infrastructure activation, the owner must verify all later
provider events/payments/refunds, pending operations, expiry, photo checksums,
message suppression, fresh account-wide budgets and all deletion markers through
cutover. There is no auto-resume API or staff form. Central Worker dispatch blocks
private record/receipt reads and booking/payment writes during isolation; scheduled
provider/mail dispatch is also blocked. Copy referenced photos to the replacement
private storage and verify their checksums before attachment. Rotate runtime
secrets and establish fresh sessions/links before serving restored traffic.

If one Google identity is unavailable, use the business owner account register
and separate provider recovery methods. Recover Tyson's identity through the
business-controlled process; retain the existing Tyson/Cooper roles. Do not change
Cooper to Tyson or use shared credentials to work around identity recovery.

## Evidence boundary

`node --test production/test/backups*.test.ts` exercises actual isolated local
workerd D1/R2, atomic snapshot import, photo references/bytes/checksum, later
synthetic payment replay, deletion replay, limits and unknown outcomes. Its private
measured report distinguishes host-process CPU/emulator latency from billed Worker
CPU. The small local fixture and D1 statement envelope demonstrate implementation
behavior, not an account capacity guarantee. Actual provider/free Worker CPU,
account-wide usage and sandbox lifecycle proof remain launch-gated under US-028.

## Legacy source custody

[Legacy migration](MIGRATION.md) preserves original files and exact selected isolated
staging separately from production recovery. Historical volatile inquiries unavailable
at preservation remain unknown; a disk backup cannot recreate their custody. Tyson/business
owns original/export retention and independent recovery; Cooper records technical evidence
through a separate invitation. Neither a staging receipt nor an original backup replaces
current production data or later authoritative payment/deletion journals.
