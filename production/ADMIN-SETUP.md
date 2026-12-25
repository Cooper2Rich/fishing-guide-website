# Administrator setup — October 19, 2026

This is the initial setup record. The preparation-only Worker and its configuration are preserved at commit `c555706`; the current production entry point is `wrangler.launch.jsonc`.

The business domain now serves an administrator-only deployment. Open
https://tysonrichoutdoors.com/guide/login and use one of the two owner-approved
Google accounts. Both actual Google subjects have been verified and separately
provisioned as the Tyson and Cooper roles. Normal authentication matches those
fixed subjects, not a submitted email or role. Only Tyson can approve a trip slot.

The public website is a preparation/contact page. Public requests, customer
payment pages and provider webhooks are excluded by `src/admin-preview.ts`.
Financial/email adapters remain disabled. This is not the production launch,
provider validation, backup/recovery proof, or free-capacity sign-off.

## Account and resource configuration

- Google project: `tyson-rich-outdoors`, owned by Tyson's Google account.
- Cloudflare Worker and D1 database: `tyson-admin-setup`.
- Private R2 Standard bucket: `tyson-admin-media`.
- Active entry point: `src/admin-preview.ts`; no scheduled handler is exported.
- The resource/subject configuration is preserved in tracked
  `production/wrangler.admin.jsonc` for use from a cloud checkout.
  The ordinary `wrangler.jsonc` local preview remains independent and unchanged.
- The ignored `.tools/google-signin-setup.json` records account setup status.
  It contains no Google client secret, password or identity/session token.

Normal deploys of this administrator preview must use its explicit configuration:

```powershell
$env:WRANGLER_SEND_METRICS='false'
node production/node_modules/wrangler/bin/wrangler.js deploy --cwd production --config wrangler.admin.jsonc
```

Do not deploy the default/unconfigured or old enrollment entry by accident.
Keep this account configuration available securely when moving workspaces.

## Completed identity verification

The historical `src/admin-enrollment.ts` at commit `c555706` was used only for an expiring setup deployment. It
verifies Google's signature/issuer/audience/nonce/age and an explicitly approved,
verified Gmail identity, then records an immutable identity proof. It cannot
create an administrator or session. Browser-bound challenges are single-use and
time-limited. A second-account login hint is returned only to a browser that has
already verified one approved account; anonymous HTML contains neither email.

The owner-controlled, ignored CLI helper `.tools/cloudflare-admin/activate.mjs`
checked both distinct proofs, rejected conflicting existing accounts, provisioned
the exact roles, recorded an audit entry and generated the active configuration.
The deployed entry now excludes enrollment; the setup URL cannot accept proofs.
Never fabricate subjects, substitute emails for subjects, or enable registration
or promotion in the normal login path.

## Compatibility fixes and checks

Google public-key requests now use `redirect: 'manual'`: Cloudflare Workers
rejects `redirect: 'error'`. Every non-OK response, including a redirect, remains
rejected without following it. A live key-loading probe and a regression test
reproduced the failure before the fix and passed afterward.

The browser login callback now recognizes the normal `/guide` to
`/guide/requests` redirect, checks that the destination stays on the same origin,
and rejects failed/unrelated destinations. Previously a valid session could be
created while the browser falsely displayed a sign-in error.

Verification included TypeScript checking, targeted ESLint checks, signed-token
and role/session tests, actual isolated D1 enrollment/session transactions, browser
callback regressions, Worker routing tests, remote schema application, real Google
identity proofs and authenticated workspace visits for both accounts, plus sign-out
and automatic navigation back into Requests after the browser callback fix.
No customer request, live payment, outbound email or supplier order was created.

## Cloud storage and execution checkpoint

Verified October 19, 2026: both `https://tysonrichoutdoors.com/` and
`https://tysonrichoutdoors.com/guide/login` return HTTP 200 through Cloudflare.
The deployed Worker, D1 records and private R2 media run on Cloudflare and do
not need this laptop to remain online. This remains the restricted administrator
deployment described above, with the public preparation/contact page.

The private GitHub repository is `Cooper2Rich/fishing-guide-website`.
Codex Cloud setup is recorded in **Set up fishing-guide-website**; the existing
cloud task **Continue Tyson Ralph from US-024** runs in `/workspace` on the
durable host. Its latest report records 26/30 accepted stories and remote `main`
at `d4bfcc835ab9a82a959b2d40cb431866579107f2`. That task is idle at US-026,
waiting for verified original demo data, any original volatile inquiries, and a
selected migration approval. Cloud hosting does not resolve those prerequisites.

The administrator source and the non-secret resource/Google subject configuration
from this laptop are preserved separately on branch
`codex/cloud-admin-checkpoint-2026-10-19`. Its source is reconciled with the
newer cloud `main`, retaining the newer login callback and CSP nonce. This does
not constitute Ralph acceptance, a deployment, or approval to apply unrelated
pending migrations to the administrator database.

## Administrator migration filename reconciliation

Administrator identity setup is now `0022_admin_identity_setup.sql`, after
`0020_private_recovery.sql` and `0021_operational_circuits.sql`. The live
administrator database originally recorded it as `0020_admin_identity_setup.sql`.
Wrangler tracks complete filenames, so renaming the source alone would attempt
to recreate existing tables. Before listing or applying migrations against a
database with that old history, run this history-only reconciliation from an
authorized cloud checkout:

```sh
cd production
node node_modules/wrangler/bin/wrangler.js d1 execute DB --config wrangler.admin.jsonc --remote --command "SELECT id, name, applied_at FROM d1_migrations ORDER BY id"
node node_modules/wrangler/bin/wrangler.js d1 execute DB --config wrangler.admin.jsonc --remote --file scripts/reconcile-admin-migration.sql
node node_modules/wrangler/bin/wrangler.js d1 execute DB --config wrangler.admin.jsonc --remote --command "SELECT id, name, applied_at FROM d1_migrations ORDER BY id"
node node_modules/wrangler/bin/wrangler.js d1 migrations list DB --config wrangler.admin.jsonc --remote
```

The SQL changes only the exact old history name, preserving its ID and application
timestamp. It does not run schema SQL, delete identity proofs, or mark recovery
and circuit migrations applied. It is safe to repeat once renamed, and changes
no rows in a fresh initialized history. If both old and new records exist, the
unique constraint fails rather than deleting evidence; investigate before any
migration application. Do not insert a `0022` history row into a fresh database:
it must actually apply that schema. For an existing local preview with old
history, use the same SQL with the default preview configuration, `--env preview
--local --persist-to .wrangler/state`, instead of the administrator remote flags.
Do not run `migrations apply` until the resulting pending list is reviewed.

`production/wrangler.admin.jsonc` contains resource identifiers and approved
Google subjects, not passwords, API tokens or session secrets. Cloudflare access
still requires an authorized provider login or a securely configured cloud
credential. Existing provider secrets stay with their provider. Original `.data`,
local preview databases, credentials and ignored browser evidence have not been
uploaded to GitHub; the original-data migration remains pending. No laptop
dependency installation, build, test, data migration or redeployment was performed
for this storage checkpoint.

## Guide workspace and trip editing

After the administrator signs in, `/guide` opens the workspace areas. Check Requests daily while email alerts are off. Use Calendar to block time and Phone booking to save a draft. A request or draft does not hold a date. Tyson confirms phone bookings.

Both administrators can edit Trips offered, the shared third-angler price, Photos, and Testimonials. Tyson also chooses year-round or seasonal availability and sets the dates, approach, and equipment for each seasonal lake. Season dates include the first and last day. An incomplete season remains available for calls and requests until Tyson configures it for approval.

If a trip photo upload is interrupted, open the original upload from Trips offered. The editor restores its draft and checks the original upload before it accepts another file for that draft.

Trips offered replaces the separate Trip prices and Seasonal readiness screens. Use history export to choose up to ten records, then review the selection before downloading. The service status tabs show current availability, account limits, and the owner launch checklist.
