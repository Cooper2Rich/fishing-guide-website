# Launch preparation and non-secret account register

## November 3, 2026 owner approvals and launch scope

The owner's Phase 3 approvals supersede older content-approval blockers below:
- Rates approved, with call-to-book retained. The remote schedule matches $300 half-day / $650 full-day fishing bases, $200 electronics, and $75 / $200 additional-angler totals.
- FAQ, full terms and customer payment terms share one booking/cancellation/refund policy. Phone bookings are confirmed directly; online payments and automatic email remain unavailable.
- Seasonal calls and unconfirmed preferred-date requests are approved. Requests do not require published season dates; approval still requires configured dates/equipment and the approved service matrix.
- Existing license/lake wording and photo credits approved. Coming-soon biography/portrait and empty testimonials approved. Public testimonials and media are explicitly disabled in the launch config.
- Merchandise remains pending/coming soon. Migration acceptance is recorded in MIGRATION.md; no testimonials are promoted.

Use `wrangler.launch.jsonc` for the existing Worker/domain, full public entry point and live environment. Preserve `wrangler.admin.jsonc` as the preparation-wrapper configuration. Payment, mail and catalog capabilities remain disabled. Approval does not override provider or capacity guards.

Remote preflight found zero inquiries, both administrator roles provisioned, no Worker secrets and no usage-budget rows. Online intake therefore remains unavailable with a call-to-book fallback until a genuinely measured, continuously refreshed account-wide capacity process is configured. Managed intake verification removes the need for an operator-supplied signing secret (see the follow-up receipt). Never seed local fixture budgets or weaken freshness gates. Seasonal-request code support does not prove live acceptance.

Actual publication is recorded separately in a dated deployment receipt. Historical preparation statements below remain for provenance.

October 31 amendment: provider validation gates each capability, not whole-site
launch. Unpaid request intake stays open; Tyson checks `/guide/requests` DAILY
with no email alert. See [CAPABILITIES.md](CAPABILITIES.md) before enabling anything.

Status on October 19, 2026: **isolated preview; final cutover blocked**.
US-029A supplies preparation only. US-026 private preservation and selected isolated
staging are owner-authorized. Production promotion requires separate review. US-028 actual provider
validation remains owner-deferred and requires further authorization.
Original US-029 retains all final acceptance criteria and explicit owner launch
sign-off. Installing tools, supplying configuration, passing tests, completing this
register or preparing rollback does not grant that authorization.

This is an evidence/register document, not another implementation queue. The
remote Ralph PRD/progress remain the sole story state. No account, domain, price,
identity, bank check, recipient, content approval, import or deployment is attested
by this package. An absent original `.data` directory here means **unknown original
record counts and volatile inquiry custody**, never empty data.

## Service and ownership register

Business account ownership belongs to Tyson/business. Cooper may assist with
implementation and receive separately invited administrative access. That does
not grant ownership of business funds, identities or infrastructure recovery.
No actual account identifiers/recovery custodians have yet been verified here.
Use named individual logins and least-privilege invitations; never shared passwords.

| Approved component | Business/account owner | Separate administrator / implementer | Recovery owner and evidence still required | Evidence available now / capability |
| --- | --- | --- | --- | --- |
| TypeScript / Node 24 / npm 11 | Tyson/business owns site; no paid TypeScript service required | Cooper implements; repository access separately administered | Business repository custodian and independent restore access pending owner confirmation | Tracked `package.json`/lockfile and offline check; no hosting activation |
| Cloudflare Workers, D1, private R2 | Tyson/business; exact account/plan not attested | Cooper via scoped invite; exact role pending | Business-controlled recovery account, second factor, backup/export custodian pending; no key in this register | `wrangler.jsonc` has local preview bindings; live has no configured resources; native CPU/budget/restore proof pending US-028 |
| Google identity | Tyson owns Tyson identity; Cooper owns Cooper identity | Two separate stable subjects; Tyson-only business approvals; Cooper administrator role | Each identity has independent two-step/passkey and recovery method; business invitation recovery pending verification | Cryptographic offline role/session tests; actual identities, provisioning and role proof pending US-028 |
| Stripe deposit/refunds | Tyson/business, including bank/identity checks | Cooper scoped technical invite; exact permissions pending | Business financial/recovery custodian separate from website session; pending | Offline operation/webhook/payment fixtures only; no live deposits; actual lifecycle proof pending US-028 |
| Square Free merchandise | Tyson/business; exact plan/account pending | Separately invited catalog/technical administrator, pending | Business login, second factor and catalog/export recovery custodian pending | Safe cache/listing handoff implemented; real links, variants, stock, shipping/tax/returns and fulfillment unverified; no sales activation |
| Printful fulfillment | Tyson/business; funding/identity pending | Scoped technical/catalog invite, pending | Business funding and recovery custodian pending | No supplier order authorized; Square mapping, branded return links and controlled fulfillment proof pending US-028 |
| Resend sender/email | Tyson/business | Cooper scoped technical invite; exact role pending | Business domain/DNS and Resend recovery custodians pending | Durable offline outbox/status fixtures; verified sender/domain and controlled recipient delivery pending US-028; no real customer sends |
| Domain / registrar / DNS | Tyson/business; exact domain and registrar pending | Cooper assists via separate DNS invitation | Business renewal/billing and independent registrar recovery custodian pending | Initial registration price, annual renewal price, currency, checked date, renewal date, auto-renew payer and DNS custody all pending; preview only |

Keep account IDs, stable Google subjects, private recipient lists, recovery contacts,
credentials, backup locations and provider receipts in owner-controlled private
custody. This tracked register records only role/status and a reviewed non-secret
evidence reference when authorized later. Never paste keys, email addresses,
customer rows, raw webhook payloads or recovery codes into Git, chat or reports.

## Readiness checklist and exact remaining gates

All rows below are **pending owner/external evidence**, even when the implementation
column passes. Tyson/business signs off business facts; the implementer collects
technical evidence within explicit authorization. A checked box in a private copy
cannot enable a service. Final capability decisions remain original US-029.

| Gate / accountable owner | Available implementation evidence | Required resolution before capability | Safe current state |
| --- | --- | --- | --- |
| Domain and sender — Tyson/business, Cooper assists | Preview isolation and sender configuration guards | Exact domain/registrar, checked initial/annual renewal costs, payer/dates, DNS custody, verified sender and owner approval | Separate preview; no public address or customer sends |
| Identity and recovery — Tyson and Cooper | Offline signed-token, stable-subject, permission/session/CSRF tests | Actual two identities, correct roles/invites, two-step/passkeys and independent recovery attestation; US-028 role proof | No production administrator access attested |
| Provider accounts — Tyson/business | Fail-closed adapters and durable operation keys | Business-owned scoped accounts, bank/identity checks, invitations and authorized sandbox scope | Corresponding live provider unavailable |
| Public content/terms/rates — Tyson/business | Approved rate matrix in code, immutable quotes and draft terms | Explicit live-rate, privacy/booking/cancellation/refund terms review | No live deposit collection; drafts do not imply legal approval |
| Seasonal and trip details — Tyson | Versioned dates/equipment validation and complete approval forms | Actual seasonal windows, approach/equipment; each approval's hours/meeting/gear/personal-gear permission | Unconfigured seasonal call-only; incomplete approval refused |
| Story and images — Tyson | Original source register, footer attribution, hidden drafts/empty collections | Personal story/portrait, genuine testimonials, publication rights and each photo/story approval | Unapproved entries hidden; intentional empty/coming-soon states |
| TPWD and lake access — Tyson/business; implementer checks sources | Existing official links and no invented access promise | Current official TPWD/lake guidance checked at intended launch date; provenance/crop/license review and owner copy approval | Related copy remains review-gated; this preparation makes no new legal assertion |
| Merchandise — Tyson/business | Approved-reference cache, freshness/expiry and unsellable fallbacks | Real Square published IDs/URLs/photos/variants/stock; Free-plan US50/DC shipping, tax, returns/contact and pickup if enabled; Printful mapping/funding; controlled stocked/supplier/mixed totals/branding/return links | Coming-soon/unpurchasable until verified; layout fixtures are synthetic |
| Stripe native behavior — implementer with owner sandbox authorization | Offline renewal/payment/refund/race tests | US-028 actual 31-minute/72-hour, day-two/day-three payment, proactive final-window renewal, concurrent/lost-response/expiry/payment races, signed-event matching, refunds and reconciliation | No live charges/refunds; offline events are not provider proof |
| Google/Resend native proof — implementer with owner authorization | Offline auth and outbox/delivery/retry tests | US-028 actual approved role matrix and controlled verified-domain/test-recipient delivery; no real customers | No production login attestation or real customer mail |
| Capacity and recovery — implementer; owner reviews limits/custody | Actual local D1/R2/cap tests, bounded snapshots, isolated later deletion/payment replay | US-028 native Worker CPU, account-wide outside use/budgets/overage settings, measured backup/restore and 72-hour/final-window cost fit; owner weekly encrypted off-provider copy and recovery drill/custody | Unknown/stale/capped measurements refuse affected new work; no paid upgrade or zero resets |
| Original migration — implementer + Tyson/business | Separate production tree; Java and source PRD preserved | **US-026 authorized for private staging**: review the [private migration result](MIGRATION.md), exact inventory/backup/selected isolated import/exclusions/counts, historical unpaid semantics and unknown historical volatile inquiry custody; no production promotion | Available originals privately preserved; selected isolated staging only; no live inbox available, historical inquiry custody unknown |
| Rollback and final evidence — implementer + owner | [Code/assets rollback](ROLLBACK.md), [isolated recovery](RECOVERY.md), [verification map](VERIFICATION.md) | Actual compatible prior deployment/schema/asset references, current D1/R2 preservation and later event/deletion reconciliation; final revision evidence; US-026/028 accepted and explicit US-029 sign-off | Final cutover blocked; no deployment references invented |

## Repeatable offline evidence report

From the repository root using Node 24/npm 11:

```sh
npm --prefix production run readiness
npm --prefix production run readiness:check
```

`readiness` only hashes allowed public source/assets and the known local receipt/log,
then prints an explicit safe JSON projection. Capability states are required
conservative states, not a probe of any running instance/account/environment. It does not inspect environment
credential values, provider proofs, customer databases/exports, original `.data`,
R2 objects or account dashboards. It never contacts providers, deploys or imports.
`readiness:check` first executes exactly `npm --prefix production run check`, captures
the combined local output privately and binds its result to inputs before/after.
It does not run the browser or Java suite. It may take several minutes; the private
log is `.codex/ralph/logs/us029a/check.log`. Receipt and `input-hashes.json` are in
that ignored directory; keep it private and outside Git. No arbitrary path/proof,
configuration or launch-enable argument is accepted.

The source fingerprint is SHA-256 of a sorted path-to-byte-hash map covering
production source, tests, scripts, migrations, public assets, named public
configuration/lockfile/docs, Java source/resources, root README/pom, `.gitignore`
and the source PRD. Newly added files in those source directories are included;
ignored runtime/evidence files and Ralph queue/progress are excluded. Source files
must be regular files. The report distinguishes `working-tree-candidate` from
`committed-inputs`; its Git revision is the current baseline HEAD, not a claim that
uncommitted candidate bytes already exist in that commit.

Missing/malformed/future receipts, missing/changed logs, failed checks or changed
source bytes cannot pass the implementation evidence status. There is no wall-clock
expiry for unchanged offline implementation bytes; current owner/provider facts
must be reverified at launch. After the parent commits identical candidate bytes,
the report can reuse that check by exact source fingerprint, disclosing both the
checked revision and current revision as `identical-inputs-at-current-revision`.
Any included source change needs a new check. A local receipt/hash proves an
integrity association, not an independently trusted attestation or authenticity.

Exit 0 means only current passing offline check evidence. Exit 1 means evidence is
missing/invalid/stale/mismatched/failed or reporting failed. **Both outcomes keep
`finalCutover: blocked`**, with US-026 authorized for private isolated migration review and US-028 requiring further authorization. CI must
never treat exit 0 as a launch signal. The tool has no activation evaluator and
cannot change story state. Future external evidence and owner decisions require
human review under US-028/029, not additional configuration flags here.

US-027 browser/Java evidence may be reused only after comparing its exact source
hash manifest with relevant unchanged inputs and retaining accepted revision,
artifact hashes, scope and limitations. Its 250-test check does not cover this new
tool; the US-029A check must cover the final candidate. The accepted US-027 browser
run covers 125 receipts/124 visual states and native 200% zoom; Java packaging and
startup passed, while historical Java regression remains 21 tests: 10 pass, 10 fail,
1 error. See [VERIFICATION.md](VERIFICATION.md). No UI/runtime changes are made by
this package, so unchanged browser inputs need no repeat exercise.

## Publication receipt — November 3, 2026

- Published the full public Worker to `tysonrichoutdoors.com`, version `8158489e-2551-4672-9c50-488021d4eb41`, using `wrangler.launch.jsonc`. This deployment contains the working-tree candidate; no Git commit or push was made. Public information can be indexed; private routes and request forms retain noindex.
- Updated the read-only public preview; Pages deployment `648643ec.tyson-public-review.pages.dev`. The canonical preview FAQ was read back and contains the shared approved terms.
- Preserved a private pre-launch D1 export under `.tools/cloudflare-admin/` before applying migrations 0020 and 0021. Subsequent remote migration listing reports none pending. Export SHA-256: `3a64a50b36f0109ed83499f85467e37a4a3410ac540cbbfb7cdc51acf5582142`. Existing D1 and R2 bindings were retained.
- HTTP readback passed for home, rates, call-only intake fallback, FAQ, booking terms, privacy, seasonal trips, biography fallback, empty testimonials, coming-soon merchandise, administrator sign-in, robots and photo credits. Live health confirms disabled payment/mail/commerce providers; public testimonial media returns 404. No customer submissions, sign-ins, charges or emails were performed.
- Typecheck, lint, 59 focused regressions, a final 20-test content/customer verification and Worker/Pages build/package checks passed. The initial 300-test run had 8 failures: 2 seasonal expectation changes were corrected and pass focused reruns; remaining failures involve Windows symlink/file-mode permissions and an absent private backup-evidence output directory. Do not describe the entire suite as passing.
- Online request acceptance remains unavailable: no signing secret or measured capacity budgets were provisioned. Phone bookings are the operational launch path. Seasonal request support is implemented and tested, but must not be represented as live submission capability.

## Managed verification and search discovery — November 3, 2026

- Migration 0022 adds environment-isolated server-managed intake verification material. With `MANAGED_INTAKE_ENABLED=true`, a cryptographically random value is generated and retained server-side when no explicit `INTAKE_SECRET` is configured. Signed browser intent, same-origin checks, private receipts and IP abuse hashing remain required. This removes manual key provisioning; requests are not unsigned. Preserve private database backups: losing or rotating the value invalidates existing browser tokens and receipts.
- Unknown, stale or paused capacity keeps call-to-book visible instead of presenting an unusable form. SQL admission repeats checks at the write boundary. No fixture budgets, email, payments or customer submissions are authorized by this change.
- Production serves `/sitemap.xml` and advertises it in `/robots.txt`. Substantive public pages use fixed production canonical URLs. Private routes, receipts, forms and empty/coming-soon pages are excluded from the sitemap. Preview remains noindex.
- Sitemap publication is not Search Console submission or proof of Google indexing. An authenticated owner must verify the property, submit the sitemap and optionally request homepage indexing. Search-engine timing remains external.
Follow-up deployed as Worker version `269ca1f5-8bb0-4c35-abe2-b07547eb0326`; preview deployment `ad530074.tyson-public-review.pages.dev`. Remote migration 0022 and private before/after backups completed. Live readback confirms initialized managed verification (without exposing it), zero capacity-budget rows, zero inquiries, a 12-URL sitemap, crawlable homepage and call-to-book fallback. All 46 focused regressions, typecheck, lint and Worker/Pages build passed. Search Console submission was not performed; no customer request, email or payment was sent. Private detailed receipt: `.tools/cloudflare-admin/managed-intake-2026-11-03-receipt.json`.

## Publication receipt — November 5, 2026

- Published `main` at `a54892c` (PR #3, including PR #2) to `tysonrichoutdoors.com` as Worker version `2ff0018f-2c8f-409e-ab7e-b43aae9d866d`, using `wrangler.launch.jsonc`. The previous version, and the rollback target for this code-and-assets change, is `269ca1f5-8bb0-4c35-abe2-b07547eb0326`. No migrations were pending; D1, R2 and provider settings were unchanged.
- Before deploy: 310/310 production tests, typecheck, lint and a live-config Worker dry run passed. The read-only Pages preview was not updated; its packaging step failed on a locked local `dist` file.
- HTTP readback returned 200 for public pages, robots, sitemap and `/api/health`; `/guide` returned 401. The lake card pan measured 1.2s on the live site. `/merch` and `/lakes/other-texas` are served by separate handlers and keep the previous heading. No customer submissions, sign-ins, charges or emails were performed.
