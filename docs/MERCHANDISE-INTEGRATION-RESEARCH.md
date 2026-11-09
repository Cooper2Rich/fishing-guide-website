# Merchandise integration research: M-00

- **Status:** Research recorded; M-00 remains blocked on enforceable supplier spending and other contracts below.
- **Observed:** November 9, 2026. Public documentation only; no provider/account verification.
- **Scope:** [Approved PRD](MERCHANDISE-PRD.md), [M-00 and downstream slices](MERCHANDISE-TASKS.md), [ADR-0001](adr/0001-stripe-merchandise-payments.md), and [domain vocabulary](../GLOSSARY.md). Requirements and blocking edges are unchanged.
- **Ticket provenance:** The parent reports connected GitHub search and `gh issue list --repo Cooper2Rich/fishing-guide-website --state all --limit 100` found only photo issues 14–17, with no published M-00. This note researches the local approved M-00; it does not claim to have fetched a published merchandise ticket. Publication provenance remains unresolved.

## 1. Can Printful enforce Tyson's approved cost before charging?

**Not established by the documentation inspected. REQ-210 is not discharged.** This is a scoped evidence finding, not a claim that Printful cannot offer any enforceable mechanism. A documented draft workflow is useful, but a fresh estimate followed by an unconditional spending request still leaves a price-change race.

### Observed request contracts

| Version and primary evidence | Supported mechanism | What this establishes |
| --- | --- | --- |
| [Printful v1, confirmation](https://developers.printful.com/docs/#operation/confirmOrderById), embedded OpenAPI `1.0` | `POST /orders/{id}/confirm`; no request body declared. Order `costs` is read-only, including `costs.total`. | The inspected schema does not establish an input cost ceiling. Sending an undocumented `costs.total` is not an enforcement contract. |
| [Printful v2 beta, confirmation](https://developers.printful.com/docs/v2-beta/#operation/confirmOrder), embedded OpenAPI `2.0.0-beta` | `POST /v2/orders/{order_id}/confirmation`; no request body declared. `Costs` is read-only. | No declared confirmed-cost input or atomic maximum-charge comparison was found. |
| [v1 estimate](https://developers.printful.com/docs/#operation/estimateOrderCosts), [v2 cost calculation](https://developers.printful.com/docs/v2-beta/#tag/Orders-v2) | Estimate/draft/readback expose supplier costs; v2 calculates asynchronously. | Useful preflight evidence, not evidence that the later charge is price-locked. |

The endpoint spelling matters: the v2 schema uses `/confirmation`; an introductory example uses `/confirm`. Resolve this documentation inconsistency before selecting an adapter. Neither example proves a spending bound. [Printful v2 order use cases and reference](https://developers.printful.com/docs/v2-beta/#operation/confirmOrder).

**Guarantee scope remains unanswered:** Does a supported request reject a higher cost before any wallet/card debit, including production, shipping, supplier tax/VAT, digitization, fulfillment/additional/delivery fees? Is currency bound? What happens if recalculation, facility selection, file processing, or another writer changes the draft during confirmation? Are later adjustments excluded or separately authorized? The inspected cost schemas expose these components, but their total descriptions do not explicitly reconcile every extra-fee field. Do not invent an accounting formula or treat `retail_costs` as a supplier spending control. [v1 order schema](https://developers.printful.com/docs/#tag/Orders-API), [v2 order schema](https://developers.printful.com/docs/v2-beta/#tag/Orders-v2).

**Engineering consequence:** Preserve the approved integer-USD authorization snapshot and reject missing, incomplete, changed-mapping or increased costs. That local check is necessary but insufficient. A read immediately before confirmation cannot eliminate a reprice between read and charge; a post-charge comparison cannot undo unauthorized spending. A low wallet balance, failed card, refund afterward, arbitrary contingency margin, or customer surcharge is not an equivalent approved mechanism.

**Required evidence to unblock M-08/M-09:** Obtain a versioned provider contract identifying the exact accepted confirmation fields, monetary units/currency, complete charge coverage, atomic rejection semantics, price-lock duration and adjustment behavior. Alternatively establish a supported non-spending confirmation/preflight that binds the eventual charge to the same immutable cost. Then, under separate authorization, verify the selected account/path and price-change boundary. No provider contact, API calls or spending occurred here. If no compatible mechanism is established, affected execution remains blocked and any policy change goes to Tyson.

### Draft, estimate, confirm and readback sequence

The documented distinction is draft versus charge-producing confirmation; v2 also exposes pending/failed/completed estimate tasks and calculation completion before confirmation. [Printful v1 order lifecycle](https://developers.printful.com/docs/#tag/Orders-API), [v2 estimation and confirmation](https://developers.printful.com/docs/v2-beta/#tag/Use-Cases/Order-Management).

Candidate sequence for future design, conditional on the missing guarantee:

1. Persist an immutable order revision, mapped artwork/variants, destination/service and supplier operation identity.
2. Obtain complete estimate/draft cost evidence without auto-confirmation. Creation of a real draft is still a provider write and was not performed here.
3. Show all supplier components, currency and total to Tyson. Pin production approval to that exact revision and evidence; Cooper cannot approve.
4. Before dispatch, recheck cancellation, deadline, authority, mappings, funding readiness and complete current costs; then use the proven provider spending guard. A change needing approval never resets the original review promise.
5. Read back the original supplier identity. Record acceptance, production and shipment separately. A lost response enters Needs attention and blocks blind resubmission/refund.

## 2. Documentation versions and evidentiary limits

The Printful HTML and its embedded OpenAPI were both inspected because collapsed reference tables can hide schema distinctions. Searches for confirmed-cost terminology and `costs.total` did not identify an additional documented input contract. The [v2 preview reference](https://developers.printful.com/docs/v2-preview/) was also inspected; it is not a substitute for selecting and verifying a supported version. Beta/preview documentation is not account evidence. [Printful beta status](https://developers.printful.com/docs/v2-beta/#section/About-the-Printful-API).

Stripe's observed Session creation example uses `Stripe-Version: 2026-10-28.endive`. That is a documentation observation, not the repository's configured version or an instruction to upgrade. Select and pin request, webhook and response contracts together before implementation; retain historical trip behavior. [Stripe Session creation](https://docs.stripe.com/api/checkout/sessions/create).

These are retrieval dates, not asserted publication/update dates. Actual provider configuration, enabled payment methods, store billing currency, mappings, webhook settings, registrations, balances and account limits were not inspected. No login, secrets, provider API operations (including test reads), provider setup, implementation, tests, commits, GitHub writes or deployment occurred.

## 3. Trust, identities and unknown outcomes

Stripe documents raw-body signature verification, retries, duplicate delivery and unordered events. Use authenticated events plus matched resource readback; a signature alone does not match a payment to this merchandise purchase. [Stripe webhooks](https://docs.stripe.com/webhooks). Its fulfillment guide calls for Session retrieval and payment-status checking and warns that fulfillment can run concurrently; a return page is insufficient. [Stripe fulfillment](https://docs.stripe.com/checkout/fulfillment.md?ui=full-page).

Printful v2 signs raw payloads using HMAC-SHA256; decode the hexadecimal secret, select the configured key via `x-pf-webhook-public-key`, and compare `x-pf-webhook-signature`. [Printful signing](https://developers.printful.com/docs/v2-beta/#tag/Webhook-v2). Treat legacy notifications as readback triggers unless an equally supported trust contract is established; do not infer a v1 signature from v2 documentation.

Future application contract (REQ-206, REQ-214, REQ-215, REQ-220): persist bounded input durably before acknowledging processing; enforce expected account/store/environment/schema; map only known order/operation IDs; deduplicate by stable business facts; reject stale regressions. Verify resource ownership, item quantities, currency and amounts through bounded authenticated reads before transitions. Replay protection needs durable state even for correctly signed events. Key rotation, expiration, cross-version event coverage, lost-event reconciliation and trustworthy payment time remain adapter acceptance obligations.

Stripe API v1 idempotency retains the first executed result, including errors; keys can be pruned after at least 24 hours, parameter changes conflict, and validation/concurrent conflicts need separate handling. [Stripe idempotency](https://docs.stripe.com/api/idempotent_requests). Thus persist an operation key and exact payload before network dispatch, retain provider IDs afterward, and never interpret key retention as indefinite exactly-once execution. After the safe replay horizon, reconcile rather than create another Session/refund identity.

Printful documents store-unique external order IDs and `@external_id` lookup. [Printful external IDs](https://developers.printful.com/docs/#tag/Orders-API). Use one durable identity per intended order; do not assume that uniqueness is an idempotency guarantee for confirmation or cancellation. Verify payload equality, duplicate conflict behavior, lookup consistency, cross-version lookup and retries for the selected path. Do not enable an update-existing convenience path to overwrite an uncertain order.

Unknown creation/confirmation outcomes retain the same intent and block further spending. A timeout, a transient lookup miss, or a `failed` status alone is not sufficient proof that production cannot occur. Recovery must distinguish never dispatched, possibly accepted, verified accepted, and authoritatively stopped; alert Tyson and Cooper on uncertainty. This is a local safety contract, not a provider transaction guarantee.

## 4. Cancellation, deadlines and dispatch fencing

Printful cancellation eligibility varies by state: draft/pending versus in-review/in-production. V2's notes route cancellation through v1. [Printful lifecycle/cancellation](https://developers.printful.com/docs/#operation/cancelOrderById), [v2 limitations](https://developers.printful.com/docs/v2-beta/#tag/Orders-v2). Therefore a paid customer cancellation cannot depend on a later supplier cancellation succeeding.

REQ-208/REQ-211/REQ-220 require a durable arbitration point between customer cancellation, timeout and supplier release. Candidate design: versioned compare-and-set revokes spending authority or claims dispatch, with immutable operation intent and outbox updates in one DB transaction. At or after the deadline reject new initial approval/release independently of scheduler timing. A stale worker must not send after losing authority; lease expiry must not permit a second worker to resend an uncertain operation.

**Unresolved fence:** A database transaction cannot atomically include a remote HTTP side effect. Specify precisely when the customer loses guaranteed cancellation, how a suspended worker is fenced, and what happens between dispatch claim and actual send. A lease alone cannot prove this. Keep the approved cancellation promise; do not silently redefine release as Tyson clicking Approve. Unknown dispatch must enter reconciliation, not an automatic refund while production may exist. These cases block M-05/M-07/M-09 contracts until resolved.

Supplier credits and customer refunds are separate obligations. Supplier cancellation/reimbursement cannot be assumed to cancel or refund the Stripe payment. [Printful billing explanation](https://help.printful.com/hc/en-us/articles/50264607936785-How-does-the-Printful-billing-system-work), [Stripe refunds](https://docs.stripe.com/refunds).

## 5. Shipping quote, hosted Checkout address and expiry

Hosted Checkout does not support dynamic shipping customization. Fixed shipping can be supplied through `shipping_options.shipping_rate_data`; it applies to the whole order. [Stripe hosted limitation](https://docs.stripe.com/payments/checkout/custom-shipping-options.md?ui=full-page), [shipping rates](https://docs.stripe.com/payments/during-payment/charge-shipping.md?ui=full-page). Printful warns that shipping rates can change within an hour. [Printful shipping](https://developers.printful.com/docs/#tag/Shipping-Rate-API).

Stripe `expires_at` permits 30 minutes–24 hours from Session creation, default 24 hours. [Session expiry parameter](https://docs.stripe.com/api/checkout/sessions/create.md?query=expires_at). Explicit expiry is supported only for an open Session; completion races must be reconciled. [Expire Session](https://docs.stripe.com/api/checkout/sessions/expire).

**Candidate engineering bounds, not approved constants:** quote acceptance window 35 minutes from quote observation; Session expiry 30 minutes from its creation, allowed only if at least 30 minutes plus transport margin remain in the quote window. Refuse creation if the windows cannot fit. This is an application freshness limit, not a supplier price guarantee. Never extend a quote implicitly to meet Stripe's minimum. The exact margin/clock handling, server creation timestamp and boundary rounding must be proven before M-03.

Collect the full delivery destination before quoting; bind cart/mapping revision, normalized address, service, currency, shipping amount and observation/expiry. Supply that exact shipping amount without markup. Require paid-Session readback of the actual shipping destination. Checkout shipping collection uses allowed countries, and a collected shipping address can change customer tax calculation. [Stripe shipping collection](https://docs.stripe.com/payments/during-payment/charge-shipping.md?ui=full-page), [tax address hierarchy](https://docs.stripe.com/tax/checkout/page).

Proposed equivalence permits whitespace/case normalization and established state-code equivalence; it must preserve unit, street number, postal destination, city/state and country. Ambiguous changes require review, not fuzzy address substitution. US-only country selection does not prove US50/DC or per-product eligibility. A materially different paid destination must block fulfillment and enter full cancellation/refund. Never recalculate shipping after payment into an additional charge.

**Still blocked:** exact address fields for the pinned Stripe version, wallet/accelerated checkout behavior, delayed payment after expiry, rounding, eligible product/destination/service evidence, and a tested quote/session boundary. Do not claim the hosted address is locked merely because it was prefilled. Disable automatic expired-Session recovery unless a fresh validated quote/attempt is guaranteed. M-03/M-04/M-06 must cover paid mismatches and late payments without releasing production.

## 6. Refunds, tax and working capital

Stripe refunds use available balance, can be pending or fail, return to the original payment method, and do not return original processing fees. [Stripe refund behavior](https://docs.stripe.com/refunds). Refund objects distinguish `pending`, `requires_action`, `succeeded`, `failed`, and `canceled`. [Refund status](https://docs.stripe.com/api/refunds/object). A refund-created event is not completion evidence.

For REQ-212, persist a full original customer-total refund obligation including shipping/tax; bind its operation to the payment and original currency. Recover lost responses using the same identity and verified refund facts, accounting for any existing partial refund/dispute before sending again. Show pending until verified success; never promise a bank receipt time. Exhausted recovery alerts both administrators and remains an obligation. Tax reversal/reporting behavior for the selected Checkout Tax integration is an unresolved accounting contract, not permission to omit customer tax from the refund.

Stripe Tax requires active registrations and product tax settings; shipping-address collection affects location selection. [Checkout Tax](https://docs.stripe.com/tax/checkout/page). Observed Tax Basic pricing lists 0.5% for the Checkout integration in registered jurisdictions; the separate API pricing model differs. This is public pricing, not an account quote or approved subscription. [Stripe Tax pricing](https://stripe.com/tax/pricing). Verify account fees, shipping tax treatment, classifications, inclusive/exclusive prices, valid zero tax and failure handling before M-03/M-13.

Printful bills the merchant separately from the customer's storefront payment. Its billing help describes wallet funding, while the API confirmation reference describes charging the owner's card. [Printful billing](https://help.printful.com/hc/en-us/articles/50264607936785-How-does-the-Printful-billing-system-work), [API confirmation](https://developers.printful.com/docs/#operation/confirmOrderById). Resolve the selected account's actual funding route, currency, automatic billing/top-up behavior and failed-payment recovery before activation. Never infer a spending cap from this billing summary.

Approved policy remains business-owned working capital before Stripe payouts, no automatic supplier top-up, no charge without Tyson's order-specific approval, and both administrators alerted for missing funding. Supplier tax is a business cost; it is not customer sales tax. Customer refunds do not wait for supplier reimbursement. M-06/M-09/M-13 need separate refund liquidity and production funding evidence.

## 7. Split shipments and claims

Printful provides shipment readback and item quantities; its lifecycle distinguishes partial from all-items-shipped. [v2 shipments](https://developers.printful.com/docs/v2-beta/#operation/getShipments), [v1 lifecycle](https://developers.printful.com/docs/#tag/Orders-API). Future M-10 must reconcile stable shipment/item IDs and quantities, deduplicate repeated events and bound pagination. Do not count packages to infer all items shipped or equate shipped with delivered. Validate public tracking links; keep delivery details private. Extra packages never authorize another customer shipping charge (REQ-215).

Printful's claim help specifies 30 days after receipt for damaged/misprinted/defective items and after estimated delivery for lost packages. [Claim windows](https://help.printful.com/hc/en-us/articles/50263898892561-How-long-do-I-have-to-submit-a-return-or-exchange-claim). Its standalone-store guidance says it does not accept returns or size/color exchanges for on-demand products. [Returns guidance](https://help.printful.com/hc/en-us/articles/50262233473809-What-should-I-know-about-return-policies-when-selling-on-different-platforms). The returns policy URL yielded mostly navigation in this fetch; it was not treated as verified complete policy text.

Preserve Tyson's approved 14-day customer reporting targets and manual remedy decisions, subject to rights and verified terms. Do not promise a supplier refund/replacement or automatically reject late customers. M-11/M-13 must verify applicable policy, evidence requirements and remedy authority for actual products; replacement spending requires fresh Tyson authorization.

## 8. Finite capacity and recovery envelope

Printful v1 documents 120 general requests/minute and lower endpoint limits; v2 documents rate headers and endpoint-specific constraints. [v1 limits](https://developers.printful.com/docs/#tag/Rate-Limiting), [v2 limits](https://developers.printful.com/docs/v2-beta/#section/Migration-Guide/Are-there-any-changes-to-API-Rate-Limits). Stripe documents global defaults of 100 requests/second live, 25 sandbox, generally 25/second per endpoint, plus concurrency limits and read allocations. These are ceilings, not reserved capacity. [Stripe limits](https://docs.stripe.com/rate-limits).

The following are **engineering candidates only**, requiring capacity measurement and acceptance before REQ-219 implementation:

| Boundary | Candidate finite bound | Required failure behavior |
| --- | --- | --- |
| Cart | 20 distinct selections, 10 units/selection, 50 units total | Reject overflow before quoting; style count remains the separate approved 2–4 launch rule. |
| Application bodies | 32 KiB cart/admin request; 256 KiB webhook/provider response | Enforce streaming limits; oversized provider payload becomes visible reconciliation failure, not truncated success. |
| Transport | 10-second deadline/call; at most 2 concurrent provider calls | A write timeout is unknown, not safe failure; no blind write retry. |
| Provider pacing | Printful 30 calls/minute/store; Stripe 5 calls/second/account, further reduced by observed limits | Coordinate all workers; honor rate headers and Retry-After; reserve recovery capacity. |
| Scheduler | 1-minute cadence; 20 records/page, 2 pages and 60 outbound calls maximum/run | Deadline fencing stays synchronous; prioritize existing cancellation/refund obligations. |
| Recovery | Read retries up to 8 attempts over 24 hours; mail up to 6 attempts over 24 hours | Jitter/backoff, finite horizon, durable exhausted state and workspace alerts. Never discard unresolved financial obligations. |

Exact provider endpoint limits, Workers/D1/mail budgets, scheduler delivery guarantees, order admission limit and shared trip capacity remain unresolved. Model worst-case quote polling, payment readback, refund recovery, every shipment page and notifications per admitted order. Stop admitting checkout before existing obligations become unserviceable. Do not adopt these numbers as an approved load target or buy capacity. No synthetic test or actual load test was run.

## 9. Calendar candidate fixtures

Proposed implementation convention: nationwide US federal holidays with Friday observance for Saturday and Monday for Sunday, including adjacent-year New Year observance. OPM documents that convention for most federal employees; applying it to Tyson's business calendar remains the proposed REQ-208 detail, not a provider guarantee. [OPM federal holidays](https://www.opm.gov/policy-data-oversight/pay-leave/federal-holidays/).

Derived acceptance candidates below use the approved second-business-day rule, exclude the local payment date and end at 17:00 America/Chicago. They are research examples, not executed fixtures.

| Chicago payment date | Deadline local | Deadline UTC | Boundary |
| --- | --- | --- | --- |
| Friday 2026-11-06 | 2026-11-10 17:00 | 2026-11-10 23:00Z | Ordinary Friday |
| Tuesday 2026-11-10 | 2026-11-13 17:00 | 2026-11-13 23:00Z | Veterans Day excluded |
| Wednesday 2026-11-25 | 2026-11-30 17:00 | 2026-11-30 23:00Z | Thanksgiving; Friday still a business day |
| Thursday 2027-12-30 | 2028-01-04 17:00 | 2028-01-04 23:00Z | December 31 observes adjacent-year New Year |
| Friday 2026-03-06 | 2026-03-10 17:00 | 2026-03-10 22:00Z | Spring DST |
| Friday 2026-10-30 | 2026-11-03 17:00 | 2026-11-03 23:00Z | Fall DST |

M-04/M-07 also need payment near local midnight, holiday payment, exact deadline minus/at/plus one instant, delayed webhook, delayed scheduler and concurrent approval/cancellation cases. Pin trusted payment-time semantics; do not substitute webhook arrival time. Resolve the observed-holiday convention before coding without editing approved promises here.

## 10. Blocker handoff and disposition

| Contract still requiring resolution | Downstream slices | Approved requirements affected |
| --- | --- | --- |
| Supplier atomic cost ceiling, complete total/currency and later adjustment scope | M-08, M-09; M-12 completion; M-13 real evidence | REQ-209, REQ-210, REQ-213, REQ-222 |
| Selected API version, mapping/artwork snapshot and readback compatibility | M-01, M-03, M-09 | REQ-201, REQ-203, REQ-210, REQ-214 |
| Quote/session TTL, address equivalence/fields, accelerated checkout and late-payment handling | M-03, M-04, M-06 | REQ-203–REQ-206, REQ-212 |
| Signature/version coverage, external-ID conflict semantics, unknown confirmation and authoritative stop evidence | M-04, M-09, M-10 | REQ-206, REQ-213–REQ-215, REQ-220 |
| Cancellation/dispatch arbitration including stale worker after lease expiry | M-05, M-07, M-09 | REQ-208, REQ-211, REQ-214, REQ-220 |
| Refund identity/status, liquidity, tax reversal/reporting and dispute interaction | M-06, M-09, M-13 | REQ-204, REQ-212, REQ-213 |
| Calendar convention and trusted payment time | M-04, M-07 | REQ-206, REQ-208 |
| Finite bounds, admission model, real shared budgets and retry exhaustion | M-02 onward as relevant; M-12/M-13 | REQ-202, REQ-218–REQ-220, REQ-222 |
| Actual products, eligibility, funding, tax, claim terms, recipients and retention | M-10, M-11, M-13 | REQ-201, REQ-204, REQ-213, REQ-215–REQ-219, REQ-222 |

M-00 has no open prerequisite in the local breakdown, but this research does not mark it complete or make blocked slices executable. Documentation supports useful mechanisms; it does not yet prove the owner-required spending guarantee or end-to-end cancellation/quote contracts. Preserve all approved requirements and disabled-provider gates. Resolve engineering contracts with additional primary evidence; seek separately scoped authorization only for actual account/provider verification or any owner-policy change. No implementation fallback that weakens Tyson's rule is proposed.
