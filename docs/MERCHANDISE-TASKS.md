# Merchandise implementation task breakdown

Draft revision, November 9, 2026. Source: [merchandise PRD](MERCHANDISE-PRD.md), REQ-201–REQ-222, and [ADR-0001](adr/0001-stripe-merchandise-payments.md). Documentation only: no implementation or publication authorized. The user approved this breakdown and its proposed test seams on November 9, 2026. This document is not a second issue tracker. It replaces the previous M-01–M-11 decomposition; M-00 retains its integration-blocker identity.

## Confirmed test seams

The user confirmed the boundaries below on November 9, 2026. Future tests must use these seams; confirm any new or materially changed boundary before writing tests there.

| Proposed public boundary | Catches | Misses |
| --- | --- | --- |
| Customer HTTP routes/forms | Catalog visibility, server cart totals, guest scope, cancellation and status | Visual layout and real provider behavior |
| Guide HTTP routes/forms | Tyson/Cooper permissions, publication and production approval | Real supplier enforcement and layout |
| Provider adapter contracts with controlled external transports | Payment/fulfillment request contracts, idempotency, unknown outcomes and call limits | Actual account eligibility or enforceable real-provider spending limits |
| Durable application operations exercised against isolated SQLite/local D1 | Restart, concurrent transitions, leases and atomic notification intents, observed through public operations | Provider acceptance and browser usability |
| Browser journeys through customer/guide pages | Navigation, forms, keyboard access, no-JS behavior and reflow | Real account readiness and exhaustive financial concurrency |

The durable-operation seam is confirmed in principle. Identify its actual public callable boundary during implementation; if that changes the agreed boundary, seek confirmation before writing tests there. Test behavior through that public operation rather than private repositories or database side channels. SQL integrity/migration checks supplement behavior tests under REQ-220.

## Execution rules

For each approved slice: one confirmed seam, one failing behavior assertion, minimum implementation, repeat. A missing file or import is not the desired red. Add only the migrations, routes, views, operations and fixtures needed by that behavior. Include notification intents, restart/race checks, privacy/export handling and disabled-provider guards when the behavior first introduces those obligations; do not defer correctness to a final infrastructure task.

The numbered entries below are the approved planning breakdown. Each delivers a narrow complete behavior through the needed layers and is independently demonstrable using synthetic providers. Requirement references describe coverage contributions, not claims that a ticket completes every referenced requirement. Browser and D1 coverage grow with each relevant slice. Full suite presence and requirement coverage are completion gates, not prerequisites for the first test.

## Approved slices and blocking edges

1. **M-00 — Establish supported integration contracts.** Blocked by: none. Requirements: REQ-203, REQ-204, REQ-208, REQ-210, REQ-211, REQ-213, REQ-215, REQ-219. Research prerequisite, rather than a product slice: document versioned official sources for supplier-enforceable pre-charge cost ceilings, draft/confirm/readback, webhook trust, cancellation/dispatch fencing, hosted Checkout address/quote expiry, tax and capacity. Fix finite technical bounds and observed-holiday fixtures before their dependent behavior. Any incompatible policy returns to Tyson. Add a contract fixture/test only after its seam is confirmed and only as needed to resolve one question; synthetic tests cannot prove real supplier enforcement. No accounts, secrets, network provider operations or charges.

2. **M-01 — Tyson publishes one mapped product revision.** Blocked by: M-00 mapping/provider contract. Requirements: REQ-201, REQ-209, REQ-220, REQ-221, REQ-222. Cooper prepares a draft; Tyson approves its price/media/mapping; a guest sees the published revision. Include only product persistence and editor/public pages needed here. Demonstrate draft privacy, rejected Cooper publication, stale revisions and historical Square isolation. This offline one-product fixture does not satisfy the 2–4 actual-style launch gate.

3. **M-02 — Guest edits a server-priced multi-selection cart.** Blocked by: M-01. Requirements: REQ-202, REQ-217, REQ-220, REQ-221, REQ-222. Guest selects sizes/colors/quantities, edits/removes selections and sees authoritative totals, size guides and policy disclosures. Demonstrate forged prices, invalid/unmapped variants, finite input limits and repricing without a payable session.

4. **M-03 — Guest obtains a destination quote and hosted payment handoff.** Blocked by: M-00 quote/address/expiry/tax findings, M-02. Requirements: REQ-203–REQ-205, REQ-220–REQ-222. Guest sees eligible shipping without markup, configured tax, final total and review/cancellation terms before a synthetic hosted Checkout redirect. Persist only the immutable quote/attempt and recovery identity needed here. Demonstrate expiry/address changes, unknown versus zero amounts, lost-response reuse and unchanged trip validation. Production gates stay closed.

5. **M-04 — Verified payment creates a private pending-approval receipt.** Blocked by: M-03. Requirements: REQ-206, REQ-207, REQ-208, REQ-216, REQ-218–REQ-222. Matched synthetic payment creates one immutable order with the original Chicago review deadline, scoped guest receipt and protected guide view; atomically queue customer/Tyson payment notices. Demonstrate replay, wrong amounts/signatures, delayed/late payment, restart and cross-order/trip access denial. Late/overdue facts retain durable refund obligations and cannot release production; refund execution follows M-06.

6. **M-05 — Customer cancels before release.** Blocked by: M-04. Requirements: REQ-211, REQ-216, REQ-218, REQ-220, REQ-221. Guest confirms cancellation through a protected state-changing form; receipt and guide view show cancellation with refund pending and durable full-refund intent/notices. Demonstrate replay, CSRF/GET safety and a cancellation fence which later production release must honor.

7. **M-06 — Customer sees a verified full-refund outcome.** Blocked by: M-05, M-00 refund/recovery contract. Requirements: REQ-212, REQ-218–REQ-222. A canceled or late-payment obligation requests the original full amount once, survives lost responses/restarts, and shows pending until provider-confirmed completion. Unknown/failure states alert Tyson and Cooper and remain actionable without duplicate refund identities or discretionary Cooper authority.

8. **M-07 — Unapproved orders expire at the promised deadline.** Blocked by: M-06, M-00 calendar/fence findings. Requirements: REQ-208, REQ-218–REQ-221. Scheduled recovery cancels/refunds overdue unapproved orders and shows/notifies the outcome. Demonstrate Friday/observed-holiday/year/DST and exact deadline cases, delayed scheduler and competing workers. Endpoint fencing prevents late approval independently of scheduler timing; keep trip maintenance capacity intact.

9. **M-08 — Tyson approves the displayed supplier cost or declines an order.** Blocked by: M-07, M-00 cost-bound findings. Requirements: REQ-209–REQ-212, REQ-218, REQ-220, REQ-221. Guide view presents complete cost components and exact order revision; Tyson may authorize the bounded purchase or decline into the existing refund flow. Demonstrate Cooper denial, stale/incomplete cost rejection and cancellation/timeout races. Approval is visibly distinct from supplier acceptance; no supplier purchase occurs in this slice.

10. **M-09 — Approved production releases once or enters Needs attention.** Blocked by: M-08, M-00 enforceable cost/dispatch/reconciliation findings. Requirements: REQ-210, REQ-211, REQ-213, REQ-214, REQ-218–REQ-222. Authorized draft/confirmation updates customer/guide status and queues notices only on verified transitions. Demonstrate funding/cost/mapping changes, canceled authorization, accepted-but-lost responses and stale workers against local D1. Unknown outcomes alert both administrators, prevent blind retries/refunds and reconcile the original identity. No auto-top-up or real supplier spending.

11. **M-10 — Guest tracks split shipments privately.** Blocked by: M-09. Requirements: REQ-215, REQ-216, REQ-218–REQ-221. Verified shipment facts update per-item quantities and safe package links; partial shipment remains distinct from all shipped/delivered. Demonstrate replay, lost-webhook readback, malicious links and bounded guest access recovery without duplicate notices or PII leakage.

12. **M-11 — Customer routes a claim to Tyson.** Blocked by: M-10. Requirements: REQ-217, REQ-218, REQ-220, REQ-221. Private status provides manual support/reporting guidance and a protected claim reference; Tyson records a remedy decision and technical issues durably alert Cooper. Demonstrate reporting dates without automatic denial of rights, role restrictions and no automatic replacement spending. A recorded decision is distinct from executing a remedy; any authorized refund uses M-06. No new upload system is implied.

13. **M-12 — Verify offline completion and prepare gated release.** Blocked by: M-01–M-11. Requirements: REQ-201–REQ-222. Completion checkpoint, not a deferred implementation layer: run the accumulated focused suites, real local-D1 faults, complete browser matrix and regression commands. Verify privacy/export/backup coverage, finite queue/capacity budgets, readiness evidence, safe Square-path retirement and closed independent gates. Finish release/recovery runbooks and report every uncovered requirement. Do not bulk-write missing tests at this stage; return gaps to their behavior slices.

14. **M-13 — Owner/provider verification and activation.** Blocked by: M-12 and separately scoped owner authorization. Requirements: REQ-222 plus real-provider evidence for relevant requirements. Human/provider release gate outside offline implementation: Tyson selects actual 2–4 styles/designs/prices/media/policies, confirms tax, funding, recipients, retention and eligibility. Any controlled paid/refund/supplier/tracking/mail/capacity checks require named accounts, environment, revision, spending caps and actions. Synthetic success cannot activate sales. Deployment/activation and rollback authorization remain explicit.

## Review and publishing handoff

The user approved the seams, ticket granularity and blocking edges on November 9, 2026. This approval settles the planning review; it does not authorize implementation or publication. Provider findings can require further splitting before tickets become agent-ready.

No GitHub issues are published by this revision. If separately requested later, follow the configured tracker and canonical triage labels, publish only the approved breakdown, and use native blocking edges. Research and human/provider gates must not be presented as ready-for-agent implementation tickets. The full PRD acceptance commands remain authoritative completion checks.
