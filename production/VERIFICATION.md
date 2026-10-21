# Preview verification and launch boundaries

This is the P-004–P-030 verification map for the separate production preview.
The approved business contract remains [the PRD](../docs/PRODUCTION-WEBSITE-PRD.md).
Offline SQLite/D1, synthetic RSA identities and synthetic provider results verify
application behavior. They do **not** establish native provider compatibility,
account configuration, delivery, fulfillment, free-plan CPU feasibility or launch readiness.

## Repeatable offline checks

From the repository root, Node 24 / npm 11:

```sh
npm --prefix production run check
```

This runs typecheck, lint, all native Node tests (including actual local D1/R2
integration tests), and an offline Wrangler dry-run build. It neither deploys nor
contacts payment/mail/catalog providers. Existing browser fixtures use synthetic
in-memory records and production handlers; they never open the Java `.data` folder.

The provider transport regression also runs the actual bundled adapters inside
local workerd, using intercepted synthetic responses with no external provider
requests. It covers default global fetch, valid Stripe/mail/catalog/identity
responses, and reachable redirect targets with exactly one outbound hop and no
credential forwarding. Worker requests use manual redirects and explicitly reject
non-success statuses; Node-only transport mocks cannot establish Worker runtime
compatibility or native account readiness. Authenticated payment forms and validated
checkout redirects alone permit the fixed Stripe checkout host in form-action;
other pages, denied records, errors and arbitrary redirect locations stay self-only.

For the integrated browser acceptance, supply an **already installed** Playwright
module and Chromium with its system dependencies. On Linux with an X display:

```sh
PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs \
  xvfb-run -a -s "-screen 0 1920x1200x24" node production/scripts/verify-preview.mjs
```

The script owns loopback Wrangler on 8787 and each disposable fixture on 8788,
refuses occupied ports, blocks browser requests outside loopback, and stops its
owned process groups in `finally`. It does not install tools or enable providers.
Screenshots, synthetic CSV, metrics and server logs go to ignored
`.codex/ralph/logs/us027/` (`PREVIEW_EVIDENCE_DIR` overrides the destination).
`PREVIEW_ONLY=booking,staff` selects focused fixture work; only an invocation
without this variable and without `PREVIEW_SKIP_PUBLIC` is the integrated gate.
The test fails on document overflow, unexpected server failures, broken public
images, incorrect transitions/permission results, changed old quote snapshots,
unsafe selected CSV or missing native zoom behavior. Browser controls and form
submissions operate rendered HTTP responses; source-string assertions are not a
substitute for these lifecycle checks.

Native 200% coverage uses an unpacked local verifier extension calling Chromium's
`chrome.tabs.setZoom(tabId, 2)` in a headed browser, rather than CSS zoom, mobile
emulation or pinch scaling. The receipt must show DPR 2 and half-width CSS viewport inside the
1440-wide window. Native zoom screenshots use the CDP compositor at the visible physical viewport
(`fromSurface: true`, `captureBeyondViewport: false`), preserving the uncropped
1440-pixel image. The normal 320/768/1440 captures use DPR 1. Automated rendering
checks accompany visual review of representative screenshots; they are not an
accessibility certification or testing on a physical touch device.

## Requirement map

| PRD | Offline behavior and evidence | Remaining external/content boundary |
| --- | --- | --- |
| P-004 | Wrangler public matrix checks headings/brand/layout at 320/768/1440; booking/deposit captures distinguish request, approval and confirmation. `public-pages.test.ts`, `deposits.test.ts`. | Business visual/content sign-off. |
| P-005 | All canonical routes and seven ordered tabs in Wrangler; protected routes and denied identities in staff fixture. `public-pages.test.ts`, `staff-auth.test.ts`. | Actual Google identities and roles. |
| P-006 | Loaded-image checks, byte hashes vs Java assets/source register, footer credits/crop disclosure; no client-trip claim for representative family image. | Tyson supplies/approves replacement original content; recheck provenance at launch. |
| P-007 | Domain/service matrix and server invalid-combination tests; browser four-angler bass selection, call-only seasonal fallback and electronics page. `domain.test.ts`, `booking.test.ts`, `readiness.test.ts`. | Tyson seasonal dates, equipment and per-trip arrangements. |
| P-008 | Keyboard FAQ, gallery next/reduced-motion/no-script/empty/single states and protected photo editor. `testimonials.test.ts`, `testimonial-d1.test.ts`. | Actual stories/photos and publication permission; portrait/story remain unpublished. |
| P-009 | Browser edits rates, verifies existing request/approval quote unchanged and new public estimate changed; $500 four-angler quote. `prices.test.ts`, `prices-d1.test.ts`. | Owner approves live rates. |
| P-010 | No-script native invalid-phone correction, accepted receipt, duplicate replay with one record/no hold/Tyson-only outbox; SQLite atomic rollback tests. `booking*.test.ts`. | Real intake capacity/account measurements and staff alert delivery. |
| P-011 | Recommendation rules, durable receipt/replay and conversion-link tests. `recommendation.test.ts`. | Actual feasibility discussion and Tyson approval before conversion/payment. |
| P-012 | Native Tyson approval and calendar hold; second overlapping approval rejected; Cooper approval denied. `calendar*.test.ts`, `approval*.test.ts`, `phone*.test.ts`. | Real Google identity and Stripe provisioning; actual trip hours/meeting/gear. |
| P-013 | Browser requested→approved→verified confirmed; pending event stays unconfirmed. Idempotent audited invalid/race transitions in workflow tests. | Provider verification and recovery under native transport. |
| P-014 | Private no-script token exchange, synthetic $75 checkout handoff, pending/paid/replayed events and $225 balance. `stripe*.test.ts`, `deposits*.test.ts`. | Stripe sandbox signed events/session/amount/currency matching; live deposits disabled. |
| P-015 | Stable link day-two renewal, proactive final session and final 29 minutes, actual original expiry; 31-minute/72-hour/race/outage cases in `checkout-lifecycle.test.ts`, `checkout-d1.test.ts`. | Native sandbox lifetime/final-window/recovery proof in US-028. |
| P-016 | Browser $300 less $75 shows $225; audited direct-collection/phone SQL/HTTP tests never call charge provider. `balance-http.test.ts`, `phone*.test.ts`. | Tyson direct collection and manual phone arrangements. |
| P-017 | 48-hour ±1-second, receipt-time, guide precedence, transfer/refund invariants and provider-result handling. `changes.test.ts`, `change-money*.test.ts`. | Native Stripe refund/event proof, owner customer-service terms. |
| P-018 | Outbox no pre-approval/customer acknowledgement and no Cooper alert; delivery retry/dedupe/redaction/reminder tests. `mail*.test.ts`. | Domain/sender verification, controlled Resend recipient delivery and account allowances. |
| P-019 | Browser native private-link exchange, expired access/role guards; hash/scope/reissue/revoke tests. `customer*.test.ts`. | Actual account recovery procedures and two-step verification. |
| P-020 | Browser loaded representative layout image, ready/stale/expired/empty no-script merchandise states at all widths. `merchandise*.test.ts`. | Real published Square product IDs/photos/URLs/variants; layout fixture is visibly synthetic. |
| P-021 | Merchandise configuration gates, safe cache and no local cart/checkout; fixture does not follow provider links. | Owner Square Free shipping/tax/returns/US-only/stock, Printful mapping/funding and controlled stocked/supplier/mixed fulfillment proof. |
| P-022 | Browser protected original quote/archive/unarchive/history/export; role/CAS/search/pagination tests. `workspace*.test.ts`. | Actual account invitations and provider dashboard access. |
| P-023 | Browser selected-scope CSV review/download, formula escaping and secret exclusion. `privacy*.test.ts` covers recent sign-in, stale review and financial-blocked staged deletion. | Owner retention/legal review and encrypted private export custody. |
| P-024 | Browser lower/unknown budget phone/pause status; actual D1 atomic caps and scheduler query ceiling. `operations*.test.ts`, `service-status*.test.ts`. | Account-wide allowances including outside use, paid-overage settings and measured native CPU/cost proof. |
| P-025 | Actual keyboard/native forms, no JavaScript, touch tap, reduced-motion timer pause, measured responsive layouts and native 200% zoom. `worker.test.ts`, `staff-auth.test.ts`. | Actual Google two-step/recovery setup; public privacy/terms review; physical-device testing as desired. |
| P-026 | Actual local D1/R2 snapshot/photo/retention/isolated restore/later deletion/payment replay tests. `backups*.test.ts`; [recovery instructions](RECOVERY.md). | Provider CPU/account fit, owner weekly encrypted off-provider copy and recovery drill/custody. |
| P-027 | Actual schema/FK/immutable snapshot/CAS/idempotency integration tests; distinct archive/financial/calendar/outbox states. `storage.test.ts` plus workflow D1 tests. | Native provider outcome authority remains external. |
| P-028 | Production remains separate; Java/assets/source preservation manifests and remote Java regression/build receipts. | **US-026 private preservation and isolated staging are owner-authorized.** Available original `.data` privately preserved, selected default rates copied into isolated staging with exclusions/counts; [migration evidence boundary](MIGRATION.md). No live inbox available; historical volatile inquiry count/custody unknown. No production promotion or cutover accepted. |
| P-029 | Operator status and this gate register name required owner inputs and conservative fallback. `service-status.test.ts`, `readiness.test.ts`. | Every gate below and explicit owner launch sign-off. |
| P-030 | Full production check plus reproducible integrated browser and Java result ledger tied to exact source hashes. | Native sandbox verification and migration/owner launch review remain US-026/028/029. |

## Capability gates before activation

| Owner | Required evidence | Current safe state |
| --- | --- | --- |
| Tyson/business with Cooper | Exact domain, registrar and checked initial/renewal cost; DNS and verified Resend sender. | Isolated preview, no real customer sends. |
| Tyson and Cooper | Two approved stable Google subjects, recovery methods, two-step/passkeys, correct invitations/roles. | Google auth disabled; only local synthetic RSA fixture identities. |
| Tyson/business | Scoped provider accounts/credentials, bank/identity verification and administrative invitations. | Providers disabled, no live calls/charges/mail/supplier orders. |
| Tyson/business | Public privacy/booking/cancellation terms and refund policy approved. | Preview terms draft; no live deposits. |
| Tyson | Seasonal windows/equipment and exact approval hours/meeting/personal gear. | Seasonal call-only until configured; incomplete approvals refused. |
| Tyson | Personal story/portrait, genuine testimonials, original content and photo/story permissions. | Intentional empty/coming-soon pages; demo visibility preview-only. |
| Tyson/business | Square published links/photos/stock/variants, Free shipping profiles/tax/returns/contact, pickup instructions if enabled; Printful mapping/funding. | Unsellable items/coming-soon; synthetic layout photo is not product proof. |
| Implementer, reviewed by owner | US-028 native sandbox: Google role/session, Stripe 31-minute/72-hour renewal/final-window/races/refunds, Resend controlled delivery, Square/Printful fulfillment and account-wide CPU/budget/backup proof. | Offline evidence only; live workflows unavailable. |
| Tyson/business with implementer | Current TPWD/lake access wording and photo provenance reviewed at launch. | Existing official links; no new legal/access promise inferred from tests. |
| Implementer and Tyson/business | US-026 original inventory/private backup/volatile inquiry custody/selected import counts; account/export/recovery register; rollback preserving new data; US-029 explicit launch sign-off. | US-026 private isolated migration authorized; historical inquiry limitation remains for future promotion review. No production promotion, public cutover or deployment. |

## Java preservation and baseline regression

The Linux equivalent of the documented `mvn verify` runs on JDK 21 with
`DEMO_BROWSER_EXECUTABLE` pointing at installed Chromium and `DEMO_DATA_DIR`
pointing at a fresh private temp directory. Never point this verification at an
original demo data directory or stop an original demo to run it.

At baseline `8ef4f313aae45e86067f556c5e339da1f974ae13`, JDK 21 compilation succeeded;
`mvn verify` ran 21 tests: 10 passed, 10 failed and 1 errored. Existing assertions
expect five navigation tabs rather than seven, old dropdown destinations, an old
stylesheet filename/home heading and earlier service/receipt text; the touch test
times out waiting for the removed dropdown. These are disclosed baseline failures,
not a passing regression suite. The root README already warns that navigation tests
predate the direct-tab update. Java source/tests are preserved; this story does not
repair the historical Java assertions. Separately `mvn -DskipTests package` succeeds
and produces the runnable JAR; build success does not imply regression success.
Raw reports are in `target/surefire-reports/`, copied into the ignored story evidence.

The current-candidate source/diff hashes, exact commands/results, process cleanup,
image comparison, Java preservation and browser metrics are in
`.codex/ralph/logs/us027/US027-evidence.md` and its referenced JSON/log files.
They describe this checkout, not evidence from an unavailable earlier cloud host.

## Offline launch preparation

[Launch/account register](LAUNCH.md) records exact owner/provider/migration gates
and `npm --prefix production run readiness` / `readiness:check` evidence commands.
[Operational rollback](ROLLBACK.md) preserves current D1/R2 and new production
records; isolated disaster recovery remains separate in [RECOVERY.md](RECOVERY.md).
Passing offline checks cannot approve launch. US-026 private isolated migration is authorized; production promotion needs separate review; US-028 remains deferred
for further authorization; final activation remains original US-029.
