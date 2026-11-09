# Use Stripe for merchandise payments and retain Printful fulfillment

On November 7, 2026, the owner selected Stripe instead of Square for merchandise payments, while retaining Printful for fulfillment, and approved an initial collection of 2–4 products total. This supersedes the Square merchandise provider choice in U-003a of `docs/PRODUCTION-DECISIONS.md`; it does not activate sales or change trip-payment policy.

The owner subsequently confirmed that customers will browse and select products on Tyson's website and pay through Stripe-hosted Checkout. All launch products will be made and shipped by Printful; Tyson-stocked products are excluded from the initial release. The initial collection remains 2–4 products, with specific items deliberately deferred rather than selecting the suggested shirts and hat.

Customers may purchase multiple products and variants in one cart and check out as guests without creating an account. Initially, paid merchandise orders require Tyson's approval before release to Printful for production. Payment receipt and production approval are separate milestones; customers must be told when payment is received but production approval is still pending.

Tyson will review paid orders within two business days, disclosed before checkout. Orders Tyson cannot approve receive a full refund, including shipping and tax; substitutions require the customer's explicit agreement. Launch requires a paid-order email alert to Tyson and customer emails for payment received/pending approval, production release, shipping/tracking, and cancellation/refund. This changes the merchandise notification requirement only, not trip notifications or current provider activation permissions.

Orders not approved within two business days automatically cancel and initiate a full refund, notify Tyson and the customer, and must not subsequently be released to Printful. Customers may cancel for a full refund until release to Printful; cancellation after release is not guaranteed. Refund initiation is not proof that funds have reached the customer.

Tyson will review and approve orders in the protected guide workspace, with payment status, items/variants, delivery details, and fulfillment cost visible together. Production approval authorizes supplier submission; it does not establish that Printful accepted the order or started production. Coordination of approval, cancellation, timeout, and supplier submission must preserve these boundaries.

On November 8, 2026, the owner confirmed that approval expires at 5 p.m. America/Chicago time on the second business day after payment, excluding weekends and US federal holidays. The payment date is not counted. The exact deadline is shown to Tyson and the customer; a Friday payment expires Tuesday at 5 p.m. unless a holiday intervenes. Holiday observance details remain to be specified in acceptance criteria.

Guest customers receive a secure email link to view order status and cancel while cancellation remains available, without creating an account. Delivery details remain private; refund-pending and refund-completed states must be distinguished.

Launch excludes change-of-mind and customer-selected wrong-size returns for made-to-order products, subject to applicable consumer rights and verified supplier terms. Damaged, defective, or incorrect items receive support through Tyson. Clear size guides and the returns policy must be available before payment; claim deadlines and remedies remain to be specified.

An uncertain Printful submission enters Needs attention, alerts both Tyson and Cooper, and blocks duplicate submission until actual supplier status is verified. An uncertain supplier response is not evidence of rejection and must not trigger a refund while production may already be underway. Failed or unresolved refunds remain visibly pending, alert Tyson, and require follow-up; only Stripe-confirmed successful refunds may be presented as completed.

Only Tyson may approve production or authorize spending. Both Tyson and Cooper may inspect orders and investigate technical failures; technical administrator access does not grant spending authority. Existing owner-approved automatic customer refunds remain required; additional discretionary spending or refund authority must not be inferred from technical access.

Refund failures and undeliverable order emails alert both Tyson and Cooper, without changing Tyson-only spending authority. Tyson's production approval is limited to the specific order and supplier cost shown; a higher supplier cost before submission requires fresh approval. Neither higher supplier costs nor approval changes authorize charging the customer extra.

Customers see merchandise, separately charged shipping, tax, and the final total before payment, with no additional charges afterward. Launch does not promise free shipping.

Designs and fulfillment variants are maintained in Printful. The protected website guide workspace manages storefront product selection, descriptions, and retail prices without code edits. Publishing products or changing retail prices requires Tyson's approval; catalog edits do not authorize supplier purchases.

Customers needing a different shipping address before supplier release cancel and reorder rather than edit a paid order, because shipping and tax may change. After release they contact Tyson, with no guarantee of an address change. Launch checkout uses USD only and excludes discount codes, gift cards, and customer personalization; customers select standard products, sizes, colors, and quantities.

The website collects the shipping destination before requesting a Printful shipping estimate, then supplies that shipping charge to Stripe-hosted Checkout without markup. Cart or destination changes require a new quote. A paid order whose shipping address differs from the quoted destination must be blocked from fulfillment and canceled/refunded rather than charged extra. Quote validity and Checkout address reconciliation need explicit implementation verification; hosted Checkout is not assumed to recalculate Printful shipping dynamically. Existing US50/DC, per-product eligibility, and no-pickup launch restrictions remain unchanged.

The owner approved Stripe Tax usage fees for customer sales-tax calculation, subject to business/tax review and verified registrations and product tax settings. This does not authorize tax registrations, subscriptions, or provider activation. Supplier-side tax charged by Printful is a separate business cost.

Printful will use a Tyson/business-owned billing method with working capital sufficient for approved production before Stripe payouts arrive. Missing funding blocks fulfillment and alerts both Tyson and Cooper. No supplier charge is authorized without Tyson's order-specific approval; this planning decision does not authorize billing setup or purchases.

Customers are asked to report damaged, defective, or incorrect items within 14 days of delivery and missing shipments within 14 days after estimated delivery. These reporting targets leave time for supplier claims and do not override applicable consumer rights or verified supplier terms. Tyson manually reviews claims, requests relevant evidence such as photographs, and authorizes an appropriate replacement or refund; replacement spending is never automatic. Technical issues identified during claim handling must notify Cooper immediately, without transferring Tyson's remedy or spending authority.

Orders may ship in multiple packages, with separate tracking for each shipment and no additional shipping charge to the customer. This is disclosed before checkout. Orders remain partially shipped until all items have shipped; shipment is not represented as delivery.

Checkout pauses whenever required shipping, tax, product availability, or payment services cannot be verified; browsing remains available without guessing totals or accepting an unverifiable order. Email failures do not remove orders or alerts from the guide workspace. Notification delivery uses bounded retries and visible failure indicators; failure must not lose an order, restart production, or falsely mark a notification delivered.

Merchandise remains non-purchasable until Tyson approves the actual 2–4 products, prices, policies, funding, and controlled end-to-end verification. Implementation and testing may be planned before specific products are selected, but fixtures and mock results cannot establish readiness to sell. These planning approvals do not authorize live charges, supplier purchases, provider activation, or deployment.

The owner confirmed the final shared understanding and authorized preparing a specification/task breakdown, not implementation. See the [Merchandise PRD](../MERCHANDISE-PRD.md) and [tasks](../MERCHANDISE-TASKS.md). The existing production merchandise implementation is Square-specific and does not implement these decisions. Execution requires verified Printful cost/confirmation boundaries, quote/address reconciliation, concurrency, recovery, security, and calendar acceptance contracts; no direct Stripe-to-Printful integration is assumed. Specific products remain deliberately deferred. Implementation, issue publication, provider activity, and launch authorization remain pending.
