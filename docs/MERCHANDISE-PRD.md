# Product Requirements Document: Stripe and Printful merchandise

- **Status:** Blocked
- **Source:** Owner-confirmed interview, November 7–8, 2026; [ADR-0001](adr/0001-stripe-merchandise-payments.md); [task breakdown](MERCHANDISE-TASKS.md).
- **Last updated:** 2026-11-09
- **Meaning of status:** Product scope is confirmed. This is not yet a Ralph execution contract: test seams and the breakdown were confirmed on November 9, 2026; integration spikes remain. Missing future acceptance tests are expected before TDD; real-provider evidence remains a separate release gate. Do not start implementation or publish issues from this document without a separate request.

## Objective

Replace the production Square merchandise experience with a website-managed catalog/cart, Stripe-hosted guest payment, and Printful-only fulfillment behind Tyson's manual production approval. Build independently testable workflows without changing trip commerce or enabling any live provider. Public purchasing remains disabled until a separately authorized, evidenced release.

This supplement governs new merchandise work. Preserve the legacy `PRD.md` requirement identifiers and Java implementation history. ADR-0001 supersedes Square-specific merchandise choices in the production PRD, decisions, and runbooks; historical Square code is current-state evidence, not the desired checkout architecture.

## Current state and evidence

- `production/src/merchandise.ts`, `merchandise-view.ts`, `merchandise-http.ts`, `square.ts`, and migration `0018_merchandise.sql` implement a Square reference showcase, not a local cart or merchandise order ledger. Cache freshness and exact Square photo/listing restrictions are provider-specific and must not be copied as Printful requirements.
- `production/src/stripe.ts` validates preview-only trip deposits, including a fixed 7,500-cent amount and booking/approval metadata. `stripe-operations.ts` and `stripe-webhook.ts` are tied to those records. They are not generic merchandise payment adapters.
- `production/src/customer-access.ts` authorizes trip records. Reusing its cryptographic patterns must not grant merchandise tokens access to trip records or the reverse.
- `production/src/staff-auth.ts` supports distinct Tyson/Cooper roles and server-side CSRF/session checks. `storage/outbox.ts`, `mail-delivery.ts`, and `scheduled-budget.ts` provide bounded durable-work patterns, with trip-specific assumptions requiring review before reuse.
- Existing tests include merchandise cache/security/D1 cases, Stripe deposit/refund cases, customer access, capacity, mail, and scheduled work. Passing them does not prove the new flow exists.
- `production/CAPABILITIES.md` and `LAUNCH.md` retain disabled-provider launch behavior. No account configuration, actual shipping eligibility, tax registration, funding, or Printful production was verified in this interview.

## Scope

- **Permitted repository changes:** Future implementation may change `production/src`, add forward-only `production/migrations` files and tests/fixtures, update merchandise assets and documentation, and extend environment/config declarations without activating providers. Reuse small proven primitives, not trip-specific financial semantics.
- **Preserved behavior:** Trips, deposits, booking/refund policies, unpaid inquiry intake, existing administrator authentication, private testimonial media, unrelated photos, historical migrations, privacy/export/recovery, and independent provider gates. Do not alter existing Stripe deposit amounts or silently reinterpret old Square references/orders as new products or paid purchases.
- **External side effects:** None authorized. No provider provisioning, account login, DNS, tax registration, credentials, mail delivery, supplier charge, refund, deployment, branch, commit, push, issue publication, or paid subscription is authorized by this planning approval.
- **Launch scope:** 2–4 product styles, selected later; variants are sizes/colors, not extra product styles. Printful makes/ships all launch products. USD, 50 US states/DC where each product is eligible, no pickup, international destinations, discounts, gift cards, personalization, or customer accounts.

## Non-goals

- Reviving the Java shop, Square checkout, Tyson-stocked inventory, mixed-stock fulfillment, custom card entry, automatic production approval, or automatic paid replacements.
- Creating a competing artwork designer or inventory authority; Printful owns designs and fulfillment variants.
- Building a general marketplace, accounting/tax-filing system, customer membership service, or guaranteed delivery-date engine.
- Enabling trip Stripe payments or trip email as a side effect of enabling merchandise.
- Treating synthetic evidence, a configured key, a provider URL, or an approved design as permission to sell.

## Requirements

### REQ-201 — Publish an owner-approved launch catalog

- **Statement:** Only Tyson-approved product revisions appear in the public launch catalog.
- **Rationale:** Maintain website merchandising without transferring fulfillment ownership from Printful.
- **Depends on:** None

#### Acceptance criteria

- [ ] Designs and fulfillment variants stay in Printful; the protected website editor manages featured selection, descriptions, approved photos/size guides, retail USD prices, and publication. Cooper may prepare drafts; publication/price changes require a server-verified Tyson action.
- [ ] A product revision pins exact Printful store/product/variant identities, media permission, sizes/colors, and prices. A provider mapping change invalidates affected readiness; no guessed mapping or public raw provider response is accepted.
- [ ] Launch activation accepts 2–4 distinct approved styles. Draft/test styles never leak into production. Fewer currently purchasable styles after a product is paused is not permission to invent replacements.
- [ ] Historical Square references remain historical; removing the Square purchasing path does not erase its audit records or enable legacy checkout URLs.

#### Verification

- **Command:** `node --test production/test/merch-catalog-cart.test.ts`
- **Pass condition:** Exit 0; Tyson/Cooper, draft/public, price-revision, mapping-change, 1/2/4/5-style, and legacy-link cases execute with zero skipped tests.
- **Evidence:** Named REQ-201 TAP results plus published/draft response assertions.

### REQ-202 — Price a multi-selection cart on the server

- **Statement:** Checkout uses the server's validated cart snapshot rather than browser-supplied amounts.
- **Rationale:** Support multi-item guest shopping without price or variant tampering.
- **Depends on:** REQ-201

#### Acceptance criteria

- [ ] Customers can add/change/remove multiple product/size/color/quantity selections. Checkout revalidates each published variant, USD price, quantity, destination eligibility, and availability.
- [ ] Negative, fractional, overflowing, forged, archived, or unmapped selections cannot create a payable session. Integer cents and checked arithmetic are required.
- [ ] Define finite cart/quantity/body-size limits in implementation before exposing endpoints; test below/at/above each boundary. A changed price or cart requires a new customer-visible quote before payment.
- [ ] Shopping is guest-only; no discount code, gift-card, personalization, or customer registration interface is exposed.

#### Verification

- **Command:** `node --test production/test/merch-catalog-cart.test.ts`
- **Pass condition:** Exit 0; REQ-202 tampering, multi-selection, boundary, and repricing cases execute with no skips.
- **Evidence:** TAP results and request/response assertions without customer data.

### REQ-203 — Quote destination-specific shipping before payment

- **Statement:** Each payable cart has a verified destination-specific Printful shipping quote without customer markup.
- **Rationale:** Hosted Stripe Checkout cannot dynamically recalculate Printful shipping from its address form.
- **Depends on:** REQ-202

#### Acceptance criteria

- [ ] Collect the destination on the website, validate US state/DC and product eligibility server-side, request a bounded supplier estimate, and display shipping separately without markup. Unknown eligibility, quote failure, or incomplete asynchronous costs block checkout rather than default to zero.
- [ ] Bind the quote to cart revisions, normalized destination, supplier/service, currency, shipping amount, timestamp, and a finite expiry. Cart/destination changes invalidate it. Do not represent an estimate as a supplier price guarantee.
- [ ] Integration task M-00 must prove compatible quote/Checkout expiry and shipping-address handling using the supported provider API; document exact TTL/boundaries before the dependent quote/Checkout slice. Reject an unsafe expiry rather than silently extending the quote.
- [ ] A paid order with a genuinely different shipping destination is blocked from fulfillment and enters full cancellation/refund. Define canonical equivalence for formatting-only changes; never silently alter the destination, charge more, or submit the wrong address.

#### Verification

- **Command:** `node --test production/test/merch-quote-checkout.test.ts`
- **Pass condition:** Exit 0; REQ-203 eligible/ineligible destinations, zero-vs-unknown shipping, expired/changed quotes, equivalent/mismatched addresses, and provider failure cases pass without skips.
- **Evidence:** Synthetic bounded quote fixtures and named TAP results; no actual provider claim.

### REQ-204 — Calculate configured customer tax

- **Statement:** A payable merchandise session uses verified Stripe Tax configuration for its customer tax.
- **Rationale:** Customer tax collection is separate from Printful's supplier-side tax.
- **Depends on:** REQ-203

#### Acceptance criteria

- [ ] Require owner/business-reviewed registrations and product tax classifications before sales; show tax and final total before payment. Tax failure or unknown required configuration blocks checkout.
- [ ] Valid zero tax is distinguishable from missing tax computation. Pin customer tax treatment to the paid snapshot; never use supplier tax as the customer's tax result.
- [ ] Account for separately approved Stripe Tax usage fees in readiness/cost review; do not subscribe, register, file, or enable tax services in offline implementation.

#### Verification

- **Command:** `node --test production/test/merch-quote-checkout.test.ts`
- **Pass condition:** Exit 0; REQ-204 valid zero/nonzero tax, missing registration evidence, provider failure, and supplier-tax separation cases pass.
- **Evidence:** Tax fixtures, exact integer totals, and TAP results.

### REQ-205 — Create a merchandise-scoped hosted Checkout session

- **Statement:** Each payment attempt creates at most one authorized Stripe-hosted merchandise Checkout session.
- **Rationale:** A browser retry must not create extra charges or reuse trip-deposit semantics.
- **Depends on:** REQ-203, REQ-204

#### Acceptance criteria

- [ ] Guest Checkout displays server-selected merchandise, shipping, tax, final USD total, cancellation/returns terms, and the approval wait. No later customer charge is permitted.
- [ ] Persist the immutable attempt, provider idempotency identity, expected amounts/address/cart/version, and return origin before sending. Duplicate or unknown-outcome calls recover that attempt rather than mint another payment session.
- [ ] Metadata and webhook routing distinguish merchandise from trips. Restrict provider URLs/return origins; leave trip deposit amount/metadata/validation unchanged.
- [ ] Unavailable services/capacity/configuration refuse session creation; browsing remains available. A success URL alone cannot mark payment received.

#### Verification

- **Command:** `node --test production/test/merch-quote-checkout.test.ts`
- **Pass condition:** Exit 0; REQ-205 replay, lost-response, forged price/metadata/origin, disabled-provider, and trip-isolation cases pass.
- **Evidence:** Fake transport call counts, durable operation assertions, TAP results.

### REQ-206 — Accept only verified merchandise payment facts

- **Statement:** An order becomes paid only from authenticated, matched Stripe payment facts.
- **Rationale:** Prevent forged receipts, duplicate orders, and release on unpaid sessions.
- **Depends on:** REQ-205

#### Acceptance criteria

- [ ] Verify raw webhook authenticity, account/environment/API expectations, event identity, merchandise attempt, payment identity, currency, and amount components before state changes. Browser claims and unmatched events do not count as payment.
- [ ] Duplicate/out-of-order events are durable and idempotent; a replay cannot create another order, reset its deadline, undo cancellation, or change a paid snapshot.
- [ ] Late payment on an expired/superseded attempt is retained for reconciliation/refund and never releases goods. Delayed webhook processing uses verified provider payment time, not arrival time, for the review deadline; if already overdue, do not grant a new review window.
- [ ] Preserve trip event validation; shared endpoints explicitly dispatch namespaces instead of broadening trip acceptance rules.

#### Verification

- **Command:** `node --test production/test/merch-quote-checkout.test.ts`
- **Pass condition:** Exit 0; REQ-206 invalid signature, wrong account/environment/amount, replay, late event, delayed processing, and unrelated-trip cases pass.
- **Evidence:** Signed synthetic events, immutable order/deadline assertions, TAP results.

### REQ-207 — Preserve order facts across lifecycle changes

- **Statement:** Each paid merchandise order retains its immutable purchase snapshot.
- **Rationale:** Catalog edits must not rewrite what a customer bought.
- **Depends on:** REQ-206

#### Acceptance criteria

- [ ] Snapshot product/variant identities and names, quantities, unit prices, shipping/tax/total, destination/contact details, policy revisions, payment identity, paid time, and review deadline.
- [ ] Record distinct payment, approval, supplier submission/acceptance/production, shipment, cancellation, and refund facts; do not compress them into a misleading single paid/completed flag.
- [ ] Audit revisions identify actor/time/operation without exposing PII publicly. Product removal does not remove outstanding orders, refunds, or reconciliation work.

#### Verification

- **Command:** `node --test production/test/merch-order-lifecycle.test.ts`
- **Pass condition:** Exit 0; REQ-207 post-purchase edits/removal, restart persistence, and state-label cases pass.
- **Evidence:** Before/after snapshots, durable event assertions, TAP results.

### REQ-208 — Expire unapproved orders at the promised deadline

- **Statement:** An unapproved paid order automatically cancels at its original review deadline.
- **Rationale:** Customers must not wait indefinitely for Tyson's initial review.
- **Depends on:** REQ-207

#### Acceptance criteria

- [ ] Deadline is 5 p.m. America/Chicago on the second business day after the local payment date, excluding weekends and US federal holidays. Proposed calendar convention: observed federal holidays, including adjacent-year New Year observance; resolve in M-00 before coding and preserve fixtures.
- [ ] Show the exact deadline before payment as the rule, then on the paid receipt, order link, workspace, and pending-approval message as an actual timestamp. Calendar/DST boundaries never become fixed 48-hour arithmetic.
- [ ] At deadline, fence new initial approval/submission, atomically enqueue cancellation/full refund plus customer/Tyson notices, and prevent future release. Replays, retry delays, or scheduler downtime never extend the deadline.
- [ ] Approval immediately before/at/after deadline races with timeout under database fencing; only one compatible outcome wins. Already released/unknown supplier attempts must be reconciled rather than blindly refunded.

#### Verification

- **Command:** `node --test production/test/merch-order-lifecycle.test.ts`
- **Pass condition:** Exit 0; REQ-208 ordinary weekdays, Friday/holiday/year-boundary/DST, delayed scheduler, and exact-boundary races pass under a fake clock.
- **Evidence:** UTC/local deadline tables, zero-late-submission assertions, TAP results.

### REQ-209 — Enforce Tyson-only production authority

- **Statement:** Only an authenticated Tyson action may authorize a merchandise supplier purchase.
- **Rationale:** Cooper's technical access is not spending authority.
- **Depends on:** REQ-207

#### Acceptance criteria

- [ ] Protected workspace shows items/options, payment state, delivery details, supplier costs, approval deadline, operations, and failures to both administrators.
- [ ] Server-side role/session/Origin/CSRF/version checks reject Cooper, expired sessions, forged requests, stale approval forms, or unpaid/canceled orders before a spending operation is created.
- [ ] Cooper can inspect/reconcile read-only technical facts and prepare catalog drafts, but cannot create/confirm supplier purchases, authorize discretionary refunds/replacements, or bypass approval through a retry endpoint. Owner-approved automatic refund policies remain executable.
- [ ] Approval is durable authorization for submission, not a statement that Printful has accepted or started production. Every spending-producing recovery path requires the same unrevoked authorization.

#### Verification

- **Command:** `node --test production/test/merch-order-lifecycle.test.ts`
- **Pass condition:** Exit 0; REQ-209 role, CSRF, stale revision, unpaid/canceled state, and indirect retry-route cases prove zero unauthorized provider writes.
- **Evidence:** HTTP status assertions, operation/call counts, TAP results.

### REQ-210 — Bind approval to the displayed supplier cost

- **Statement:** A supplier charge cannot exceed Tyson's order-specific approved cost.
- **Rationale:** Higher costs require fresh spending approval, never another customer charge.
- **Depends on:** REQ-209

#### Acceptance criteria

- [ ] Present supplier production, shipping, tax, and other charge components with currency/completeness before approval. Unknown/asynchronous charges do not become zero or permit approval.
- [ ] Pin authorization to order revision, exact mapped variants/destination, total, and cost evidence. Requote immediately before charge where supported; a higher cost or changed mapping blocks submission and requests fresh Tyson approval.
- [ ] M-00 must prove a provider-enforceable cost bound or an equivalent non-spending confirmation/preflight mechanism. A post-charge comparison alone does not satisfy this requirement; mark the affected path blocked if the API cannot enforce the owner's rule.
- [ ] No silent supplier substitution, shipping-service upgrade, top-up, or extra customer charge. Cost-change/reapproval timing must not reset the original review promise without explicit owner approval.

#### Verification

- **Command:** `node --test production/test/merch-printful.test.ts`
- **Pass condition:** Exit 0; REQ-210 increased/missing/asynchronous costs, changed mappings, stale approvals, and price-change-at-confirmation cases produce no over-authorized purchase.
- **Evidence:** Cost/authorization snapshots, transport ordering/call counts, TAP results.

### REQ-211 — Honor guest cancellation before supplier release

- **Statement:** A customer can cancel for a full refund before supplier release.
- **Rationale:** Address changes require cancellation/reorder; production cannot be assumed cancelable afterward.
- **Depends on:** REQ-207, REQ-209

#### Acceptance criteria

- [ ] A valid private order session permits explicit POST cancellation before release, atomically revoking unused approval and enqueueing full refund. GET/link scanning never cancels an order.
- [ ] Cancellation competes with supplier dispatch under the same database fencing. If dispatch outcome is uncertain, show cancellation requested/needs investigation and reconcile before promising cancellation or starting a refund.
- [ ] A definitely unreleased order remains eligible; accepted/released orders direct the customer to Tyson with no cancellation guarantee. M-00 must document the exact release fence and recovery for a crash between fencing and transport.
- [ ] No editing a paid shipping address: cancel/reorder before release; contact Tyson afterward. Repeated cancellation cannot duplicate refund or spending operations.

#### Verification

- **Command:** `node --test production/test/merch-order-lifecycle.test.ts`
- **Pass condition:** Exit 0; REQ-211 customer POST/GET, cancellation/dispatch race, crash recovery, address changes, and duplicate cancellation cases pass.
- **Evidence:** Race outcomes, financial operation counts, TAP results.

### REQ-212 — Reconcile full customer refunds

- **Statement:** Required full refunds remain actionable until Stripe confirms their actual outcome.
- **Rationale:** Rejected, timed-out, or canceled orders must not be falsely shown as refunded.
- **Depends on:** REQ-206, REQ-208, REQ-211

#### Acceptance criteria

- [ ] Rejection before release, expiry, pre-release cancellation, or paid destination mismatch initiates a full merchandise/shipping/tax refund using the original paid snapshot and stable operation identity.
- [ ] Unknown responses reconcile the original refund instead of creating another. Failed/pending outcomes remain visible and alert both administrators; only verified successful Stripe facts may mark refund completed.
- [ ] Supplier submission uncertainty blocks automatic refund until release status is known. Customer notices distinguish cancellation, refund initiated/pending, and refund completed; do not promise bank posting times.
- [ ] Any business loss from payment processing/tax-service fees is not deducted from the promised full customer refund. Do not silently route merchandise refunds through trip amounts or records.

#### Verification

- **Command:** `node --test production/test/merch-order-lifecycle.test.ts`
- **Pass condition:** Exit 0; REQ-212 exact full amounts, replay, transport uncertainty, refund failure/success events, and supplier-unknown exclusion cases pass.
- **Evidence:** Amount/identity assertions, simulated provider state, TAP results.

### REQ-213 — Release only an authorized Printful order

- **Statement:** Printful confirmation requires a current Tyson approval with verified business funding readiness.
- **Rationale:** Stripe customer payment or payout is not supplier funding or production permission.
- **Depends on:** REQ-209, REQ-210, REQ-211

#### Acceptance criteria

- [ ] Use exact supported Printful store/variant mappings, durable unique external order identity, and a non-spending draft where applicable. Never use a spending confirmation option before approval.
- [ ] Missing billing/funding readiness blocks release and alerts both administrators. No automatic wallet refill, saved-method change, paid upgrade, supplier purchase, or charge to Cooper is permitted.
- [ ] Persist the immutable authorized operation before transport. Printful acceptance/production are verified independently from approval, request dispatch, or draft creation.
- [ ] M-00 must verify billing behavior, account capability, API version, cancellation boundary, and least-privilege setup. Fixtures cannot attest actual account funding or authorization.

#### Verification

- **Command:** `node --test production/test/merch-printful.test.ts`
- **Pass condition:** Exit 0; REQ-213 drafts, missing funds, revoked approval, wrong mappings, and confirmation outcomes show no unauthorized spending.
- **Evidence:** Redacted synthetic operation receipts, transport sequence, TAP results.

### REQ-214 — Reconcile uncertain supplier outcomes without duplicate spending

- **Statement:** An uncertain Printful submission remains blocked pending reconciliation of its original external order identity.
- **Rationale:** A timeout does not prove that the supplier rejected the order.
- **Depends on:** REQ-213

#### Acceptance criteria

- [ ] Enter Needs attention, alert Tyson and Cooper, and query the existing external order before any retry/refund. Do not use blind create retries or overwrite/update-existing options as duplicate protection.
- [ ] Duplicate/out-of-order provider events do not regress state or create another order. Authenticated/matched provider facts or a bounded authenticated read determine acceptance/production/cancellation; webhook absence is not failure proof.
- [ ] Scheduled bounded reconciliation resumes after lease expiry/restart. Preserve failed/unknown receipts for both administrators. A confirmed failure requires Tyson's resolution; it is never mislabeled producing or silently substituted.
- [ ] A stale/background worker cannot submit after cancellation, refund, superseded cost authorization, or another worker's successful release.

#### Verification

- **Command:** `node --test production/test/merch-printful.test.ts`
- **Pass condition:** Exit 0; REQ-214 accepted-but-lost response, missing order, duplicate IDs/events, lease races, stale worker, and provider outage cases pass.
- **Evidence:** One logical order/authorized charge assertions, reconciliation history, TAP results.

### REQ-215 — Track fulfillment per shipment

- **Statement:** Customer order status reflects verified item-level shipment facts.
- **Rationale:** Printful may split a multi-item purchase into multiple packages.
- **Depends on:** REQ-214

#### Acceptance criteria

- [ ] Disclose possible separate packages before payment; associate each shipment/tracking record with the actual items/quantities shipped. Never mark every item shipped from the first package event.
- [ ] Show partially shipped until all items ship, with separate safe tracking links. No extra shipping charge is added after checkout; shipped and delivered remain distinct.
- [ ] Validate provider event authenticity using supported mechanisms verified in M-00; where webhook authenticity is insufficient, reconcile through authenticated provider reads before trusting financial/private status. Validate tracking URL destinations without fetching arbitrary URLs.
- [ ] Replays, lost webhooks, corrections, returns, and late status updates reconcile without duplicate notices or exposing another order.

#### Verification

- **Command:** `node --test production/test/merch-printful.test.ts`
- **Pass condition:** Exit 0; REQ-215 split quantities, replay, malicious tracking URLs, absent webhook, and shipped-vs-delivered cases pass.
- **Evidence:** Shipment fixtures, customer status assertions, TAP results.

### REQ-216 — Protect guest merchandise order access

- **Statement:** Only an authorized guest order session can reveal its private merchandise record.
- **Rationale:** Guest checkout must not make addresses, contact details, or cancellation public.
- **Depends on:** REQ-207

#### Acceptance criteria

- [ ] Email links use opaque scoped secrets with finite validity/revocation; no enumerable order-reference lookup reveals PII. Exchange into a protected session where possible, with rate limits, secure cookies, CSRF, no-store/noindex, and no-referrer controls.
- [ ] Merchandise scope cannot open trip records or admin actions; trip tokens cannot open merchandise. No private URLs/tokens/addresses in public logs, analytics, referers, or generic outbox payloads.
- [ ] Expired/revoked/forged/wrong-order links fail generically. Provide bounded reissuance to the original verified email or a Tyson-supported recovery path, without revealing whether an email/order exists.
- [ ] Guest pages show actual deadline, purchase snapshot, approval/production/shipment/refund facts, cancellation eligibility, tracking, and Tyson support contact.

#### Verification

- **Command:** `node --test production/test/merch-customer-access.test.ts`
- **Pass condition:** Exit 0; REQ-216 scope confusion, enumeration, token expiry/revocation/reissue, CSRF/GET mutation, headers, and log-redaction cases pass.
- **Evidence:** Private-route status/header assertions and synthetic access receipts.

### REQ-217 — Route merchandise claims through Tyson

- **Statement:** A merchandise claim requires Tyson's manual remedy decision.
- **Rationale:** Made-to-order claims do not authorize automatic replacement spending.
- **Depends on:** REQ-216

#### Acceptance criteria

- [ ] Show size guides and no change-of-mind/wrong-selected-size return policy before payment, subject to consumer rights and verified supplier terms. Ask customers to report damaged/defective/incorrect items within 14 days of delivery, missing shipments within 14 days after estimated delivery; do not automatically deny statutory rights or valid late claims.
- [ ] Tyson reviews evidence, requests relevant photos, and authorizes a replacement or refund. Cooper gets an immediate durable technical alert when a technical issue is identified, without acquiring remedy/spending authority.
- [ ] Claims do not automatically create supplier orders/charges. Supplier reimbursement is independent of customer remedy. Do not add an unapproved customer charge or silently promise free wrong-address reshipping.
- [ ] Protect claim evidence and support records under existing privacy/security rules. Resolve any new uploads/retention policy before adding a public upload endpoint; a manual support route is sufficient for launch.

#### Verification

- **Command:** `node --test production/test/merch-customer-access.test.ts`
- **Pass condition:** Exit 0; REQ-217 policy disclosure, reporting-date, role/remedy, technical alert, and no-auto-replacement cases pass.
- **Evidence:** Policy snapshots, authorization assertions, TAP results.

### REQ-218 — Queue lifecycle notifications durably

- **Statement:** Each merchandise lifecycle notification is durably associated with its business event.
- **Rationale:** Alerts must survive email outages without inventing order progress.
- **Depends on:** REQ-207, REQ-212, REQ-215, REQ-217

#### Acceptance criteria

- [ ] Payment received queues a Tyson alert and customer payment-received/pending-approval message. Queue customer production-release, per-shipment tracking, cancellation, and refund-state messages only from the matching verified transition.
- [ ] Supplier uncertainty, missing funding, refund failure, and undeliverable order email alert both Tyson and Cooper; technical claim issues immediately create Cooper's alert. Approved initial-timeout policy also notifies Tyson/customer.
- [ ] Business state and notification intent commit atomically using event/recipient deduplication. Dispatch uses immutable bounded recipes/idempotency; queued/sent/delivered/bounced remain distinct states.
- [ ] Use explicitly configured recipient identities and protected guest access, not client-submitted administrator addresses. An alert-email failure remains visible in the workspace rather than recursively emailing an infinite failure chain.

#### Verification

- **Command:** `node --test production/test/merch-mail.test.ts`
- **Pass condition:** Exit 0; REQ-218 event/recipient matrix, outbox rollback, duplicate transitions, scoped links, and no-recursive-alert cases pass.
- **Evidence:** Event-to-recipient fixture matrix and outbox/TAP assertions.

### REQ-219 — Recover bounded background work

- **Statement:** Background merchandise work resumes within documented finite resource envelopes.
- **Rationale:** Deadlines, refunds, reconciliation, and mail cannot depend on a browser remaining open.
- **Depends on:** REQ-208, REQ-212, REQ-214, REQ-218

#### Acceptance criteria

- [ ] Document per-provider request/body/time bounds, finite queue pages, retry horizons/attempt limits, scheduler frequency, and capacity accounting before implementation. Reuse the existing bounded-work conventions without exhausting trip maintenance budgets.
- [ ] Email retries stop at the configured horizon and expose exhausted/bounced/unknown states. Email failure never loses an order, starts production, or pretends delivery. Alerts remain readable in the workspace even when all mail is down.
- [ ] Overdue refund/cancellation work is durable and prioritized; endpoint deadline fencing prevents late initial approval even when the scheduler is delayed. Missing capacity pauses new checkout, not erases existing obligations or silently drops cleanup.
- [ ] No perpetual retry of spending writes, full-catalog polling, unbounded DB scans, or duplicate scheduler leases. Any impossible free-plan/capacity fit becomes a visible blocker, not an unapproved paid upgrade.

#### Verification

- **Command:** `node --test production/test/merch-mail.test.ts production/test/merch-commerce-d1.test.ts`
- **Pass condition:** Exit 0; REQ-219 fake-clock outage/restart, retry exhaustion, queue-limit, capacity, deadline priority, and concurrent scheduler cases pass.
- **Evidence:** Resource/call counters, recovery state assertions, TAP results.

### REQ-220 — Persist financial transitions atomically

- **Statement:** Concurrent merchandise transitions cannot produce incompatible authorized side effects.
- **Rationale:** In-memory locks cannot protect multi-worker money/fulfillment operations.
- **Depends on:** REQ-206, REQ-208, REQ-210, REQ-211, REQ-212, REQ-214, REQ-218

#### Acceptance criteria

- [ ] Forward-only migrations create explicit merchandise records/journals with foreign keys, uniqueness, immutable snapshots, versioned transitions, and durable operation leases. Never repurpose trip order/refund IDs or edit historical migrations.
- [ ] SQLite tests plus actual isolated local D1 exercise payment replay, approval/cancel/timeout races, changed-cost approval, supplier accepted-but-unacknowledged, refund unknown, outbox rollback, and stale-lease recovery.
- [ ] After a crash between DB/network/acknowledgment steps, recovery uses the original intent identity and verified provider facts. No test relies only on mocked SQL returning success.
- [ ] Backup/export/privacy handling explicitly includes new private/financial records, preserves required financial history, and revokes guest access without deleting outstanding supplier/refund obligations. Owner/legal retention review remains a release gate.

#### Verification

- **Command:** `node --test production/test/merch-commerce-d1.test.ts`
- **Pass condition:** Exit 0; REQ-220 native SQLite and local-D1 cases execute with no skips; foreign-key checks are empty and fault-injection/race invariants hold.
- **Evidence:** Migration inventory, synthetic D1 receipts, race/rollback TAP results.

### REQ-221 — Complete accessible browser journeys

- **Statement:** Customers can complete the merchandise journey through keyboard-accessible responsive pages.
- **Rationale:** API correctness alone does not establish usable browsing, checkout handoff, or guest support.
- **Depends on:** REQ-201, REQ-202, REQ-205, REQ-209, REQ-215, REQ-216, REQ-217

#### Acceptance criteria

- [ ] Exercise 320/768/1440-width layouts, visible focus, labels/error association, keyboard-only navigation, 200% reflow, and reduced motion. Native forms keep browsing/cart/checkout handoff/private status usable without JavaScript; hosted payment itself is provider-owned.
- [ ] Automated local browser fixtures cover empty/disabled catalog, valid multi-item purchase, expired quote, payment pending, pending approval, cancellation/refund, rejected approval, failed email, and split shipments, plus Tyson/Cooper authorization differences.
- [ ] An automated runner starts/disposes its own isolated fixture and never contacts actual providers. Browser evidence must not be represented as real Stripe/Printful approval or live readiness.

#### Verification

- **Command:** `node --test production/test/merch-commerce-browser.test.ts`
- **Pass condition:** Exit 0; REQ-221 browser matrix executes without skipped or fixture-only substitutes; runner disposes local processes/bindings.
- **Evidence:** Named browser assertions, synthetic screenshots/receipts with no PII, exit summary.

### REQ-222 — Keep commerce disabled until capability readiness is proven

- **Statement:** Missing merchandise release evidence prevents public purchasing without disabling unrelated website functions.
- **Rationale:** Product approval is not permission to deploy or enable providers.
- **Depends on:** REQ-201, REQ-204, REQ-213, REQ-219, REQ-220, REQ-221

#### Acceptance criteria

- [ ] Independent merchandise provider/release gates default closed. Unknown shipping/tax/availability/payment/capacity prevents payment, with browsing/coming-soon/contact fallback preserved. Enabling merchandise cannot enable trip payments/mail or revive Square/legacy buy links.
- [ ] Offline readiness checks require owner-approved actual 2–4 styles, exact mappings/prices/photos/size guides, policies, eligible shipping, registrations/tax classification, business funding, administrator/guest security, and evidence tied to release revision/configuration.
- [ ] Mock/synthetic evidence never sets actual provider/owner gates. Separate authorized verification must prove paid/refunded outcomes, supplier cost guard and release behavior, tracking, email, US50/DC per-product eligibility, and account/capacity fit before activation.
- [ ] This PRD's offline implementation can complete while sales stay disabled. Real charges, supplier spending, mail, production adapter activation, deployment, and publish/rollback authorization require explicit separately scoped approval.

#### Verification

- **Command:** `node --test production/test/merch-commerce-gates.test.ts production/test/capabilities.test.ts`
- **Pass condition:** Exit 0; REQ-222 missing/forged/stale readiness, independent capability, and disabled-provider cases show zero unauthorized outbound operations.
- **Evidence:** Gate matrix, call-count assertions, regression TAP results.

## Constraints

- Reuse Workers/TypeScript/D1 infrastructure and existing Node 24/npm 11 tooling. Do not introduce an e-commerce framework, third-party paid plan, or unrelated dependency without a demonstrated requirement and separate approval.
- Merchant money uses validated integer cents; USD only. Supplier quotes/costs, customer charges, refunds, processing fees, and tax-service fees are distinct ledgers/facts.
- No raw card data is collected or stored. Provider secrets stay server-side and are never committed, printed, embedded in URLs, or included in evidence. Use synthetic PII in tests.
- Authenticated state changes use server-side role/CSRF/version checks; link GETs never cause spending/cancellation/refunds. Provider reads/writes have bounded time/body/page limits and stable operation IDs.
- Confirmed automatic customer refunds are standing policy, not discretionary Cooper spending. No automatic supplier purchase/replacement/top-up may bypass Tyson.
- No deadline extension, substitution, extra charge, free-shipping promise, or guaranteed delivery date is inferred. Product-specific supplier lead times are estimates distinct from Tyson's review period.
- Current trip release semantics remain unchanged, including disabled live adapter behavior. New shared helper extraction must retain original trip test coverage.

## Dependencies and assumptions

- Owner confirmed the shared understanding after Q35. Actual products/designs/prices/media, account billing, tax registrations, and production evidence are deliberately deferred owner/provider launch inputs, not prerequisites for writing offline contracts.
- Provider documentation reviewed during planning: [Stripe shipping](https://docs.stripe.com/payments/checkout/shipping), [custom shipping limitations](https://docs.stripe.com/payments/checkout/custom-shipping-options), [address collection](https://docs.stripe.com/payments/collect-addresses?ui=full-page), [Stripe Tax](https://docs.stripe.com/tax/checkout), [tax pricing](https://stripe.com/tax/pricing), [Printful API](https://developers.printful.com/docs/), [Printful billing model](https://www.printful.com/how-printful-works), [supplier returns](https://www.printful.com/policies/returns). Recheck versions/terms during M-00; public docs do not prove actual account eligibility.
- Printful draft vs confirmation, external order IDs, lookup/reconciliation, shipping/cost estimates, split-shipment events, and supplier claims are provider capabilities to validate, not a native Stripe-to-Printful integration.
- Existing migrations/privacy/backup/capacity workflows require explicit extension for new merchandise state. No new production records exist yet.

## Open questions

- **Integration blockers (M-00):** Can the selected Printful confirmation path enforce Tyson's exact cost ceiling before charge? Can hosted Checkout address/quote expiry be reconciled without a price or destination loophole? Which supported webhook authenticity/readback mechanism is sufficient? What is the precise cancellation/dispatch recovery fence? These are engineering facts, not permission to weaken the approved policies.
- **Specification details to fix before downstream implementation:** exact quote/session TTLs, observed-holiday acceptance table, cart/input limits, guest-token lifespan/recovery, bounded retry/capacity envelopes, review cost-change timing, and confirmed supplier-failure resolution. Select technical bounds with tests; route any changed customer promise or spending policy back to Tyson rather than silently assume it.
- **Owner/provider launch inputs excluded from offline scope:** actual 2–4 products and margins, approved artwork/media/size guides, supplier billing/funding, verified tax obligations and fees, support recipients, supplier terms, retention obligations, and explicit controlled-spend/enablement/deployment approvals.
- **Execution readiness:** New verification commands below currently name missing acceptance files. File-not-found is not behavior-reaching red evidence. Under a separately authorized implementation/test task, use the confirmed seams in the task breakdown, then add one meaningful failing behavior test and its minimum implementation at a time. Missing future suites block completion, not the start of an otherwise unblocked slice.

## Ralph completion contract

Run from the repository root, preserving output in ignored private run evidence. The following are future implementation commands, not claims that the tests exist today:

**Completion-only preflight (after the implementation slices):** Fail if any of the nine named new acceptance files is missing. Node's test runner can exit 0 when a missing path is combined with an existing test file; that result does not satisfy this contract. Require named REQ-201–REQ-222 cases in the resulting TAP, not merely an overall success count. Do not create all nine files or write the entire acceptance suite before starting. Each slice adds tests incrementally at confirmed seams; run this full inventory only when claiming offline completion.

`node --input-type=module -e "import {accessSync} from 'node:fs'; for (const name of ['merch-catalog-cart','merch-quote-checkout','merch-order-lifecycle','merch-printful','merch-customer-access','merch-mail','merch-commerce-d1','merch-commerce-browser','merch-commerce-gates']) accessSync('production/test/'+name+'.test.ts');"`

1. **REQ-201, REQ-202:** `node --test production/test/merch-catalog-cart.test.ts`
2. **REQ-203, REQ-204, REQ-205, REQ-206:** `node --test production/test/merch-quote-checkout.test.ts`
3. **REQ-207, REQ-208, REQ-209, REQ-211, REQ-212:** `node --test production/test/merch-order-lifecycle.test.ts`
4. **REQ-210, REQ-213, REQ-214, REQ-215:** `node --test production/test/merch-printful.test.ts`
5. **REQ-216, REQ-217:** `node --test production/test/merch-customer-access.test.ts`
6. **REQ-218, REQ-219:** `node --test production/test/merch-mail.test.ts production/test/merch-commerce-d1.test.ts`
7. **REQ-220:** `node --test production/test/merch-commerce-d1.test.ts`
8. **REQ-221:** `node --test production/test/merch-commerce-browser.test.ts`
9. **REQ-222:** `node --test production/test/merch-commerce-gates.test.ts production/test/capabilities.test.ts`
10. **Regression:** `npm --prefix production run check`

Completion requires:

- [ ] M-00's integration blockers are resolved with source/fixture evidence without weakening the approved scope.
- [ ] Every requirement's focused acceptance tests execute and pass, with zero skipped/cancelled tests or missing-file substitutes.
- [ ] Every completion command exits 0; full regression failures are reported, not fixed outside authorized scope.
- [ ] Structural/semantic audit is reviewed, traceability is complete, and no open decision changes required offline behavior.
- [ ] Independently gated sales remain disabled; actual provider and owner launch evidence is not inferred from offline completion.

## Verification baseline

See [readiness evidence](MERCHANDISE-READINESS.md) and [audit report](MERCHANDISE-PRD.audit.json). Product scope confirmation is recorded; execution and launch readiness are separately blocked. This supplement was chosen instead of overwriting the legacy root PRD because its unchanged REQ-001–REQ-012 identifiers and technical history remain authoritative for the demo.
