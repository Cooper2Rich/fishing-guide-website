# Website image release and rollback handoff

Page photos, local cropping, and shared branding are integrated. This handoff is
offline release preparation; no deployment, provider activation, mail, or charges
are authorized by it. Actual account setup and operational proof remain separate
owner prerequisites in [LAUNCH.md](LAUNCH.md) and [ADMIN-SETUP.md](ADMIN-SETUP.md).

## Review baseline and evidence

| Implementation | Accepted revision | Evidence under `.codex/ralph/logs/website-images/` |
| --- | --- | --- |
| PHOTO-14: page images | `69ffd6513aa46de9c4d56571b6860e66149116b1` | `PHOTO-14-result.json`, browser receipt, desktop/narrow/no-JS screenshots |
| PHOTO-15: crop workflow | `b4a2e2571c2e5bfa74e57657c94995c4593dfff8` | `PHOTO-15-result.json`, browser receipt with decoded preview/public pixel equality, alpha, failure/race and original-byte checks |
| PHOTO-16: shared branding | `c8c6cdb3304db17b509f620cf3e68e5f05213403` | `PHOTO-16-result.json`, source-bound browser receipt over all 19 public paths, both roles, desktop/narrow/no-JS, recovery and settings-read outage |
| PHOTO-17: integrated handoff | Candidate on PHOTO-16 baseline; parent records acceptance | `PHOTO-17-result.json`, `PHOTO-17-ledger.md`, `PHOTO-17-evidence-binding.json`, final check receipt and artifact hashes |

PHOTO-17 changes documentation, check tooling and backup regression coverage;
runtime source, public assets, migrations and runtime configuration are unchanged.
The binding receipt compares current input hashes with prior manifests and records
the reused receipts' hashes. Interactive evidence is reused only for unchanged
runtime inputs. Evidence is ignored local material, not shipped in either package.
The final isolated check reruns typecheck, lint, the full test suite and both builds.

Repository coverage includes `test/site-photos.test.ts`, `test/site-photo-crop.test.ts`,
`test/site-branding.test.ts`, testimonials/merchandise tests, and
`test/backups.test.ts` plus actual isolated D1/R2 `test/backups-d1.test.ts`.
The page/brand backup regression saves two replacements and restores each original,
round-trips current settings, all historical credits/revisions and a stored
unpublished upload, checks referenced photo bytes, and verifies failed/successful
snapshot expiry preserves the uploads. Local evidence does not establish live
provider availability, billed CPU, storage custody or measured account capacity.

## Reproduce both packages safely on Windows

Use PowerShell 7, Node 24, npm 11, installed `production/node_modules` (`npm
--prefix production ci` during initial setup), and Python 3. The script uses the
existing `.tools/python-3.13.9` when present, otherwise Python must be on PATH.
From **any working directory**, supply the absolute path to this checkout:

```powershell
pwsh -NoProfile -File 'C:\path\to\Tyson\production\scripts\check-isolated.ps1' -EvidenceLabel PHOTO-17
```

The script resolves the repository from its own location, copies source, tests,
scripts, migrations, public assets, reviewed root configuration/docs and the one
Java logo provenance input into a unique `%TEMP%/tyson-*` directory. It copies no
`.git`, `.dev.vars`, environment files, `.data`, existing generated output or private
runtime state. It junctions the same installed dependencies, then runs exactly
`npm --prefix production run check`. SHA-256 checks before/after detect input
drift (including source additions/removals). It does not install dependencies.

The printed receipt path is under ignored `.codex/ralph/logs/isolated-check/`.
Keep its `inputs.json`, `check.log` and `receipt.json` together. Success requires
exit 0, `sourceDrift: []` and all four hashed output files: production Worker
`dist/index.js`, `dist/tyson-public-review.zip`, its read-only Worker and release
manifest. Artifacts stay in the recorded sandbox; the script performs no cleanup,
recursive deletion, output moves, ACL changes or process termination.

The original checkout's `dist/public-review-assets` has an inherited deny-delete
ACL and an existing November 5 review watcher; the preview builder's output reset
fails `EPERM`. A scoped rename also encountered a sharing violation. Diagnostic
evidence is `PHOTO-14-packaging-blocker.txt`. The fresh packaging directory is the
verified workaround. Leave that watcher, ACL and existing outputs alone. Running
the ordinary check directly in the affected checkout may still hit that lock.

The Worker artifact supports database-backed replacements once its existing
configuration is ready. The **separate read-only public preview ZIP is a bundled
snapshot**: it has no guide workspace, DB, media binding or dashboard-backed live
replacements. Publishing this ZIP cannot demonstrate live photo publication.

## Existing prerequisites and capacity

Before a separately authorized deployment/activation, verify the target environment
and the existing account register. No new photo-specific binding, migration or
secret is required. Existing requirements are:

- `APP_ENV` of `preview` or `live`, private D1 `DB`, private R2 `MEDIA`, bundled
  `ASSETS`, all existing migrations (including `0017_testimonials.sql`), and the
  existing staff authentication configuration for separate Tyson and Cooper Google
  subjects. Apply migrations through the existing reviewed launch process.
- Fresh trusted account-wide observations, configured warning/pause limits and
  operational circuits for content edits (`intake-requests`, `intake-reads`,
  `intake-writes`, `intake-storage`, `intake-cpu`), media storage/PUT
  (`media-r2-storage`, `media-r2-writes`), and public/recovery GET
  (`media-r2-reads` plus the existing read plan). Observations older than five
  minutes cannot authorize new reservations. Uploads are at most 8 MiB and 20 MP.
- The authoritative media allowance is 2,000,000,000 bytes including reserved
  uploads. App-managed R2 storage remains below 6 GB; Class A admission caps at
  100/day. Preserve configured backup headroom (at least eight 256 KiB envelopes
  and two Class A operations); actual account usage and CPU still need owner proof.
  Never reset counters or release unknown reservations to make a new upload fit.

The checked-in `wrangler.jsonc` preview DB ID and bucket are local placeholders
with `remote: false`; live has no DB/R2 binding. Google authentication and provider
flags are disabled. These are remaining **operational prerequisites**, not verified
live readiness. Offline synthetic identities/storage do not activate them. Photos
do not require enabling Stripe, Resend, Square or Printful.

## Storage, credits and recovery

Each page/source/occurrence has a stable key; shared `site-brand` changes all header
and footer logos and favicon together. A page replacement changes only its own
location, including when originals share bytes. Testimonials and Featured merchandise
keep their dedicated editors. Review saved keys before changing template image
assignments or duplicate ordering.

`content.kind='page'` / `title='site-photo:<location>'` stores current settings;
`testimonial_uploads`, `testimonial_revisions` and audit entries retain publication
history under the existing shared media pipeline. Objects use the private
`site-photos/<environment>/` prefix. Restore original changes visibility/settings;
it retains old uploads, revision descriptions/credits, object bytes and storage
accounting. Old media URLs immediately lose serving eligibility after replacement
or restoration. Preview/live publication identities are separate.

Credits appear on `/photo-credits`: replacement descriptions and optional owner
credit/permission source are distinguished from bundled original provenance in
`public/photo-sources.json`. Publication requires permission confirmation. Restore
returns the bundled description/provenance; it does not erase historical credits.

Daily private JSON backups include current content, asset metadata, upload journals,
revision history, credits, audit and reservations. **Photo bytes remain separate
private R2 objects**, not embedded in the JSON. Before a snapshot PUT, all assets
(including superseded and stored-unpublished uploads) receive backup references.
An uncertain upload not yet registered as an asset remains represented by its
journal/object key and reservation. JSON export fails visibly rather than truncating
above 200 rows/table or 256 KiB total; retained history can therefore outgrow the
backup envelope and requires owner resolution. Seven-day JSON expiry removes its
references only after a verified DELETE; failed deletion retains them. There is
no photo garbage collection, and expiry never deletes photo objects or revisions.
For weekly encrypted copies, copy the complete JSON plus all referenced photos,
verify SHA-256/length independently, and follow [RECOVERY.md](RECOVERY.md).

For an uncertain save, reopen the same editor and inspect the current public image.
Use **Check retained upload**, then **Use retained replacement** after verification;
do not start a replacement operation to work around uncertainty. Retrying the
original upload operation never dispatches a duplicate PUT. Unknown outcomes keep
their reservation and original key. A stale edit must reload the latest version.
If public settings cannot be read, HTML uses bundled images/logo/favicon; this is
a temporary fallback, not a database reset. Media-read/storage errors require
reconciliation and do not prove an upload was absent.

## Authorized release and rollback procedure

Hand the reviewer the accepted revisions, current candidate fingerprint, manifests,
check/browser receipts and both hashed artifacts. Verify the intended target,
backups, migrations, two administrators and fresh budgets before requesting any
separate deployment authorization. No deployment is performed by the check script.

For one unwanted photo, sign in to its page editor (or the shared branding editor),
review the latest version and choose **Restore original image**. Verify the public
description, image and old URL revocation in the same environment. This preserves
history and avoids a rebuild. Use the dedicated editor for a testimonial/product.

For application rollback, follow [ROLLBACK.md](ROLLBACK.md): preserve current D1/R2,
later records, journals, reservations and uploaded objects; do not replace current
data with a preview database or bundled snapshot. Revert application code only
after compatibility review under separate authorization. An isolated disaster
restore follows [RECOVERY.md](RECOVERY.md), including referenced bytes, later
deletion/payment replay, revoked sessions and unknown budgets; it never auto-resumes.
The read-only preview has its own publication/rollback boundary in
[PUBLIC-REVIEW.md](PUBLIC-REVIEW.md).

## Publication verification — November 9, 2026

The owner subsequently authorized pushing to remote `main` and Cloudflare
publication. Photo changes and remote security fixes were integrated at
`5421b97d5dbb6f1e8484df88b298747329d25543` and pushed to `main` without force.
Concurrent PR #19 then advanced `main` to `5cbc8dd`; its changes affect only
Dependabot configuration and a test, leaving deployed application inputs unchanged.

The clean merged dependency installation passed the moderate-or-higher security
audit with zero vulnerabilities. Typecheck, lint, all 338 tests, both offline
packages and a live-configuration dry run passed. The live deployment uses the
existing `wrangler.launch.jsonc`, administrator identities, D1, private R2 and
custom domain; no migration was pending or applied.

- Live Worker: `ef602bb7-a8b3-4fe8-b769-34b8b2b01396` on
  `https://tysonrichoutdoors.com`, tagged `photos-5421b97`. Previous code/assets
  rollback version: `2ff0018f-2c8f-409e-ab7e-b43aae9d866d`. A private D1 backup
  was preserved before publication.
- Public readback: all 19 pages returned 200; 11 referenced assets, including
  `site-photos.js` and `site-photos.css`, matched source SHA-256. Health reports
  live mode with Google configured. Sign-in returned 200, protected photo routes
  returned 401 without a session, and an unauthenticated write was rejected.
- Separate bundled Pages preview: deployment
  `fb61c449-fb8d-49eb-a8d3-02387bd08189`, canonical
  `https://tyson-public-review.pages.dev`. All 19 pages and eight referenced
  assets passed readback/hash checks. Private routes remain 404 and writes 405.

**Photo saves are not operational yet.** Remote D1 contains zero trusted
`usage_budgets` rows. Both administrators are enabled and the media bucket exists,
but upload/content/media-read admission requires fresh trusted account-wide usage
measurements. No production measurement ingestion was configured by this release.
A server-side usage integration must supply and refresh real observations within
the existing five-minute freshness window, preserving reservations and backup
headroom. Do not seed fixture/guessed counters or extend freshness to claim that
saving works. No authenticated live photo replacement or restore was performed;
their functional evidence remains the source-bound offline browser verification.
The deployment is verified, but complete live photo-editing readiness is blocked
on that operational integration.

Ignored private check, deployment and readback receipts are under
`.build/photo-main-release/`. No customer submissions, charges, outbound mail,
new administrator sessions, photo uploads or database resets were performed.
