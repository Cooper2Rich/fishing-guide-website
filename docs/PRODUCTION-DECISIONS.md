# Tyson Rich Outdoors — Production planning decisions

**Status:** Production PRD approved on October 18, 2026; the October 21 owner amendment sets the current deposit deadline range to **31 minutes–3 days (72 hours)**. The interview is complete after 19 questions; question 20 is unused. See the approved [Production Website PRD](PRODUCTION-WEBSITE-PRD.md).

**October 21, 2026 owner amendment:** The minimum business deposit window is now **31 minutes** (maximum remains 72 elapsed hours). The owner selected this after native Stripe latency invalidated an exact 30-minute business window. Stripe’s separate 30-minute native-session minimum and the final-30-minute preparation rules remain unchanged; never extend an already approved deadline.

**Started:** October 18, 2026

**Interview limit:** On October 18, 2026 the client requested completion within the next 20 questions. Start this remaining-question count after U-002f. Ask one coherent question at a time, number every question (including clarifications), and finish the production PRD within that cap. Do not spend questions on routine engineering choices that can be documented as proposed defaults. Material business defaults still require the client's approval, within the same limit.

**Source:** [Website Design PRD](WEBSITE-DESIGN-PRD.md) and the client’s production-planning request. The design PRD is preserved as the baseline; this ledger records the subsequent decisions and their final approval in U-013. Earlier pending/proposed wording inside the chronological history is superseded by U-013 and the approved production PRD. This interview has not started production implementation or provisioned accounts.

## Confirmed requests

| ID | Classification | Client instruction | Affected requirements |
| --- | --- | --- | --- |
| K-001 | Known | Write the production application in TypeScript. The Java demo is the design reference. Framework choice is still open. | Production implementation constraint |
| K-002 | Known | Use Square Free and Printful Free for merchandise, replacing the original Shopify preference. Under approved DF-01, the website's Merch tab opens a branded local photo showcase linking to Square products/store. Manage merchandise products/orders in Square and supplier designs/fulfillment in Printful; replace the demo's custom merchandise editor/cart. | D-019–D-022; U-003a; U-013 |
| K-003 | Known | Use Stripe Checkout for online booking deposits, while Square handles merchandise. At launch, the guide approves availability/details before the customer receives a link to pay a fixed $75 USD deposit per trip online. Successful deposit payment confirms the reservation automatically. The remaining balance is paid directly to Tyson at the start of the trip; he records payment in the workspace. This deposit rule applies to online payments only. Customer cancellations more than 48 hours before the scheduled start refund the $75 deposit; at 48 hours or less it is non-refundable. Tyson sets each deposit window from **31 minutes to 3 days (72 elapsed hours)**, before trip start; unpaid requests automatically expire, their links are disabled, and their holds are released at that deadline. | D-014–D-015; U-006a; U-013 |
| K-004 | Known | Cloudflare D1 stores durable business records and R2 Standard stores uploaded photos, replacing the original Railway preference. Require cost controls to stay within free allowances. Commerce/payment record boundaries remain dependent on the selected integrations. No account is provisioned. | D-023–D-024; U-004a |
| K-005 | Known | Cloudflare Workers hosts the TypeScript website/backend and static assets, replacing the original Vercel preference. Require cost controls to stay within free allowances. No deployment has started. | Production hosting constraint; U-004a |
| K-006 | Known | Require $0 in monthly platform fees. Payment processing fees are acceptable. Annual business-domain registration/renewal is a separate planned expense under U-011a; the exact name and cost must be checked before purchase. Selected merchandise services also have per-order production/shipping costs. | Budget; all integrations; U-011a |
| K-007 | Known | The client requested moving off granular payment-policy questions and prioritizing the backend, logins, software integration, and unified administration. Continue one question at a time within the existing 20-question cap. | Interview priority; production architecture/access |
| K-008 | Known | Tyson and the client both have administrator access to the website guide workspace, using their separate Google accounts. Only their two approved identities are authorized; other Google users do not gain access by signing in. The later instruction in U-010a creates a specific permission exception: only Tyson can approve/confirm a trip time slot. Provider ownership/roles remain separate. | D-023; production authentication and permissions; U-010a |
| K-009 | Known | Tyson / the business owns the hosting, database, merchandise, and payment provider accounts. Add the client as an administrator wherever the selected provider and plan support it. Website administrator permissions are equal except for Tyson-only slot approval; provider ownership and supported provider roles are separate. | Production account ownership and setup |
| K-010 | Known | Trip customers do not need accounts. They submit contact details and use private email links to view their request and pay the deposit after guide approval. This does not decide the merchandise provider's customer-account behavior. | Production customer booking access; D-014–D-015 |
| K-011 | Known | Merchandise supports stock held and fulfilled by Tyson / the business alongside print-on-demand items produced and shipped by Printful. Fulfillment method must be identifiable per product/order line. Monthly paid plans are excluded; processing, production, and shipping remain per-order costs. | D-019–D-022; U-009a and U-003a |
| K-012 | Known | The merchandise page must use actual merchandise photos and integrate visually with the rest of the website. Preserve the brand identity, clean layout, and coherent navigation when leading into Square shopping/checkout. | D-003–D-006; D-019; U-003b |
| K-013 | Known | Allow multiple bookings on the same day when their reserved times do not overlap. Tyson sets each trip's start/end times and can block travel and preparation time. Approved unpaid holds and confirmed bookings must participate in conflict prevention. | Production calendar and availability; U-007a |
| K-014 | Known | Use Resend Free for launch booking email only. Send operational booking alerts only to Tyson, not the client. Send no pre-approval customer booking email. Only Tyson can approve a time slot; that creates the unpaid hold and triggers the customer's first trip email with the deposit link. Verified deposit payment then confirms the reservation. | Production email triggers, booking states, and permissions; U-010a/b |
| K-015 | Known | Tyson / the business does not yet own a domain. Plan annual business-owned domain registration and renewal separately from the $0 monthly software budget. Exact name, availability, registration/renewal prices, ownership setup, and purchase remain later setup decisions. | Website address and email sender setup; U-011a |
| K-016 | Known | Near free-service limits, prioritize existing booking operations, alert Tyson, and temporarily pause affected new online requests and uploads. Show a “Call Tyson” message with (903) 286-3878. Preserve business records and operate within free allowances. | Budget controls and failure behavior; U-012a |
| K-017 | Known | Retain website inquiries and booking history until explicitly deleted. Provide archive and export tools so administrators can clear the active inbox without losing history. Archiving does not cancel a trip, release its reserved capacity, or erase its payment references. | Production retention and workspace records; U-004b |
| K-018 | Known | Launch merchandise shipping is limited to all 50 United States states and Washington, DC, subject to each product's availability and shipping eligibility. | Merchandise launch territory; U-009b |
| K-019 | Known | The client approved all production PRD details/defaults DF-01–DF-08 except that Tyson's selectable payment deadline must range from **31 minutes to 3 days**. Preserve that application-owned deadline across shorter Stripe session replacements; no link visit/reissue/retry resets it. | U-013; P-012–P-015, P-019, P-027, P-029–P-030; DF-03 |

## Uncertainty ledger

The final product choices are resolved below. Remaining account, content and technical validation work has an owner and safe temporary behavior in P-029; it is not another pending product interview.

| ID | Classification | Decision to resolve | Why it changes the build | Status |
| --- | --- | --- | --- | --- |
| U-001 | Known — resolved | $0 monthly platform fees take priority; processing fees are allowed and alternative services may be considered | Governs platform selection; no recurring platform spending is approved | Client chose option 2 on October 18, 2026 |
| U-002 | Known — resolved | Only Tyson approves the slot, creating an unpaid hold and triggering the customer's deposit email. Verified $75 payment confirms the reservation. Tyson selects a 31-minute–72-hour deadline; unpaid links/holds expire and release capacity. Balance is collected directly at trip start | Determines reservation/payment states, availability holds, and refund handling | U-002a–g, U-010b and U-013; P-012–P-017 and DF-03/DF-04 specify phone bookings and integration boundaries |
| U-003 | Known — resolved | Square handles merchandise catalog/cart/checkout/orders, Printful handles supplier fulfillment, and a branded website photo showcase links into Square | Replaces the demo's local commerce and preserves actual-photo visual continuity | U-003a/b and U-013; DF-01 approved; P-020–P-021 |
| U-004 | Known — resolved | Cloudflare Workers/D1/R2 with free-limit controls; durable history, archive/export, reviewed deletion and recovery | Determines storage, recovery and provider boundaries | U-004a/b, U-012a and U-013; DF-05/DF-08 approved; feasibility/migration gates in P-029 |
| U-005 | Known — resolved | Two approved Google admins; only Tyson approves slots. Business owns providers; customer booking access uses scoped email links without accounts | Defines identities, sessions, recovery and authorization | U-005a–d, U-010a and U-013; DF-02/DF-03 approved; actual identities/provider invitations are setup gates |
| U-006 | Known — resolved | Stripe booking deposits, safe attempt replacement within a fixed deadline, verified payment/refund reconciliation; Square merchandise | Defines card-data boundaries, retries and duplicate protection | U-006a and U-013; P-014–P-017/DF-03; provider sandbox proof required before live activation |
| U-007 | Known — resolved | Multiple non-overlapping bookings, guide-set times, travel/preparation blocks and configured seasonal availability | Determines calendar conflict protection and eligible request options | U-007a and U-013; P-007/P-010/P-012/DF-06; Tyson supplies actual seasonal configuration before enabling it |
| U-008 | Known — resolved | Strict 48-hour cancellation/transfer cutoff, full refund or transfer for guide cancellation, customer-request intake and admin-issued refunds | Determines customer terms and money movement | U-008a/b/c and U-013; P-017/DF-04 specify repeated changes, receipt times, outstanding credit and post-start handling |
| U-009 | Known — resolved | Tyson-held stock plus Printful items through Square; US 50 states/DC subject to product eligibility; gated shipping/stock/tax/returns configuration | Determines commerce setup and fulfillment responsibilities | U-009a/b, U-003a and U-013; DF-07 approved; owner configuration gates in P-029 |
| U-010 | Known — resolved | Resend Free only, Tyson-only staff alerts, first customer email after Tyson approves the slot; verified payment confirms reservation | Determines email recipients/triggers and durable delivery handling | U-010a/b and U-013; P-018/DF-08 specify delivery/retry/reminder behavior; sender-domain verification remains setup |
| U-011 | Known — resolved; setup pending | Business-owned annual domain outside monthly budget; owner supplies actual domain/content and launch sign-off | Determines address, sender verification and published content | U-011a and U-013; P-029 assigns owners, temporary behavior and resolution points |
| U-012 | Known — resolved | $0 monthly software target; reserve existing booking capacity, alert Tyson and pause affected new requests/uploads near free limits | Determines thresholds, rate limits and phone fallback | U-012a and U-013; P-024/DF-08 approved; measured free-plan fit is a launch-validation gate |
| U-013 | Known — resolved | All DF-01–DF-08 approved except the deadline range is originally corrected to 30 minutes–3 days; minimum amended to 31 minutes on October 21 | Finalizes the product contract and separates long booking holds from shorter Stripe sessions | Question 19 answered; PRD ready with stated assumptions; interview complete, question 20 unused |

## Cost evidence checked October 18, 2026

- **Vercel:** the free Hobby plan is restricted to personal, non-commercial use. Pro is the business-oriented plan, with a published $20/month platform fee, included usage credit, and potential additional charges. This commercial fishing/merchandise website cannot assume eligibility for free Hobby hosting. [Hobby restrictions](https://vercel.com/docs/plans/hobby), [Pro plan](https://vercel.com/docs/plans/pro-plan).
- **Shopify:** the regular online-store offering uses paid plans after introductory promotions. A free trial is not a permanent zero-cost production plan. Select an appropriate plan after deciding the integration; do not assume a Starter or limited-channel plan supports every custom storefront requirement. [Shopify plans](https://www.shopify.com/pricing).
- **Railway:** publishes Free, Hobby, and Pro offerings with different allowances and limits. Free eligibility/resource capacity must be assessed for the actual production database and photo requirements; do not promise a free production data service without sizing it. [Railway pricing and limits](https://railway.com/pricing).
- **Booking processor candidate, not selected:** Stripe standard US domestic-card pricing is published as 2.9% + 30 cents per successful transaction, with no setup or monthly fee for standard payments. Other payment methods, card types, refunds, disputes, and optional services can have different costs. This is evidence that zero monthly processor fees and zero transaction fees are different requirements. [Stripe standard pricing](https://stripe.com/pricing?pi_campaign_id=44830).

Pricing and plan eligibility must be rechecked before purchasing or launching. No subscription, payment provider, account, or spending authorization is established by listing these sources.

### Selected hosting/data platform — evidence checked October 18, 2026

**Client-selected direction (U-004a):** Cloudflare Workers for the TypeScript application/backend and static assets, D1 for durable business records, and R2 Standard for uploaded photographs, with cost controls to remain within free allowances. Keep the separate website guide workspace and approved Google sign-in. Merchandise, payment processing, and outbound email remain separate integrations; this choice does not select them.

- **Workers Free:** 100,000 dynamic requests/day and 10 ms CPU/request; static asset requests are free and unlimited. Exceeding the free daily request allowance produces errors, rather than automatically granting paid capacity. CPU-heavy image processing or authentication must fit the selected runtime; verify the implementation before launch. [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/), [Workers limits](https://developers.cloudflare.com/workers/platform/limits/).
- **D1 Free:** 5 million rows read/day, 100,000 rows written/day, 5 GB total storage across the account, and a 500 MB maximum per database. Queries fail after daily limits are exhausted. Free point-in-time recovery covers 7 days; a separate export/backup policy still needs to be specified. [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/), [D1 limits](https://developers.cloudflare.com/d1/platform/limits/).
- **R2 Standard:** Free allowances include 10 GB-month of storage, 1 million Class A operations, and 10 million Class B operations/month, with free direct egress. Usage beyond the allowances is billed; enabling R2 uses a subscription checkout flow. It is not a provider-enforced zero-dollar spending cap. [R2 pricing](https://developers.cloudflare.com/r2/pricing/), [R2 setup](https://developers.cloudflare.com/r2/get-started/).
- **Provider access:** Cloudflare documents inviting account members and assigning scoped roles. This supports evaluating the business-owner/client-administrator arrangement; final roles and recovery access must be confirmed during setup. [Account members](https://developers.cloudflare.com/fundamentals/manage-members/manage/).

**Cost/readiness condition:** Selecting this platform does not authorize R2 overage charges, paid upgrades, or account provisioning now. Before setup, specify enforceable application usage/upload limits, private storage access, provider-side exposure, notifications, and behavior when free allowances are near exhaustion. If a safe arrangement cannot meet the approved budget, bring that conflict back for an explicit decision. Do not represent the platform as unlimited free hosting or guaranteed free operation at any traffic level. Retain website availability and database recovery limitations explicitly in the final PRD.

### Merchandise selection and supporting research — October 18, 2026

- Shopify's regular plans require a subscription after introductory promotions. The original Shopify preference therefore still conflicts with a permanent $0 monthly platform budget. [Shopify pricing](https://www.shopify.com/pricing).
- Square advertises a Free plan without monthly subscription costs and online product listings with photos and variations. Its plan-specific features, staff roles, APIs, and fulfillment integrations still need evaluation for this project's exact requirements. Do not infer that its hosted storefront's features are automatically available in a custom Cloudflare storefront. [Square online plans](https://squareup.com/us/en/online-store/plans), [Square online store](https://squareup.com/us/en/online-store).
- Big Cartel's Gold plan supports five product listings but only one image per product, conflicting with the agreed multiple-photo merchandise requirement if used as the primary storefront. [Big Cartel plans and features](https://www.bigcartel.com/resources/help/article/unlock-premium-features).

**Selection dependency:** Establish whether Tyson stocks and fulfills merchandise, uses a print-on-demand supplier, or needs both before recommending the commerce integration. No merchandise platform, supplier, fulfillment arrangement, or spending is selected by this research.

**Update after U-009a:** The client selected both fulfillment methods. Square Free plus Printful Free is now a candidate for a linked merchandise store, with stocked items handled by Tyson and supplier-synced items handled by Printful. This would move merchandise product/order management from the demo guide editor into the providers' dashboards; that change requires the client's explicit choice in question 10.

**Selection in U-003a:** The client chose Square Free and Printful Free, with the Merch tab opening the linked store. This supersedes the preceding candidate language and the original Shopify preference. The custom website shop alternative below is not selected. Provider setup, actual merchandise publication, and supplier charges have not begun.

- Printful documents a direct Square connection that syncs products and imports orders for supplier fulfillment. It also documents manual shipping-rate configuration; live supplier shipping rates are not included in that connection. Mixed stocked/supplier orders, stock-item exclusion from supplier fulfillment, shipping charges, and partial shipment statuses require explicit configuration and launch verification. [Square connection guide](https://help.printful.com/hc/en-us/articles/50262773455249-How-do-I-connect-Square-with-Printful), [Integration features](https://www.printful.com/integrations/square).
- Printful Free has no monthly subscription fee. Production, shipping, applicable taxes, and optional services are separate per-order costs; the customer pays the storefront while the business pays Printful for fulfillment. A supplier charge may therefore need to be funded before storefront funds reach the business's bank account. No paid membership or actual fulfillment charge is authorized by evaluating this candidate. [Printful plans](https://www.printful.com/plans), [Printful costs](https://help.printful.com/hc/en-us/articles/50261163157905-How-much-does-Printful-cost), [Billing flow](https://help.printful.com/hc/en-us/articles/50264607936785-How-does-the-Printful-billing-system-work).
- Printful documents invited user roles including Admin and Admin/Owner. Confirm supported account identities and access during setup; separate website Google sign-in is not a universal provider login. [Printful account users](https://help.printful.com/hc/en-us/articles/50261125011345-Can-I-add-users-to-my-Printful-account).
- The alternative is retaining the custom website shop and merchandise management in the guide workspace, with a payment-provider checkout and supplier integration to be specified. This retains more application-owned inventory, order, shipping, and reconciliation logic. Do not assume that a hosted-store integration automatically supports a custom storefront.

### Booking checkout research and selection — evidence checked October 18, 2026

The chosen merchandise platform does not automatically select the booking payment provider. This is an integration decision; preserve all approved deposit, cancellation, transfer, and balance rules.

**Selection in U-006a:** The client chose Stripe Checkout for booking deposits, with Square handling merchandise. The Square booking alternative below is historical comparison, not the selected implementation.

- **Stripe Checkout candidate:** Stripe provides a hosted payment page with one-time checkout sessions. Standard payments have no setup/monthly platform fee; US standard domestic-card pricing is published as 2.9% + $0.30, subject to method/card/account differences. Checkout is included in standard payments pricing. The business would have a separate Stripe account, while the website guide workspace manages its booking workflow through private server-side integration. [Stripe pricing](https://stripe.com/pricing?pi_campaign_id=44830), [US standard-card fee confirmation](https://support.stripe.com/questions/price-change-for-cards-entered-manually-in-the-dashboard), [Checkout pricing](https://stripe.com/payments/checkout), [Hosted checkout](https://docs.stripe.com/payments/checkout).
- **Stripe expiry constraint, rechecked after U-013:** A Checkout Session's creation-time `expires_at` must be 30 minutes to 24 hours from creation; the update API does not offer an expiry-extension input. The approved booking window is separately **31 minutes–72 hours**. DF-03 therefore specifies a stable application-owned payment entry, safely serialized replacement attempts, and proactive preparation of a final session expiring at the original booking deadline before the last 30 minutes. An early session expiry closes that attempt only; it does not release the still-valid booking hold. Every attempt stays within the booking deadline. Verify these mechanics, payment races and outage recovery before live activation. [Checkout Session creation](https://docs.stripe.com/api/checkout/sessions/create), [Update Session](https://docs.stripe.com/api/checkout/sessions/update), [Expire Session](https://docs.stripe.com/api/checkout/sessions/expire).
- **Square candidate:** Its APIs create hosted payment links and report payment status changes through webhooks. Deleting a payment link cancels its associated order. This could reuse the business's commerce/payment account, but does not by itself establish automatic deadline expiry, single-payment behavior, or equivalence to Stripe session semantics. Specify and verify those requirements before accepting the integration. [Create payment link](https://developer.squareup.com/reference/square/checkout-api/create-payment-link), [Delete payment link](https://developer.squareup.com/reference/square/checkout-api/delete-payment-link), [Payment webhooks](https://developer.squareup.com/docs/payments-api/webhooks).
- **Square fees:** Use the current US plan and payment channel's fees; older supplier documentation quoting 2.9% + $0.30 is not authoritative for every Square Free channel. [Current Square payment fees](https://squareup.com/us/en/payments/our-fees).

**Approved technical baseline under U-013:** Provider-hosted card collection, server-held credentials, verified events, idempotent payment/refund records, reconciliation, and no card details stored in D1. Selecting a provider and approving the design does not provision it or authorize live charges.

### Selected booking email service — evidence checked October 18, 2026

**Client-selected service (U-010a):** Resend Free for transactional booking emails sent by the TypeScript backend. Current published free allowances are 3,000 emails/month and 100/day. Each recipient consumes quota; customer and Tyson messages count separately. Use the Free plan and keep paid overages/upgrades disabled. Specify reserved capacity, an application outbox, retries, and visible failed/pending delivery; a successful send request is not proof the recipient received it. [Resend pricing](https://resend.com/pricing), [Account quotas](https://resend.com/docs/knowledge-base/account-quotas-and-limits).

**Domain dependency:** Production sending requires adding and verifying a domain the business owns. A free hosting address is not automatically a sender domain under the business's control. U-011a approves planning annual registration/renewal separately from the monthly software budget; exact domain selection, acquisition, DNS access, and verification remain setup inputs. [Verified domains](https://resend.com/docs/dashboard/domains/introduction).

**Client-corrected scope:** Send operational booking alerts to Tyson only; do not copy the client. The first customer trip email, with private access and the deposit payment link, follows Tyson's approval/confirmation of the slot. Do not send an automatic customer inquiry acknowledgement or pre-approval request-access email. Display request submission feedback on the website instead. The guide workspace remains the durable record; staff alerts link to its protected pages rather than expose customer access tokens. Later customer updates, reminders, reply handling, and suppression of obsolete queued messages need explicit draft defaults and must respect this first-email gate. Marketing campaigns and automatic SMS are outside the selected launch scope.

## Decision log

### U-001 — Budget priority

**Client answer:** Option 2, October 18, 2026. Require zero monthly platform costs and consider alternative services, while allowing payment processing fees. TypeScript remains the requested language. This permits evaluating replacements; it does not select a provider, authorize a subscription, or approve a paid upgrade.

### U-002a — Approval before payment

**Client answer:** “Approval first to start,” October 18, 2026.

**Launch rule:** A customer submits an unconfirmed trip request. Tyson reviews the requested date, destination, and trip details, then approves the request before the customer receives a payment link. Initial inquiry submission must not collect payment or automatically confirm a reservation. Instant paid booking is outside the launch scope unless separately approved later.

**Resolved later:** The online payment structure, reservation-confirmation trigger, guide-chosen deposit deadline, and automatic unpaid expiry are recorded in U-002b/d/e/f below.

### U-002b — Online deposit, balance later

**Client answer:** “Let’s do a deposit, with the remaining balance paid later. This is for online payments only,” October 18, 2026.

**Online payment rule:** After guide approval, the online payment link collects a deposit rather than the full trip price. The remaining balance is payable later. Do not apply this as a mandatory deposit policy for phone or in-person payment arrangements without a separate decision. The later balance is not assumed to be paid online, automatically charged, or due on a particular date.

**Resolved later:** The fixed per-trip amount, confirmation trigger, and direct balance collection at the trip start are recorded in U-002c/d/g. Refund/cancellation operations and exceptions are tracked under U-008.

### U-002c — Fixed online deposit amount

**Client answer:** “75 dollar deposit for each trip. Non-refundable two days prior to booking the trip,” October 18, 2026.

**Confirmed amount:** Collect a fixed **$75 USD deposit per approved trip** through the online payment link, rather than a percentage or a per-angler deposit. The remaining trip balance is paid later. No additional payment deadline or fee treatment is inferred.

**Clarification:** The initial two-day wording was ambiguous. U-008a below records the client’s confirmed cancellation cutoff relative to the scheduled trip start.

### U-008a — Customer cancellation refund cutoff

**Client answer:** “The $75 deposit is refundable more than 48 hours before the trip starts and non-refundable at 48 hours or less,” October 18, 2026.

**Confirmed customer-cancellation rule:**

- If cancellation is received strictly more than 48 hours before the scheduled trip start, refund the $75 deposit.
- If cancellation is received exactly 48 hours before the start or later, the $75 deposit is non-refundable under this customer-cancellation rule.
- Measure elapsed hours from the scheduled start, not from the booking or payment date and not as two calendar dates. Approval therefore needs a specific scheduled start time (dependency U-007).

**Resolved subsequently:** U-008b/c and approved P-013/P-017/DF-04 define customer-request intake, administrator-issued verified refunds, rescheduling and post-start/no-show handling. The guide/weather cancellation exception takes precedence over this customer-cancellation cutoff.

### U-002d — Deposit payment confirms an approved reservation

**Client answer:** Option 1, October 18, 2026: guide approval → $75 deposit paid → reservation confirmed.

**Confirmed rule:** After Tyson has approved the trip, verified successful payment of its $75 deposit automatically changes the request into a confirmed reservation. No second manual confirmation by Tyson is required. An initial inquiry or merely opening the payment link must not confirm the reservation.

**Resolved subsequently:** P-014–P-019/DF-03 specify confirmation notifications and failed/late payment handling. U-002e/f records the guide-chosen deadline and automatic unpaid expiry. Do not treat approval alone as a confirmed reservation.

### U-002e — Guide chooses each deposit deadline

**Client answer:** “Tyson Chooses,” October 18, 2026.

**Confirmed rule:** When approving a trip and sending its deposit payment link, Tyson selects a payment deadline for that specific request. The unpaid hold uses that chosen deadline, not a fixed 24- or 48-hour default. The customer must be able to see the deadline in the payment instructions.

**Resolved in U-013:** The October 18 decision selected a 30-minute–72-hour window; the October 21 owner amendment changes only the minimum to 31 minutes. Reissuing a link or replacing a provider session never extends it; a new deadline after expiry needs a new Tyson approval/conflict check. P-015/DF-03 define payment races, reconciliation and automatic expiry/release; late payment never automatically revives a trip.

### U-002f — Automatic expiry and hold release

**Client answer:** “Automatically expire the payment link and release the trip’s hold,” October 18, 2026.

**Confirmed rule:** At Tyson's selected deposit deadline, an approved request without a successful deposit payment automatically expires. Disable its payment link and release its trip hold without requiring Tyson to act. An expired link must not accept a new payment or confirm a reservation. The released slot may be considered for another trip.

**Engineering rules finalized in U-013:** P-012–P-015/DF-03 specify idempotent expiry/payment events, payment-versus-expiry races, provider-enforced attempt expiry, overlapping holds and an exception path for unexpected late payments. A provider session expiring before the approved booking deadline does not end that hold. No operation silently re-confirms an expired or unavailable trip.

## Completed interview and count

**Questions issued in this capped round:** 19 of 20. **Answers received:** 19. **Interview:** Complete. Question 20 is unused; no product answer remains pending.

Question 19 approved the consolidated production PRD/defaults with the deadline range corrected to 30 minutes–3 days on October 18. The owner amended the minimum to 31 minutes on October 21. The finished PRD assigns remaining setup/validation gates an owner, temporary behavior and resolution point. Those gates do not reopen the product interview.

**Client steering after question 3:** Prioritize backend architecture, software integration, and logins now. Stop spending the interview on granular payment details. Preserve the approved payment rules and cover routine operational details through explicit proposed defaults in the consolidated draft, with any material choices included in the remaining review budget.

The approved production PRD is a separate document preserving the design baseline and stable requirement references. Technical defaults, provider limits, launch gates and remaining risks are explicit. U-013 records final approval; implementation and setup remain separate future work.

### U-002g — Balance collection (question 1 of 20)

**Client answer:** “Pay the remaining balance directly to Tyson at the start of the trip,” October 18, 2026.

**Confirmed rule:** For a trip with a paid $75 online deposit, calculate the remaining balance from the approved trip total less the deposit. That balance is due directly to Tyson at the start of the trip. The guide workspace shows the amount and lets Tyson mark it paid. Do not send a mandatory second online payment link or automatically charge a stored card for this balance.

**Scope note:** This does not promise that Tyson accepts any particular in-person method (cash, card reader, or transfer). The website records direct collection; accepted methods can be communicated by Tyson. Phone/in-person bookings without an online deposit remain a separate booking workflow decision.

### U-008b — Guide cancellation before the trip (question 2 of 20)

**Client answer:** “If Tyson cancels, let the customer choose a full $75 refund or transfer the deposit to a new date,” October 18, 2026.

**Confirmed rule:** When Tyson cancels a trip before its scheduled start, including for weather or safety, offer the customer either a full $75 deposit refund or transfer of that deposit to an agreed replacement date. The customer chooses. This exception applies even when fewer than 48 hours remain before the original trip start; the customer-cancellation forfeiture rule must not override it. A transferred deposit is applied once to the replacement trip and is not charged again solely because Tyson cancelled.

**Resolved in U-013:** Approved DF-04 permits private-page/phone requests, retains refundable credit while the customer's choice is unresolved, and handles post-start disputes personally with recorded adjustments. This pre-trip cancellation rule does not automatically impose a new charge after an early termination.

### U-008c — Customer-requested date changes (question 3 of 20)

**Client answer:** “Use the same 48-hour cutoff. Transfer the $75 deposit with more than 48 hours’ notice. At 48 hours or less, the original deposit is forfeited and a new $75 deposit is required,” October 18, 2026.

**Confirmed rule:** For a customer-requested change received strictly more than 48 hours before the scheduled trip start, transfer the existing $75 deposit to a new date approved by Tyson. If received exactly 48 hours before the start or later, the original deposit is forfeited; the new booking requires a new $75 deposit. Guide-initiated cancellations remain governed by the more favorable customer choice in U-008b.

**Finalized in U-013:** Approved DF-04 specifies administrator-issued refunds, no numeric transfer cap, and each later reschedule's eligibility relative to its current scheduled start. The interview did not reopen these policies through further granular payment questions.

## Backend/access direction — approved through U-013

- Aim for one website guide workspace for normal business operations, backed by the TypeScript application and selected data/integration services.
- Distinguish staff authentication/authorization in that workspace from ownership and recovery access to the hosting, database/storage, email, and commerce providers.
- Provider connections should use server-held credentials or scoped authorizations. The public website must not contain provider secrets, and staff should not need to share one password.
- Unifying day-to-day work does not automatically create a shared login to every vendor dashboard. Provider selection and free-plan capabilities must be checked before promising which actions can be managed inside the workspace.
- Website administrator roles, Google sign-in, provider ownership, and account-free customer booking access are confirmed in U-005a/b/c/d and qualified by Tyson-only approval in U-010a. P-002/P-019/DF-02/DF-03 specify recovery/access behavior. Actual administrator identities and supported provider invitations are setup gates; service credentials remain private.

### U-005a — Website administrators (question 4 of 20)

**Client answer:** “Tyson and I should both have full admin access with separate logins,” October 18, 2026.

**Confirmed rule:** Tyson and the client each receive an individual account with the same full-administrator permissions in the private guide workspace. Both can manage its business records and content. Sessions and recorded changes identify the individual administrator; there is no shared guide credential. Actual account identifiers will be supplied during setup.

**Later permission exception:** U-010a restricts trip time-slot approval/confirmation to Tyson. That specific later instruction takes precedence over the earlier equal-permissions wording. The client remains an administrator for other agreed operations; do not provide a route to bypass Tyson's slot-approval requirement through a different endpoint or manual booking action.

**Scope:** Website workspace access is separate from ownership, billing access, and administrator membership in hosting, database, commerce, or other provider dashboards. Those rights are not assumed from this answer. No accounts or credentials have been provisioned.

### U-005b — Google administrator sign-in (question 5 of 20)

**Client answer:** “Let’s use Google sign-in for both of our admin accounts, restricted to Tyson and me,” October 18, 2026.

**Confirmed rule:** Authenticate each administrator through their own Google account. Authorize the private guide workspace only for Tyson and the client's two approved identities, with equal full-administrator permissions. Successful Google authentication by any other person must not create an administrator account or permit access to private records, uploads, or administrative operations. Enforce authorization on the server for every protected operation, not only in the visible navigation.

**Setup dependency:** Obtain and verify the two account identifiers during setup. The authentication service, session implementation, and recovery process remain to be specified. This decision does not provide a universal login to third-party vendor dashboards or authorize access to unrelated Google data. Do not request passwords or provision accounts during this interview.

**Evidence for the Google option, checked October 18, 2026:** Google supports website sign-in using an existing Google Account. Application authorization remains a separate responsibility; Google authentication alone does not grant workspace access. [Google Sign in with Google overview](https://developers.google.com/identity/gsi/web/guides/overview). The application’s auth service and its free-plan fit remain to be selected.

### U-005c — Provider account ownership (question 6 of 20)

**Client answer:** “Tyson/the business should own the accounts, with me added as an admin wherever supported,” October 18, 2026.

**Confirmed rule:** Establish the hosting, database/storage, merchandise, and payment provider accounts under Tyson / the business's ownership. Add the client using their own administrator identity wherever the selected service and plan support that role. Keep business ownership and recovery control with Tyson / the business. These provider roles do not reduce either person's equal full-administrator access inside the website.

**Provider selection dependency:** Check each service's ownership, administrator invitation, recovery, and plan restrictions before setup. A provider without a free additional administrator role does not authorize sharing an owner password or buying a paid seat; make the supported access arrangement explicit in the final provider recommendation. Actual identifiers and accounts are setup tasks, not provisioned by this interview.

### U-005d — Customer booking access without accounts (question 7 of 20)

**Client answer:** “No account. Let customers use private email links to view their request and pay after approval,” October 18, 2026.

**Confirmed rule:** Customers can submit trip requests using their contact details without creating an account or signing in with Google. Send private email links allowing access to that request and, after guide approval, its deposit payment step. Access is scoped to the relevant request; it must not expose another customer's records or grant guide-workspace access. An initial request still does not confirm a trip or authorize collecting payment before approval.

**Technical details for the consolidated draft:** Explicitly specify expiring and revocable access tokens, safe reissue, rate limits, token storage/redaction, and email delivery failures. Keep request-access expiry distinct from Tyson's deposit deadline; reissuing access must not revive an expired hold or payment authorization. The specific email service is still undecided. Customer account/profile history is outside the trip-booking launch scope; merchandise checkout behavior remains dependent on U-003.

### U-004a — Cloudflare hosting and data (question 8 of 20)

**Client answer:** “Use Cloudflare, with cost controls to keep us within the free allowances,” October 18, 2026.

**Confirmed rule:** Use Cloudflare Workers for the TypeScript website/backend and static assets, D1 for durable business records, and R2 Standard for uploaded photographs. This replaces Vercel and Railway as the selected planning direction. Implement cost controls to keep usage within the free allowances. Keep ownership with Tyson / the business and add the client as an administrator where supported, as agreed in U-005c.

**Engineering and budget constraints:** Define upload/storage and operation budgets covering live and recovery copies, avoid unrestricted public R2 access, limit abusive and repeated requests, expose usage/alerts in the workspace, and specify behavior before free allowances are exhausted. Account-wide usage and out-of-band operations also affect provider bills. Application limits are not a provider-level spending cap; prove the proposed arrangement against the budget before enabling billing exposure. Do not silently upgrade plans, delete business records to free capacity, or treat a failed database operation as a successful booking/payment update.

**Resolved later:** U-012a sets the near-limit phone fallback; U-004b sets retention/archive/export; U-003a selects Square/Printful; U-006a selects Stripe; U-010a selects Resend and corrects recipients. Exact backup/control defaults are in the consolidated draft. No accounts, subscriptions, credentials, or deployments have been created by this decision.

### U-009a — Stocked and print-on-demand merchandise (question 9 of 20)

**Client answer:** “3. Both,” October 18, 2026, selecting both Tyson-held stock and supplier print on demand.

**Confirmed rule:** Support merchandise stocked and fulfilled by Tyson / the business alongside merchandise printed and shipped by a supplier after ordering. Track which party fulfills each product and order line so stocked items are not sent to the supplier for production and supplier items are not treated as Tyson's physical stock. Mixed orders may have separate fulfillment progress; exact customer shipping and tracking behavior must be specified in the production draft.

**Resolved later:** U-003a selects Square/Printful and provider dashboards; U-009b sets US-only shipping. Inventory, rates, pickup, return terms and supplier funding are owner-approved merchandise-launch configuration in the consolidated draft. This decision does not authorize purchasing stock or opening paid supplier subscriptions.

### U-003a — Linked Square and Printful merchandise store (question 10 of 20)

**November 7–8, 2026 amendment:** The owner selected Stripe instead of Square for merchandise payments, with a website-managed catalog/cart and Stripe-hosted guest Checkout. Launch is limited to 2–4 products, all made and shipped by Printful; specific items are deliberately deferred and Tyson-stocked products are excluded initially. Only Tyson authorizes production/spending; the confirmed review, cancellation/refund, notification, and claim policies are recorded in [ADR-0001](adr/0001-stripe-merchandise-payments.md) and the [Merchandise PRD](MERCHANDISE-PRD.md). The Square choice below is historical. Product scope and the documentation handoff are confirmed; integration verification, implementation, issue publication, provider activity, and launch require separate work/authorization. Existing code and provider gates are unchanged.

**Client answer:** “Let’s use Square Free and Printful Free, with the Merch tab opening the linked store,” October 18, 2026.

**Confirmed rule:** Use Square Free as the provider-hosted merchandise storefront, catalog, cart, checkout, and order management system. The website's Merch tab opens its configured store link. Use Printful Free for the print-on-demand supplier connection, designs, and supplier fulfillment; Tyson / the business handles stocked merchandise. Merchandise products/orders are managed in provider dashboards, replacing the demo's custom shop/cart and merchandise editor. Continue to manage trip requests, trip prices, testimonials, and website operations in the Google-protected guide workspace.

**Data/access boundaries:** Square is authoritative for its merchandise catalog, checkout, stock/order records, and commerce payments; Printful is authoritative for its supplier production/shipping records. D1 remains authoritative for website trip requests/reservations/content. Do not maintain a competing editable merchandise catalog in D1. Provider dashboards have separate access and recovery from website Google sign-in. Keep provider ownership with Tyson / the business and add the client in supported administrator roles.

**Budget and setup:** Use the Free plans without paid upgrades. Processing, production, shipping, taxes, and optional supplier service costs are distinct from monthly software fees; exact rates, margins, supplier funding, shipping rules, and terms require configuration before merchandise launch. No accounts, supplier orders, inventory purchases, or live payments have been created by this planning decision. This does not select the booking payment processor or silently enable a custom commerce synchronization feature.

### U-006a — Stripe Checkout for booking deposits (question 11 of 20)

**Client answer:** “Let’s use Stripe Checkout for booking deposits and keep Square for merchandise,” October 18, 2026.

**Confirmed rule:** Use provider-hosted Stripe Checkout to collect the $75 deposit for a guide-approved trip. Connect the business-owned Stripe account to the TypeScript backend using private credentials and verified payment events. Record the booking, approved price, hold/deadline, and payment references in D1. Confirm a reservation only from verified successful payment satisfying its approved booking state, amount, currency, and deadline rules; a browser return page alone is not evidence of payment. Square remains the authoritative merchandise payment provider.

**Scope and setup:** Keep trip approval, status, and operations in the Google-protected guide workspace through the backend integration. Provider ownership/recovery access remains under U-005c. Specify and verify session expiry, duplicate/reordered events, refunds, reconciliation, and failed delivery in the consolidated draft. Stripe activation, identity verification, supported administrator invitations, bank connection, and current applicable fees are setup dependencies. No Stripe account, bank connection, subscription, or live charge has been created by this interview.

### U-003b — Merchandise visual continuity (steering alongside question 11)

**Client instruction:** “Make sure that the merch page with actual merchandise photos still integrates well with the rest of the webpage,” October 18, 2026.

**Confirmed design requirement:** Show actual merchandise photos associated with the items being sold. Match the Tyson Rich Outdoors logo, black/white/lime palette, spacing, image treatment, navigation language, and clean responsive presentation established in the design baseline. Provide a clear path into the Square shop and back to the main website. Do not fabricate products, product photographs, or availability for the live storefront.

**Proposed design refinement — confirm in consolidated draft:** Add a branded `/merch` showcase inside the TypeScript website, with product photographs/cards and links to the corresponding Square listings plus a shop-all link. The Merch tab can open this showcase, which leads into the linked Square store for variants, cart, and checkout. This refines the earlier direct external-tab route; the client confirmed visual integration, not this exact routing choice yet. Keep catalog/order editing in Square and supplier management in Printful. Customize the Square storefront's logo, imagery, colors, and return links within Free-plan capabilities; do not promise identical fonts/themes or pay for premium customization.

**Proposed data boundary:** Read approved, published merchandise data/images from Square through the backend and cache only the public showcase data; Square remains authoritative. Use provider-issued, verified product URLs. Specify refresh/removal behavior and an explicit unavailable/no-products state before launch; never infer that every catalog item is published online or still available. Credentials and private commerce records must not reach the public browser. Actual merchandise photos and published store/product links are business-supplied launch dependencies.

**API evidence, checked October 18, 2026:** Square supports retrieving catalog items/variations and associated image objects; catalog image objects include image URLs and captions. Catalog access permissions and website publication visibility must be handled explicitly. The docs support evaluating a read-only showcase, not assuming that its entire hosted storefront can be embedded or precisely restyled for free. [Catalog API](https://developer.squareup.com/docs/catalog-api/what-it-does), [Retrieve catalog objects](https://developer.squareup.com/docs/catalog-api/retrieve-catalog-objects), [Catalog images](https://developer.squareup.com/docs/catalog-api/manage-images).

**Shipping evidence for final configuration, checked October 18, 2026:** Square supports shipping profiles with country restrictions and manually configured rates, including item-specific profiles. Real-time carrier rates require Premium; do not assume them in the selected Free setup or the Printful connector. Set and verify rates/eligibility for stocked, supplier, and mixed orders before merchandise sales are enabled. [Shipping profiles](https://squareup.com/help/us/en/article/8042-create-and-manage-shipping-rate-profiles), [Real-time shipping plan requirement](https://squareup.com/help/us/en/article/8452-set-up-real-time-shipping).

### U-007a — Multiple non-overlapping bookings per day (question 12 of 20)

**Client answer:** “Allow multiple bookings on the same day as long as they don’t overlap. Tyson can set the times and block off travel and preparation time,” October 18, 2026.

**Confirmed rule:** Use time intervals rather than one booking per calendar day. Tyson specifies a trip's scheduled start/end times and can reserve additional travel/preparation blocks. A new approved hold or confirmed booking cannot overlap an existing active hold, confirmed booking, or manual unavailability block for Tyson. Both fishing and electronics services use this schedule. Initial unapproved requests do not reserve capacity. Expired unpaid holds release their reserved intervals under the agreed deadline rule.

**Proposed implementation details for consolidated review, qualified by U-010a:** Administrators can support calendar maintenance and record drafts/manual unavailability, but only Tyson can approve/confirm a booking time slot. Manual phone-booking actions and changes to reserved trip times must enforce that authority rather than bypass it. Validate start before end, display local times in America/Chicago, and store unambiguous timestamps. Use intervals that include their start and exclude their end; adjacent intervals are valid only when no explicit buffer is blocked between them. Check conflicts atomically when approving/altering reserved times. Actual elapsed hours to the scheduled start govern the 48-hour rules. The calendar is application-owned; external Google Calendar synchronization is not selected by Google sign-in.

**Configuration still required:** No fixed morning/afternoon schedule, package duration, electronics appointment length, travel buffer, or seasonal date window is inferred. Guide-supplied scheduling details are required before approval, and service availability windows need explicit launch configuration. Phone booking payment treatment is not changed into a mandatory online-deposit rule.

### U-010a — Email service, recipients, and Tyson-only approval (question 13 of 20)

**Client answer and correction:** Use Resend Free for email only. The latest message supersedes its earlier reference to alerts for both administrators: “no updates need to be sent to me just Tyson,” customers receive the trip/deposit-link update only after the trip is confirmed, and “Tyson is the only one that can confirm a time slot,” October 18, 2026.

**Confirmed changes:** Use Resend Free within its free allowances. Send booking alerts only to Tyson. Send the first customer trip email, including the deposit link, only after Tyson approves/confirms the slot; no pre-approval customer booking email. Only Tyson's administrator identity can perform the slot approval/confirmation action. The client keeps administrator access for the other agreed operations but does not receive booking alerts or gain slot approval through another route. No automatic SMS is selected.

**Terminology clarification resolved in U-010b:** Tyson approves the slot first, creating an unpaid hold and triggering the deposit-link email. Verified deposit payment subsequently confirms the reservation. Use distinct approval/awaiting-deposit/confirmed labels so a slot approval is not presented as a paid reservation.

**Setup dependencies:** A verified business-owned sender domain and provider access are still needed. No accounts have been provisioned and no live messages sent.

### U-010b — Slot approval before payment-confirmed reservation (question 14 of 20)

**Client answer:** “Yes, that’s correct. Tyson approves the time slot first, then the customer gets the deposit link. The reservation is confirmed once the deposit is paid,” October 18, 2026.

**Confirmed sequence:** Customer submits an unconfirmed request → only Tyson approves its date/time and establishes the unpaid hold/deadline → the customer receives the first booking email with the private deposit link → verified successful deposit payment confirms the reservation. The application must distinguish slot approval from reservation confirmation in its stored states and visible copy. The earlier payment-confirmation trigger remains in force.

**Precedence and observable outcomes:** Unapproved submissions send no customer booking email and create no capacity hold; they may alert Tyson. The client cannot approve a slot. Tyson's approval creates an awaiting-deposit hold and the email, not a confirmed reservation. Verified payment confirms that previously approved booking; the customer cannot create an approved slot by paying an unrelated or expired checkout. Tyson-only staff booking alerts and automatic unpaid hold expiry remain as agreed.

### U-011a — New business domain and annual cost boundary (question 15 of 20)

**Client answer:** “We don’t own a domain yet. Let’s plan for annual domain registration and renewal, separate from the $0 monthly software budget,” October 18, 2026.

**Confirmed rule:** Plan a newly registered domain owned by Tyson / the business for the production website and verified booking-email sender. Treat its registration and ongoing renewal as an annual business expense outside the $0 monthly software-platform budget. Preserve business ownership and supported separate administrator access under U-005c.

**Setup inputs and limits:** Choose and check the exact name, availability, initial and renewal prices, registrar, business-controlled registration/recovery identity, and DNS access before purchase/setup. No exact domain, annual amount, premium registration, paid mailbox, account, or purchase is selected by this planning answer. Domain verification is required before production customer booking emails are enabled. Keep preview URLs and live sender domains distinct.

### U-012a — Free-limit fallback and booking priority (question 16 of 20)

**Client answer:** “Yes, use that fallback. Prioritize existing bookings, alert Tyson, and temporarily pause affected new requests and uploads with a ‘Call Tyson’ message,” October 18, 2026.

**Confirmed rule:** Monitor free-service usage and reserve capacity for existing booking/payment operations. Near a limit, alert Tyson and pause the affected new online request submissions and photo uploads. Show new customers a clear “Call Tyson” fallback with (903) 286-3878. Preserve stored business records; do not silently delete them to create capacity. Keep unaffected website content and the external Square shop reachable where technically possible.

**Technical defaults to make explicit:** Define per-service warning/pause thresholds and operation/storage budgets that include backups, cache refreshes, staff actions, and retries. Block new approvals/checkouts if the system cannot safely maintain payment/hold state. Prioritize verified events, expiry/reconciliation, and recovery; expose paused services and unsent email in the guide workspace. Suppress duplicate alerts and obsolete queued messages. Automatic paid upgrades and overages are outside the selected budget. This is a prioritization rule, not a guarantee that free-provider exhaustion cannot interrupt an existing operation; verify the safety arrangement before launch.

### U-004b — Retain records with archive and export (question 17 of 20)

**Client answer:** “Keep records until explicitly deleted. Include archive and export tools so we can clear the active inbox without losing the history,” October 18, 2026.

**Confirmed rule:** Website-owned inquiries and booking history persist across restarts and remain until an authorized administrator explicitly deletes them. Include archive/unarchive and export tools. Archive controls inbox visibility only: retain the record, its history and payment references, and its actual reservation state. Archiving an active trip must not release its hold/calendar interval or cancel it. Archived records remain searchable/retrievable by authorized administrators.

**Defaults approved in U-013:** Authenticated, bounded exports; separate deletion review and confirmation; protection for active trips and pending financial operations; audit records; private backup rotation and restore behavior; and separate recovery-copy expiry rather than confusing backup rotation with deletion of live history. Do not silently erase history to remain under a free allowance. Provider records in Stripe/Square/Printful have their own management/retention and are not erased by deleting a website record. No live records are being deleted during planning.

### U-009b — US-only merchandise shipping (question 18 of 20)

**Client answer:** “United States only at launch, including all 50 states and Washington, DC, subject to product availability,” October 18, 2026.

**Confirmed rule:** Configure launch shipping for the 50 US states and Washington, DC. Do not enable Canadian or other international shipping at launch. Validate each listed product's supplier/carrier eligibility and actual configured costs before making it purchasable. The geographic scope does not promise every product at every address or free shipping.

**Launch configuration:** Tyson approves stocked/supplier/mixed-order shipping rates, actual inventory, supplier funding, pickup settings if offered, tax settings, and return terms before enabling sales. Use Square/Printful settings rather than a custom shipping engine or paid-plan upgrade. Unconfigured products stay unavailable for purchase.

## U-013 — Final production PRD approval (question 19 of 20)

**Review presented:** The consolidated [Production Website PRD](PRODUCTION-WEBSITE-PRD.md), including separately labeled defaults DF-01–DF-08 and owner-supplied launch inputs.

**Client answer:** “I approve all details except that Tyson can choose payment scheduling deadline from 30 minutes to 3 days,” October 18, 2026.

**Confirmed decision (October 18; minimum superseded October 21):** Approve all production PRD details and DF-01–DF-08 with DF-03's deadline range corrected to **30 minutes–3 days (72 elapsed hours), inclusive**, selected by Tyson at approval and ending before trip start. The range supersedes the draft's 24-hour business maximum. Keep the $75 amount, approval/payment sequence, automatic unpaid expiry/release and other approved policies unchanged. No twentieth question is required.

**Engineering compatibility:** Stripe still limits each new Checkout Session to 30 minutes–24 hours. P-014/P-015/P-019 and DF-03 distinguish the fixed application booking deadline from shorter provider attempts. A narrowly scoped, stable deposit entry link lasts through the original deadline, while full-record access retains DF-02's 24-hour limit. Serialize safe attempt replacement; prepare the final exactly-expiring attempt before its last 30 minutes; never reset the hold or charge twice. Early session-expired events do not expire the booking. P-027 records these separate lifetimes and P-029/P-030 require preview proof before live activation.

**Readiness:** **Ready with stated assumptions** for implementation. P-029 and R-02–R-06 identify owner setup, free-plan/provider validation and launch gates. This approval completes the product interview; it does not start production implementation, buy a domain, create provider accounts or activate live charges/email.

## Approved production amendments

- The production PRD replaces D-014–D-015's inquiry-only follow-up with explicit Tyson approval, unpaid holds, Stripe deposits, 31-minute–72-hour deadlines, automatic expiry and private guest access.
- It replaces D-019–D-022's local unpaid shop/order management with Square/Printful and the approved photo-led website showcase under DF-01.
- It replaces D-024's temporary demo records with durable history, archive/export, protected deletion and approved backup/recovery defaults.
- It maps all D-001–D-025 requirements and interview decisions, preserves the source design PRD, and lists owner-supplied launch inputs and feasible future verification without running implementation tests.

## November 3, 2026 — Phase 3 owner sign-off

Owner approves rates with call-to-book, uniform booking/cancellation/refund terms, calls and unconfirmed requests for seasonal trips, existing license/lake wording and credited photos, coming-soon biography/portrait, no launch testimonials, and pending/coming-soon merchandise. Owner accepts the reported migration counts/exclusions without promoting testimonials. Provider gates remain unchanged. Requests never reserve dates; seasonal approvals still require configured dates/equipment. Launch phone fallback remains necessary until genuine fresh capacity and intake-secret prerequisites are operational. See production/LAUNCH.md and production/MIGRATION.md.
