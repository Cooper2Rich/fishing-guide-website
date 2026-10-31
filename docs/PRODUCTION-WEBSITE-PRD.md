# Tyson Rich Outdoors — Production Website PRD

**Status:** Base contract approved on October 18, 2026; the October 21 owner amendment sets Tyson's selectable deposit deadline to **31 minutes–3 days (72 hours)**. The interview is complete after 19 questions; question 20 is unused. Production implementation has not started.

**October 21, 2026 owner amendment:** The minimum business deposit window is now **31 minutes** (maximum remains 72 elapsed hours). The owner selected this after native Stripe latency invalidated an exact 30-minute business window. Stripe’s separate 30-minute native-session minimum and the final-30-minute preparation rules remain unchanged; never extend an already approved deadline.

**Updated:** October 18, 2026. **Product owner:** Tyson Rich Outdoors.

**Readiness verdict:** **Ready with stated assumptions** for implementation. The client approved DF-01–DF-08 subject to the deadline correction recorded in U-013. Setup and validation gates P-029 and risks R-02–R-06 remain before live activation. This is the approved product contract for a later production build, not a record of deployed functionality or public-launch readiness.

## 1. Purpose and authority

Help guests choose an East Texas fishing experience, request a trip, receive Tyson's personal approval, and reserve it with an online deposit. Give Tyson a durable calendar and booking workspace. Present real merchandise photography as part of the brand, with Square handling shopping and Printful handling supplier fulfillment.

This document consolidates the [Website Design PRD](WEBSITE-DESIGN-PRD.md) and the [production decision log](PRODUCTION-DECISIONS.md). Preserve those sources. Later explicit client decisions take precedence over the demo baseline; approved defaults then govern details not otherwise specified. Requirement IDs P-001–P-030 and default IDs DF-01–DF-08 remain stable during review.

### P-001 — Production constraints

- Application code is TypeScript. The Java demo is a design/content reference. HTML, styles, database schemas, and deployment configuration are supporting artifacts.
- Use Cloudflare Workers for the website/backend, D1 for website records, and R2 Standard for uploaded website photographs and private recovery copies.
- Use Stripe Checkout for booking deposits, Square Free for merchandise, Printful Free for print on demand, and Resend Free for booking email.
- Monthly software-platform spending targets $0 within free allowances. Annual domain registration/renewal is a separate planned expense. Payment processing and per-order merchandise production/shipping are separate costs.
- Business-owned accounts belong to Tyson/the business. Add Cooper as an administrator wherever the selected service/plan supports it, using separate identities.
- Purchases, provider accounts, identity/bank verification, live payment activation, and public launch are setup activities after planning.

**Acceptance:** The implementation inventory matches these services and language constraints. No paid upgrade, additional subscription, live charge, or account creation is represented as approved by this PRD review alone.

## 2. People, access, and software boundaries

### P-002 — Website identities and permissions

| Actor | Access and authority |
| --- | --- |
| Visitor | Read public content and send a trip inquiry or lake recommendation without an account |
| Customer with a valid private link | Read only the linked request/reservation and its permitted payment/change actions |
| Tyson | Google sign-in; administrator access; **the only person who can approve a trip's time slot or a replacement slot** |
| Cooper | Separate Google sign-in; administrator access to records, prices, testimonials, archive/export and other administrative operations; cannot approve trip slots |
| Backend | Enforce permissions, manage state, call providers using private credentials, and process verified provider events |

Authorize only the two configured administrator identities. Signing in successfully with another Google account must not create an administrator or reveal private records. Enforce Tyson-only approval on every server operation, including manual booking and schedule-change paths. Record the acting identity on administrative changes. The application has no self-service administrator registration or role-promotion screen.

Verify Google's signature, issuer, audience, expiry and the expected sign-in nonce; bind authorization to each approved stable Google subject after verified setup. Do not authorize all accounts from a public email domain or trust a browser-supplied role. [Google ID-token verification](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token).

**Acceptance:** Both approved users can reach the workspace; an unrelated Google identity cannot. Cooper cannot approve a slot through a direct request even if a button is hidden. Tyson can approve only after scheduling validation succeeds.

### P-003 — Where daily work happens

| System | Authoritative information | Daily operation / login |
| --- | --- | --- |
| Website guide workspace | Inquiries, recommendations, trip quotes, calendar, reservation/payment references, trip prices, testimonials, history | Separate approved Google identities |
| Cloudflare D1 | Durable website records and operation/audit state | Application access through Workers; infrastructure console for setup/recovery |
| Cloudflare R2 | Website photo objects and private recovery copies | Private application bindings; provider console for recovery |
| Stripe | Booking payment/refund results | Connected backend for routine booking operations; Stripe dashboard for provider/account issues |
| Square | Merchandise catalog, variants, stock, cart, checkout, payments, orders | Square dashboard; customer-facing linked Square store |
| Printful | Supplier designs, production and supplier shipment state | Printful dashboard connected to Square |
| Resend | Email delivery attempts/events | Backend outbox and workspace status; provider console for configuration |
| Google / domain registrar | Personal identity recovery / domain ownership and DNS | Business-controlled setup and separate provider access |

Google sign-in to the website does not unify all vendor-console logins. Maintain an account register naming the business owner, administrator invitations, recovery method, scoped credential location, and renewal responsibility. Do not put credentials in the browser or repository. Do not maintain a second editable merchandise catalog/order system in D1; a public showcase cache is permitted under DF-01.

```mermaid
flowchart LR
    Admin[Tyson and Cooper] --> Google[Google sign-in]
    Google --> App[Website and guide workspace / TypeScript on Workers]
    Guests[Guests] --> App
    App --> D1[D1 / website records]
    App --> R2[R2 / protected photos and recovery]
    App --> Stripe[Stripe / booking deposits]
    App --> Resend[Resend / booking email]
    App --> Merch[Merch showcase / DF-01]
    Merch --> Square[Square / store and checkout]
    Square --> Printful[Printful / supplier fulfillment]
```

**Acceptance:** Operators can tell where to edit each kind of information. Provider secrets are server-only; website records do not become paid commerce orders merely through a status edit.

## 3. Brand, pages, and customer experience

### P-004 — Identity and visual continuity

Preserve D-001–D-005: **Tyson Rich Outdoors**, **Cast. Hook. Remember.**, the intact supplied logo on black, and callable **(903) 286-3878** / `tel:+19032863878`. Public service copy uses I/me/my as Tyson, with you for the guest and we for shared activities. Authentic client quotes keep their own perspective.

Use the established contemporary design: black header/footer, light content backgrounds, charcoal text, lime near #C8FF00, generous spacing, fine borders, rounded controls, restrained shadows, and consistent typography. Match the visual treatment across fishing, booking, FAQ, testimonials, and merchandise. Write customer booking labels precisely: **Request received**, **Approved — deposit due**, and **Reservation confirmed** have different meanings.

**Acceptance:** At phone and desktop sizes, the same identity and design system appear on each website page. A pending request/hold is never labeled a confirmed reservation. The shop no longer describes production checkout as an unpaid demo order request.

### P-005 — Navigation and page map

Keep the direct tabs in this order: **Home · Lakes · About · Client Testimonials · Book a Trip · Merch · FAQ**. FAQ remains immediately after Merch. Preserve visible active-page state and horizontally scrollable tabs on narrow screens. The footer includes contact actions, relevant pages, photo credits, and the guide login entry.

Retain the established public routes, including `/lakes`, `/lakes/other-texas`, `/about`, `/about/bass-fishing`, `/about/seasonal-trips`, `/about/guide-origin`, `/testimonials`, `/book-a-trip`, `/book-a-trip/half-day`, `/book-a-trip/full-day`, `/merch`, and `/faq`. Retain existing destination/electronics paths or redirect them deliberately. Redirect the former crappie category to Seasonal Trips. Add protected customer request access and calendar/history views. Retire local demo cart/checkout and merchandise-edit paths through useful shop/workspace destinations; do not expose old insecure behavior.

**Acceptance:** Each tab opens its intended page; saved demo links have a valid destination or deliberate redirect. Private routes require the appropriate identity/link.

### P-006 — Homepage and actual photographs

Preserve the D-007 sequence: identity/hero, find-a-trip and lakes actions, Lake Athens photography, four destination cards, service/rate cards, Seasonal Trips, personal introduction, dedicated Book online / Call section, and footer. Merchandise can be featured using actual approved product photos, with a clear shop action.

Use the approved real lake/family assets and their provenance in `src/main/resources/photo-sources.json`. Do not use AI-generated lake, family, client-trip, or merchandise photos. Cedar Creek must show substantial daytime water without a guardrail. The representative family image is not evidence of an East Texas location or a guided client trip. Keep credits/license information in the footer, including any required crop disclosure; do not restore the removed location disclaimer beneath the Other East Texas Waters card.

**Acceptance:** Every published image has an identified source or owner approval. No fabricated review, client outing, product, or photo is presented as real. Footer attribution accompanies reused source photographs.

### P-007 — Services and lake restrictions

| Service | Allowed location | Offering / preparation |
| --- | --- | --- |
| Bass | Lake Athens, Purtis Creek, Cedar Creek | Half/full day; learn a new approach or master a lake; rods, tackle and artificial lures included |
| Spring crappie | Lake Athens or Cedar Creek only | Half/full day; live bait over brush piles, rods/live bait included; limited instruction |
| White Bass / Hybrids | Cedar Creek only | Seasonal half day; family fun; season, approach and equipment confirmed by Tyson |
| Electronics set-up | Customer's boat in the Athens, Texas area | Personal appointment to tune onboard electronics; confirm boat, equipment, location and duration |
| Other East Texas Waters | Recommendation and feasibility review first | Possible bass half/full day depending on access/location; not a directly purchasable package |

All guide trips take place in Texas. Bass instruction examples include Texas rig, wacky rig, and deeper crankbait fishing; invite questions about other techniques. Seasonal copy emphasizes enjoying catching fish together without a catch guarantee. Do not create a full-day White Bass / Hybrids option or offer seasonal species on other lakes.

**Acceptance:** Descriptions, destination cards, preparation guidance, and server-validated form combinations agree with the table. No invalid lake/species/duration combination can be submitted or approved.

### P-008 — FAQ, story and testimonials

Preserve D-016–D-018. Cover licenses, included rods/tackle/bait, water/snacks, clothing/sun protection, arranging personal equipment, teaching, seasonal locations, electronics, other waters, and the new approval/deposit sequence.

Generally describe a Texas fishing license and freshwater endorsement unless exempt, and link to current [TPWD requirements](https://tpwd.texas.gov/regulations/outdoor-annual/licenses/fishing-licenses-stamps-tags-packages/fishing-licenses-and-packages). Explain the applicable state-park exemption at Purtis Creek without extending it to every boat trip near a park; entry fees and other fishing rules still apply. Recheck final lake/access wording at launch against [TPWD state-park guidance](https://tpwd.texas.gov/regulations/outdoor-annual/licenses/fishing-licenses-stamps-tags-packages/free-fishing-opportunities).

Guests bring water and optional snacks in a small bag fitting a gallon-sized Ziploc bag. Personal equipment requires prior arrangement. The story/portrait and genuine testimonials must come from the business. Preserve the one-photo story editor: title up to 80 characters, transcript up to 500, draft/published state, photo preview, and explicit demo label. Allow one JPEG/PNG up to 8 MB and 20 MP; retain the current photo unless replacement is selected. Published stories use the existing horizontal gallery, approximately five-second playback, previous/next/count/pause controls, and reduced-motion behavior. Publishing requires confirmation that the business has permission for the photo/story.

**Acceptance:** Keyboard/touch users can open FAQs and operate the gallery/editor. Draft photos are private. Production demo-placeholder visibility and missing-content behavior follow DF-06.

## 4. Inquiries, quotes, and the calendar

### P-009 — Prices and immutable quote history

| Service / addition | Starting rate in USD |
| --- | --- |
| Half-day bass or crappie, 1–2 anglers | $300 |
| Full-day bass or crappie, 1–2 anglers | $650 |
| Cedar Creek White Bass / Hybrids half day, 1–2 anglers | $300 |
| Electronics set-up, own-boat appointment | $200 |
| One additional fishing angler | +$75 |
| Two additional fishing anglers | +$200 total |

Fishing parties are 1–4. Current half-day totals are $300/$375/$500 for 1–2/3/4; full-day totals are $650/$725/$850. Electronics has no angler surcharge. Administrators can change live rates. Store money as integer USD cents and keep request/approval price snapshots and revisions. A public rate change affects future quotes, not an existing paid reservation. A revised customer quote must be shown before payment; do not silently rewrite history. Reject a quote below the fixed $75 deposit rather than collect an overpayment.

**Acceptance:** Public totals, approval summaries, Stripe deposit amount, and remaining balance agree. Editing a rate leaves older quote snapshots intact; a four-person half day starts at $500, not $450.

### P-010 — Anonymous request submission

Fishing requests require experience, name, email, callback phone, preferred date, duration, party size 1–4, and a compatible lake or discussion/no-preference choice. Default experience is bass. Include provided gear / request personal gear and conditional equipment notes; other notes are optional. Electronics requires name, email, callback phone, preferred date, and optional boat/electronics/Athens-area meeting notes.

Show the selected service, inclusions, preparation and estimated price before submission. Validate again on the server. Preserve corrections and compatible selections. Save a unique durable request, quote snapshot and reference before showing success. Repeated submission of the same intent returns the original result. A database failure must not display a successful request. First submission creates no calendar hold and sends no customer booking email; alert Tyson through the outbox. Show a useful on-screen receipt and phone follow-up option.

If a displayed rate has changed before submission, show the revised breakdown for review rather than silently accepting a different amount. A failed submission or duplicate retry must not overwrite an already accepted quote.

**Acceptance:** Missing phone or invalid combinations fail clearly. An accepted request survives restart, does not confirm a booking, and does not send a pre-approval customer email. Retrying after a lost response does not create another inquiry.

### P-011 — Other-water recommendations

Keep the source PRD's 41 named lake choices plus Other East Texas lake with lake/town entry. Require name/email; phone and notes remain optional. Save recommendations durably and alert Tyson. A recommendation has no package purchase, promised access, hold or deposit. Tyson can discuss feasibility personally. Converting one into a trip requires the missing booking details, required callback phone, approved quote, and Tyson's slot approval. A listed border lake does not authorize guiding outside Texas.

**Acceptance:** A recommendation cannot jump directly to payment. Its form remains shorter than a fishing booking form; original recommendation and any subsequent booking are linked without changing its historical meaning.

### P-012 — Calendar and approval

Allow multiple bookings per day when their intervals do not overlap. Use America/Chicago for customer/guide display and unambiguous UTC timestamps in storage. Tyson sets the actual start/end, lake/meeting arrangements, final quote, and deposit deadline before approving. Include travel, preparation, phone bookings and time-off blocks. Do not infer fixed half/full-day hours or electronics duration.

Only Tyson approves a new or replacement booking slot. The client can support drafts, records and unavailability maintenance; no action may bypass Tyson's approval. At approval, atomically check active unpaid holds, confirmed reservations and manual blocks for overlap. Intervals include their start and exclude their end; any required buffer is its own blocked interval. An archived booking still occupies its actual interval. Initial unapproved requests do not reserve capacity.

**Acceptance:** Two requests may propose the same time, but two overlapping holds/reservations cannot be approved. Adjacent slots work only without a conflicting buffer. A phone booking entered through the workspace participates in the same conflict checks.

## 5. Reservation and payment behavior

### P-013 — State and terminology

| State / event | Capacity | Customer communication / effect |
| --- | --- | --- |
| Requested | None | On-screen receipt; Tyson receives staff alert; no customer booking email |
| Preparing approval | Short, internal provisional lock only | No customer payment access; either finishes approved or rolls back |
| Approved — awaiting deposit | Hold until Tyson's deadline | First customer email contains trip details, quote, deadline and private deposit link |
| Deposit paid / confirmed | Reserved interval | Record verified payment and reservation confirmation; customer update allowed |
| Expired unpaid | Released | Payment unavailable; an old link cannot recreate a hold |
| Change/cancellation requested | Existing reservation protected until resolved | Record receipt time; display pending review; apply P-017 rules |
| Cancelled | Released when cancellation is committed | Record deposit outcome and any refund/transfer work separately |
| Completed / no-show | Historical scheduled interval | Record outcome and direct balance collection; no new automatic charge |

Archive is independent of all states. Payment/refund delivery and email delivery also have their own pending/failed/succeeded states. Changing a UI label or visiting a success URL does not change a payment's authoritative outcome.

**Acceptance:** Every transition has a permitted actor, audit entry and idempotency boundary. Invalid transitions return a clear error without a partial reservation or duplicate side effect.

### P-014 — Approval and online checkout

After Tyson approves a conflict-free slot, create the unpaid hold and provision a booking-specific Stripe Checkout attempt for **$75 USD**, not the full trip total or a per-angler amount. Commit the approved quote/deadline and queue the first customer email only after initial provider checkout provisioning succeeds. Email a stable, application-owned private deposit link that resolves to the currently valid attempt; do not make a shorter-lived raw Stripe URL the customer's only payment entry. Use DF-03 for the 31-minute–72-hour booking deadline, provider-session replacement and rollback behavior. The deposit page shows the approved service, total, $75 credit, remaining balance, scheduled time, deadline and terms before opening Stripe-hosted card entry; full contact details, notes and history require the separate full-record access scope.

The backend must verify provider authenticity and match the booking, environment, session, amount and currency before accepting a payment. Store provider IDs and event deduplication keys. Card details never enter D1, application logs or the repository. Stripe handles card collection; Square never processes a trip deposit.

**Acceptance:** A customer cannot pay an unapproved request. A valid paid deposit confirms the previously approved reservation once, even if its event repeats. Wrong amount, unrelated payment and forged/failed/pending events do not confirm it.

### P-015 — Deadline, expiry and reconciliation

Tyson chooses a payment window from **31 minutes through 3 days (72 elapsed hours), inclusive**, at approval, with its deadline strictly before the trip start. Store the exact approved deadline in UTC and display it in America/Chicago. At that deadline an unpaid request expires, its payment access is disabled, and its hold is released. Opening or reissuing a link, replacing a provider session, or retrying a failed operation never resets the deadline. A new deadline after expiry requires a new Tyson approval and a fresh conflict check.

The booking deadline is application-owned. Stripe Checkout sessions last at most 24 hours and can therefore expire earlier than a long booking hold. Under DF-03, safely replace those attempts behind the stable deposit link; a session-expired event alone must not expire a booking whose approved deadline is still in the future. No provider attempt may remain payable after the booking deadline. Scheduled reconciliation prepares the final attempt with native expiry exactly at the approved deadline, expires remaining attempts when necessary, and records the booking outcome. Availability checks respect elapsed deadlines even if a background task is delayed.

Before allocating a previously held interval, reconcile any unresolved payment outcome. An unknown provider state blocks unsafe approval with a visible error; it must not optimistically double-book. A delayed verified event for payment completed before expiry may confirm only if the original approved state and interval remain valid. An unexpected late, duplicate or conflicting payment becomes an exception for administrator reconciliation/refund, never an automatic resurrection of an expired trip. Store provider occurrence time separately from webhook receipt time.

**Acceptance:** Both 31-minute and 72-hour choices are supported; shorter/longer windows and deadlines at/after trip start are rejected. A 72-hour hold survives an earlier Stripe session expiry, and its original deposit link can reach a valid replacement on days two and three. The final 30 minutes remain payable through a previously prepared attempt expiring at the original deadline. At actual booking expiry a new attempt cannot reserve the old slot. Repeated expiry/events are harmless. Provider outage or a payment/expiry race produces a visible, recoverable exception without two reservations for the same interval.

### P-016 — Balance and direct bookings

After the deposit, remaining balance equals the approved trip total minus $75. Collect it directly with Tyson at the trip start; administrators can record the amount/method/time as paid. Do not automatically charge a stored card or send a mandatory second checkout. Processing fees are a business expense and do not reduce the guest's $75 deposit credit or full $75 refund.

DF-04 defines manually confirmed phone bookings without imposing the online-deposit rule on every phone/in-person arrangement. Only Tyson may confirm their schedule, and manual payment records cannot impersonate a verified Stripe payment.

**Acceptance:** A $300 trip with its deposit paid shows $225 due at the start. Marking direct collection records an audited offline payment; it does not invoke a provider charge.

### P-017 — Cancellation, transfers and refund precedence

Measure actual elapsed hours from the scheduled start, using the recorded time the customer's request is received. More than 48 hours means strictly greater; exactly 48 belongs to the later cutoff.

| Trigger | Deposit outcome |
| --- | --- |
| Customer cancels more than 48 hours before start | Full $75 refund |
| Customer cancels at 48 hours or less | $75 non-refundable |
| Customer asks to change date more than 48 hours before start | Transfer the $75 to a new slot approved by Tyson |
| Customer asks to change date at 48 hours or less | Original $75 forfeited; new booking requires a new $75 |
| Tyson cancels before the trip starts, including weather/safety | Customer chooses full $75 refund or transfer to an agreed new date, even inside 48 hours |

Tyson-cancellation treatment takes precedence over customer forfeiture. Track transferred deposits and outstanding credit so one payment cannot fund two live reservations or be refunded twice. DF-04 specifies intake, administrator-issued refunds, later transfer/cancellation evaluation, and cases that remain personal service decisions.

**Acceptance:** Boundary cases at 48 hours minus/at/plus a second produce the defined outcomes. Delayed staff processing uses receipt time. A guide cancellation inside 48 hours still offers refund/transfer choice; refund status becomes succeeded only from a verified provider result.

## 6. Email and private guest access

### P-018 — Transactional email

Use Resend Free. Staff booking alerts go **only to Tyson**, not Cooper. The first automated customer booking email follows Tyson's slot approval and includes private access/deposit instructions. Do not send an automated customer inquiry acknowledgement, recommendation receipt email, or pre-approval access link. The website displays submission feedback instead; Tyson may follow up personally by phone/email.

After approval, send relevant payment confirmation, approved changes, cancellations/refund progress and expiry updates. Do not add a marketing list or automatic SMS. DF-08 specifies reminder timing. Queue email intent durably with the business-state change, deduplicate per event/recipient, track pending/sent/delivered/bounced/failed, retry transient failures, and show problems in the workspace. Revalidate current state before sending a queued deposit email so an expired/cancelled link is never sent as active.

**Acceptance:** Requested state emails only Tyson. Approved state can email the customer. Cooper is not copied. Mail failure does not undo a verified payment or claim delivery; obsolete queued messages are suppressed.

### P-019 — Private request links

Guests have no website accounts. After approval, scoped email links grant access only to the corresponding request/reservation. Use high-entropy, expiring, revocable tokens stored as hashes; scrub them from logs and referrals. DF-02 defines 24-hour full-record access and reissue. A separate payment-only link under DF-03 remains valid through the chosen deposit deadline, up to 72 hours, and exposes only the approved payment summary/action. It does not extend access to contact details, private notes or history. Revoke payment access on payment, cancellation, expiry or explicit revocation. Private pages and responses are not publicly cached or indexed. Reissuing access never changes the trip state, payment deadline, price or reserved interval.

Use at least 256 random bits per access token. Exchange access into a narrowly scoped secure session and a clean URL without causing a payment, cancellation or schedule change merely by opening a link. Invalid access responses must not disclose whether another customer's record exists.

**Acceptance:** Changing a record ID cannot reveal another customer. Invalid/revoked/expired access gives a useful safe next step. A full-record link still expires after 24 hours when the booking has a 72-hour payment window; its separate deposit link remains usable only for the permitted payment summary/action until the original deadline. A new access link for an expired unpaid request does not revive checkout.

## 7. Merchandise continuity and fulfillment

### P-020 — Actual product photographs and linked shopping

Keep merchandise visually part of the website, using the logo, palette, spacing, photo treatment and navigation established in P-004. Actual approved merchandise photographs depict the products offered. DF-01 specifies a branded `/merch` showcase with photographs/cards and verified Square listing/store links; Square provides variant selection, cart and checkout. Product/order editing stays in Square and Printful rather than duplicating the demo editor.

Show only approved online items with valid images/links. Represent variable pricing accurately or link to Square for current options/price. Do not promise live stock from a stale cache. Empty/unavailable collections have an intentional state and shop/contact action. Apply matching branding and a website return link in Square within Free-plan capabilities; exact theme/font parity or a custom Square domain is not assumed.

**Acceptance:** A mobile/desktop visitor sees a coherent photo-led path from the website into the correct product/store, can choose its actual available variants in Square, and can return to the main website. No local cart competes with the Square cart.

### P-021 — Stocked and supplier merchandise

Use Square Free and Printful Free. Each order line is identifiable as stocked merchandise fulfilled by Tyson/the business or a Printful item produced/shipped by the supplier. Connect only the intended supplier products; a stocked line must not trigger supplier production. Mixed orders may have multiple shipments, charges and tracking events, which the store must explain accurately.

Launch destinations are the 50 US states and Washington, DC, subject to per-product eligibility. Configure actual inventory, size/color variants, approved photographs, prices, shipping profiles, tax settings, return terms and supplier funding before enabling sales. Production/shipping costs are not monthly subscription fees and must be included in the business's margins. DF-07 defines unconfigured-item and pickup behavior. The Printful connection does not provide live shipping rates; configure and check Free-plan-supported rates in Square.

**Acceptance:** Purchasable items have valid fulfillment and shipping configuration. A mixed cart routes each line correctly, exposes its full configured total before payment, and cannot order an unavailable variant or unsupported destination. No paid plan is silently enabled to meet a feature expectation.

## 8. Workspace, records and operational safety

### P-022 — Workspace areas and editing

Provide Requests, Calendar, Trip prices, Testimonials, History/Exports and Service status, with protected links to Square, Printful and Stripe. Preserve useful inquiry contact/details, price breakdown, notes and follow-up state. The business's service calendar includes manual entries and travel/preparation blocks. Show Tyson-only approval controls only to Tyson and enforce them on the server.

Content/price/testimonial changes are validated server-side, saved durably and audited. Prevent silent overwrites by detecting stale edit versions and asking the administrator to reload/review. Sign out and expired-session handling must work on every workspace screen. Archive/search/export controls must be reachable without developer assistance.

**Acceptance:** Both admins can complete their permitted work through visible controls. A failed save or stale edit preserves entered values and reports the issue; no private page works anonymously.

### P-023 — Retention, archive, export and deletion

Retain website inquiry and booking history until explicitly deleted. Archiving changes active-inbox visibility only; unarchive restores it. Keep archived records searchable, exportable and attached to their real booking/payment/calendar state. Exports include selected records, quote versions, references, status and audit timestamps without credentials, access tokens or card data. Protect exports as customer data and defend CSV cells against spreadsheet formula execution.

DF-05 defines reviewed deletion, active-work restrictions and recovery-copy expiry. Deleting a website record does not erase Stripe/Square/Printful provider records; handle those through their own authorized procedures. Keep runtime customer records, uploads, exports, backups and secrets outside Git.

**Acceptance:** Archive/unarchive preserves history and capacity. Export matches its selected scope. Restart/deploy does not clear records. Explicit deletion is separate from archive and cannot silently remove an active trip or unfinished financial operation.

### P-024 — Free-capacity controls and phone fallback

Measure usage against dedicated application budgets including staff work, API retries, media requests, cache refreshes and recovery copies. Use free plans with paid overages/upgrades disabled where supported. Keep R2 private with no unrestricted public bucket access. Its included usage is not a provider-enforced zero-dollar spending cap; guard both storage and operations and account for any out-of-band account usage.

Near the configured thresholds, prioritize existing booking/payment operations, alert Tyson, and pause affected new inquiries/uploads. Show **Call Tyson at (903) 286-3878**. Pause new approvals/checkouts if the system cannot safely maintain payment/hold state. Preserve records; keep unaffected static content and external Square shopping reachable where technically possible. DF-08 specifies conservative starting budgets and recovery behavior. Free-limit exhaustion can interrupt existing work; do not promise unlimited availability.

**Acceptance:** A simulated threshold pauses the affected workflow without accepting a false success or deleting history. Staff can see the cause, pending work and recovery action. A quota reset or explicit safe re-enable restores the feature; no new spending is triggered automatically.

### P-025 — Security and accessible interaction

Enforce authentication/authorization on the server, protected private media, secure session cookies, CSRF/origin protection, output escaping, prepared database access and bounded inputs/uploads. Use secret bindings for credentials. Verify provider signatures and deduplicate events before mutations; never trust a browser-reported payment result. Separate live and preview data, secrets, provider modes and sender behavior. DF-02/DF-08 define session, media and rate limits.

Preserve D-025: keyboard/touch operation, visible focus, descriptive alternatives, required-field labels, meaningful inline errors, correction preservation, reduced motion and useful empty/failed/expired states. Check the public layout at 320, 768 and 1440 CSS-pixel widths and at 200% zoom. Static substantive service content remains readable without client-side enhancement; provider authentication/payment steps can require their supported browser capabilities. Private pages must not leak data through public caches, analytics or logs.

**Acceptance:** The permission matrix, form validation, private-photo access and payment event checks hold for direct requests as well as UI use. Core customer tasks work with keyboard and phone-sized controls, without clipped content or required animation.

### P-026 — Backup and recovery

Back up D1 content/booking/audit/operation state and maintain photo object references under DF-05. Record snapshot time, version, size, checksum and success/failure. Display the last successful backup and alert Tyson when stale. Export and restore must fit the selected free-plan limits; recovery is not established merely by creating an export file.

Restoring must preserve explicit deletions, reconcile provider events/payments since the snapshot, and keep new bookings/payment actions paused until state is consistent. Provider financial records remain authoritative. Document owner-controlled recovery when one Google account is inaccessible; recovery may not silently grant Cooper Tyson's approval role.

**Acceptance:** Before launch, an isolated restore exercise can recover a representative snapshot and photo references, apply later deletion records, and reconcile a later payment without duplication. This PRD records the future verification requirement; no restore or verification has been run during planning.

## 9. Approved defaults

**The client approved all eight defaults on October 18, 2026, with DF-03 originally corrected to a 30-minute–3-day deadline; the October 21 owner amendment changes the minimum to 31 minutes.** These defaults settle the remaining product choices. Provider constraints and the engineering rules below implement that approved range; they do not shorten it. Changing approved business behavior requires updating the mapped requirements and verification expectations.

| ID | Approved default | Affected requirements / consequence |
| --- | --- | --- |
| **DF-01** | The Merch tab opens a branded local `/merch` photo showcase, with listing/shop-all actions into Square. Read only explicitly featured, published Square items through the backend; cache public display data for up to 15 minutes, expire failed-refresh data after 30 minutes, and provide administrator refresh/removal. Never guess product URLs or expose private catalog items. Square remains the sole merchandise catalog/cart/checkout. | P-005, P-020–P-021. Refines the earlier direct external-tab route to satisfy the later visual-integration request. |
| **DF-02** | Require both administrator Google accounts to enable two-step verification/passkeys before launch; Google sign-in alone is not evidence that an individual session used a second factor. Staff website sessions last at most 8 hours and expire after 30 minutes idle; sensitive deletion/refund actions require recent sign-in within 10 minutes. Full-record customer access links expire after 24 hours, can be revoked/reissued by an admin only for a previously approved trip, and do not extend checkout/hold expiry. The separate payment-only entry link follows the original deadline under DF-03. Protect cookies, tokens and all private responses. | P-002, P-019, P-023, P-025. Recovery uses business-controlled provider procedures, never a shared guide password or unreviewed role change. |
| **DF-03** | Tyson chooses an online deposit window **from 31 minutes to 3 days (72 elapsed hours)** at approval, with an exact deadline before the trip start. Show that deadline for his final approval; never silently substitute another time. Keep a stable private deposit entry link through the original deadline and safely replace shorter Stripe Checkout attempts using the rules below. Provision initial checkout with idempotency under a provisional interval lock of at most 5 minutes; failure/abandonment expires any created checkout and rolls back to Requested without customer email. Disable Stripe checkout recovery links, reusable generic provider payment links and delayed-settlement payment methods at launch. | P-012–P-015, P-019, P-027. The application hold can last 72 hours even though each Stripe session is limited to 24 hours. Cards/supported immediate card wallets are the initial online methods. [Stripe session limit](https://docs.stripe.com/api/checkout/sessions/create), [Session expiry](https://docs.stripe.com/api/checkout/sessions/expire). |
| **DF-04** | Customers can submit cancellation/date-change requests from their approved private page or call Tyson. Preserve the received timestamp for the 48-hour calculation. Admins review and issue eligible refunds through Stripe; do not promise a completed refund until verified. Phone bookings can be recorded without mandatory online deposits, but only Tyson confirms their slots. Each reschedule uses the current scheduled start and Tyson's approval; no numeric transfer cap is introduced. If no replacement date is agreed after a guide cancellation, retain the customer's refundable credit and original receipt history until their choice is resolved. Post-start service disputes are handled personally, with explicit recorded adjustments rather than automatic new charges. | P-013, P-016–P-018. No customer surcharge is added to the $75 payment, and eligible refunds return the full $75. |
| **DF-05** | Keep 7 daily private D1 export snapshots in addition to the free plan's recovery facility; target a recovery copy no older than 24 hours. Alert Tyson if the last export is over 26 hours old. Ask the business owner to download an encrypted off-provider recovery export weekly. Review deletion on a separate confirmation screen and block it while a trip, hold, refund or credit transfer is active. Remove eligible live records on confirmed deletion, retain only a non-sensitive deletion/audit marker, and rotate recovery copies out within 7 days. Restores must replay the deletion markers. Published/draft photo objects are protected by visibility rules; export snapshots retain object references and current photo objects remain available while referenced by live/retained recovery data. | P-023, P-026. Archive never deletes data; rotating old backups does not delete live history. Same-provider backups do not cover total loss of that provider account, hence the off-provider copy. |
| **DF-06** | Public production pages hide demo testimonials and unapproved story/portrait content; the existing two labeled demo slides are available in preview only. Publish actual approved products/photos only. Until seasonal windows or required equipment details are configured by Tyson, show that service's information with a Call action and keep its online request option disabled. Exact trip hours and meeting arrangements are set on each approval; do not invent durations. Keep personal-gear permission explicit on the approved trip. | P-006–P-008, P-010–P-012, P-020. Missing assets/configuration do not require fictional content or unsafe booking availability. |
| **DF-07** | Shipping is charged using owner-approved Free-plan-supported Square profiles; no free shipping, live carrier quotes or inclusive duty/tax promises are assumed. Keep pickup disabled until Tyson supplies and approves actual pickup instructions. Stocked variants start unavailable until stock is set; Printful items need verified mapping/funding. Products stay unsellable until their price, shipping eligibility/rates, tax configuration, return policy and customer contact route are approved by Tyson. Process merchant returns through Square/Printful and the published owner-approved terms; the website does not invent a second return engine. | P-020–P-021. Website preview can proceed while merchandise configuration is pending; merchandise sales cannot. |
| **DF-08** | Use the operational limits and failure rules below as adjustable starting configuration. Send one customer reminder 24 hours before a confirmed trip if confirmation occurred earlier than that point; suppress late/duplicate reminders. Keep public input/guest reissue, staff edits, provider retries and exports bounded and auditable. Choose a TypeScript framework/library implementation compatible with prerendered public content and the selected Worker limits; framework choice must not change this product contract or add a paid service. | P-001, P-018, P-022–P-026. Implementation details are technical defaults; changes to approved business behavior still require product review. |

### DF-03 — Provider attempts within the approved deadline

These are engineering compatibility rules for the approved 31-minute–72-hour range, not additional product questions:

- Persist one fixed booking deadline and separate attempt records containing generation, provider session/payment identifiers, native expiry and verified status. A provider attempt's expiry must never exceed the booking deadline. Validate Stripe's creation-time 30-minute–24-hour constraints without assuming an existing session can have its expiry extended. Review the exact accepted time with Tyson before committing approval, including the shortest-window boundary. [Create Session](https://docs.stripe.com/api/checkout/sessions/create), [Update Session](https://docs.stripe.com/api/checkout/sessions/update).
- On a valid deposit-link visit, retrieve/reconcile the current attempt and redirect to it if payable. If it expired before the booking deadline, create a replacement only after confirming the prior attempt is unpaid and terminal. Serialize replacement per booking with durable generation/idempotency keys. Recover a lost provider response using the same operation key. A completed, processing or unknown prior outcome blocks replacement until reconciled; concurrent visits must not create two payable attempts.
- For longer holds, prepare a final attempt whose native expiry equals the booking deadline. Once the deadline is within 23 hours 45 minutes, the scheduled job must reconcile and, if necessary, expire the earlier open session before creating that final attempt. Reuse an existing attempt already expiring exactly at the deadline. Do this proactively, with retries and visible failure, well before the last 30 minutes: Stripe cannot create a new session with less than 30 minutes remaining. Keep the original application link canonical; if a superseded raw Stripe URL is open, offer a return to the deposit page.
- An early `checkout.session.expired` event closes only that attempt. It must not expire the booking, release capacity, revoke the still-valid deposit entry link or send a booking-expired email. Replacing an attempt neither changes the quote/deadline nor triggers another slot approval.
- At the booking deadline, revoke payment entry, expire any still-open attempts and release the unpaid hold under P-015. The final attempt's native expiry already enforces the same deadline. Record a verified successful payment once across all attempts; a successful earlier attempt prevents new attempts. Reconcile race/duplicate/late outcomes before reusing capacity. [Expire Session](https://docs.stripe.com/api/checkout/sessions/expire).
- If provider availability, a failed preparation task or quota exhaustion prevents safe checkout, show the Call Tyson fallback, alert Tyson and retain visible recovery state. Never extend the deadline, issue an attempt payable beyond it, accept two deposits, or revive the hold to conceal the failure. Preview must demonstrate renewal, final-window preparation and recovery before live activation.

### DF-08 — Initial operational configuration

- Public text bounds: name 100 characters, email 254, phone input 40, free notes 2,000. Accept a usable US number or a normalized international number; reject missing/invalid callback details for trip inquiries. Lake recommendations retain optional phone. Preserve the testimonial field/file bounds in P-008.
- Public submissions: initial cap 10 distinct submissions per IP/hour and 50 across the site/day, plus capacity-aware limits. Duplicate retries of an accepted intent do not create another record or email. Return a useful validation/rate-limit response and the phone action; do not pretend a rejected request was saved. Use privacy-preserving short-lived abuse counters.
- Uploaded website images: authenticated administrators only; JPEG/PNG only, bounded signature/dimension checks and generated filenames. Public image responses use fixed content types and anti-sniffing headers. Draft images require authorized access; revoke public serving on unpublish. Profile processing against Worker limits rather than enabling a paid image service silently.
- Warn Tyson at 50% and pause affected noncritical work at 75% of the account's free dynamic-request or D1 read/write allowance. Count operation overhead and reserve remaining capacity for existing booking events, expiry, email/recovery and administration. Track worst-case operation cost before accepting new work; unknown/stale usage takes the conservative fallback path.
- D1 storage: initial warning at 150 MB and pause new capacity-consuming work at 200 MB, below the provider's free per-database ceiling. Record retention remains manual; capacity pressure causes a phone fallback, not automatic history deletion.
- R2: cap website media at 2 GB and total app-managed storage, including recovery copies and upload reservations, below 6 GB. Reserve backup space; bound each export and alert on an oversized/failed export. Cap application Class A operations at 100/day; allow at most one R2 read per ordinary media response and budget recovery reads separately. Disable public buckets, public `r2.dev` access and unmetered alternate object paths. Include preview/other account use in the budget; app counters cannot constrain an owner's out-of-band provider operations.
- Resend: warn at 50 and pause new capacity-consuming email workflows at 75 emails/day, with a corresponding 50%/75% monthly threshold. Reserve projected confirmation/expiry messages for open holds before allowing another approval. Queue remaining critical messages if the provider rejects sends; preserve business state and expose manual phone follow-up. Staff alerts themselves count toward the allowance. Keep paid overages disabled.
- Provider calls: finite timeouts; idempotent retries at approximately 1, 5, 15 and 60 minutes, then hourly up to 24 hours for transient errors. Re-check booking/deadline state before retries. Permanent errors become visible exceptions. A one-minute scheduled reconciliation pass handles due expiry/outbox/provider work within remaining quotas; elapsed deadlines are enforced in request handling as well. Processing recovery may continue after an external outage; do not silently drop unresolved financial events after a retry window.
- Persist the request/approval/refund operation and its intended side effects before dispatch, using unique intent/event keys and record versions. Keep the public fallback static and readable even when dynamic work is unavailable. Secure upload/export/download paths and recovery copies are never public Git artifacts.

These are application limits, not proof of a provider billing cap or a measured traffic capacity. Before launch, demonstrate that the implementation, including its budget counters and backup operation, fits the free plans. If it cannot, pause the affected capability and bring the specific conflict to the owner; do not silently add spending.

## 10. Data model, rollout and verification

### P-027 — Minimum persistent records

| Record | Required information / integrity |
| --- | --- |
| Administrator | Stable Google identity, approved role and Tyson approval authority; no shared password |
| Request / recommendation | Reference, kind, contact, requested details, created/received times, state, archive flag and version |
| Quote / approval | Service/lake/party, immutable price breakdown, gear arrangements, scheduled times, approving Tyson identity, deadline and revision |
| Calendar allocation | Tyson resource, interval, type, booking/block reference and expiry; atomic conflict protection |
| Payment / refund / credit | Provider IDs, USD cents, status, occurrence/receipt times, idempotency/event references and transfer linkage |
| Checkout attempt / private access | Booking reference, attempt generation, session/payment IDs, native expiry distinct from the booking deadline, verified status and replacement-operation key; hashed, scoped full-record/payment-only tokens with separate expiry/revocation |
| Change / cancellation | Requested action, receipt time, original/new schedule references, reason and eligibility decision |
| Content / asset | Price versions, testimonial text/visibility/permission flag, photo object metadata/source and preview/live status |
| Public merchandise reference | Featured Square IDs, verified links and expendable public display cache; not a competing catalog |
| Operations | Outbox, processed provider events, retries/exceptions, budget reservations, audit/deletion markers and backup manifests |

Apply database uniqueness/foreign-key/version constraints where applicable. Use indexed bounded/paginated queries; never scan all customer records for every public page. Keep archival state separate from booking and financial state. Secret/token fields are excluded from exports and general logs.

**Acceptance:** Data can express the approved workflows without conflating archive, cancellation, payment and notification. Repeated events, stale edits and partial provider failures cannot create duplicate financial outcomes.

### P-028 — Migration and preview

Build production separately from the runnable Java demo and preserve its source/design history. Inventory and privately back up existing `.data` content before any migration or server stop; capture any still-needed in-memory inquiries while the demo is running. Migrate only owner-approved business content/prices/stories/images. Keep demo placeholders labeled in preview. Import merchandise into the selected provider with verified options/photos/stock rather than publishing dummy items.

Existing unpaid demo orders remain historical unpaid records; do not charge, confirm, or send them to Printful automatically. Preserve references during any approved import and reconcile counts before switching. Preview uses separate data/provider sandbox keys and no real customer email. Document how to restore the previous deployment without discarding new production data.

**Acceptance:** An import inventory identifies what moved, what stayed historical and what was excluded. The current demo and private records are not erased by building or reviewing this PRD. Preview cannot create a live supplier order or payment.

### P-029 — Launch inputs and gates

| Input / gate | Owner | Safe temporary behavior | Resolution point |
| --- | --- | --- | --- |
| Exact domain, registrar, checked annual/renewal price and DNS | Tyson/business with Cooper assisting | Use isolated preview; no real Resend customer sends | Before production sender verification/public address activation |
| Two actual Google identities, recovery methods and two-step verification | Tyson and Cooper | No production administrator access | Before workspace activation |
| Provider accounts, scoped credentials, bank/identity verification and admin invitations | Tyson/business | Provider sandbox or unavailable feature | Before the corresponding live integration |
| Public privacy/booking terms and displayed cancellation policy | Tyson/business | Review draft; no live deposit collection | Before enabling live booking checkout |
| Seasonal windows/equipment and trip-specific hours/meeting/gear | Tyson | Call-only unconfigured seasonal service; no incomplete approval | Before that request option or approval |
| Personal story, portrait and genuine approved testimonials | Tyson | Hide unapproved content; intentional empty/coming-soon page | Before publishing each entry |
| Actual merch photos, published Square links, stock/mapping, shipping/return/tax settings and supplier funding | Tyson/business | Unpurchasable items / coming-soon showcase | Before merchandise sales |
| Resource budget, CPU/backup proof, restore and provider-event reconciliation, including 72-hour holds and final-window checkout preparation | Implementer; owner reviews limits | Preview/phone fallback; live workflow disabled | Before accepting live bookings |
| Current TPWD/lake access guidance and photo attribution provenance | Tyson/business with implementer checking sources | No invented legal/access promise | Before related public copy is approved |
| Migration inventory, account register, export/recovery instructions and explicit launch sign-off | Implementer + Tyson/business | Existing demo and separate preview | Before public cutover |

These are defined setup/content gates, not permission to improvise paid services, fictional content or different booking rules. Missing inputs have an owner and temporary behavior; they must not silently change the implementation's business contract.

**Acceptance:** Each live capability is enabled only after its relevant gate is satisfied. The operator can identify remaining inputs without another unlimited product interview.

### P-030 — Observable verification plan

The following is a plan for the later implementation. No application tests, provider payments, mail sends, migrations or restores have been run for this planning document.

| Verification | Requirements | Feasible method / expected result |
| --- | --- | --- |
| Brand, routes, responsive and accessibility review | P-004–P-008, P-020, P-025 | Inspect rendered phone/desktop pages, keyboard/zoom/reduced-motion states and real image provenance; navigation and photo/text groups remain usable |
| Service/rate/form matrix | P-007, P-009–P-011 | Submit each valid combination and invalid lake/species/party/phone case in preview; check stored references and exact USD totals |
| Role matrix | P-002–P-003, P-012, P-022 | Use Tyson, Cooper, unrelated Google and anonymous sessions; direct approval requests from anyone except Tyson fail |
| Concurrent and manual calendar use | P-012–P-013 | Attempt overlapping approvals/blocks and adjacent buffered times from two sessions; only a conflict-free allocation succeeds |
| Stripe lifecycle | P-014–P-017, P-027, DF-03 | In Stripe sandbox, exercise 31-minute/72-hour windows, early session expiry with the hold retained, day-two/day-three payment, proactive final-window preparation, concurrent replacement, lost responses, payment during replacement, duplicate/delayed/forged events and outage recovery. Confirm once, retain the original deadline and never revive/double-book an expired slot |
| Policy boundaries and change workflow | P-017 | Compare server receipt times at 48 hours plus/at/minus one second, guide cancellation, transfers and outstanding credits; check full-$75 results and idempotent refund/transfer records |
| Email/private links | P-018–P-019 | Preview outbox and controlled recipient delivery after setup; no pre-approval customer email, no Cooper booking alert, 24-hour full-record expiry distinct from the payment-only link's original deadline, scoped reissue/revocation and no delivery claim on failure |
| Merchandise handoff and fulfillment | P-020–P-021 | Inspect real approved photos, product links, available variants, US-only destinations and configured totals; perform a provider-approved controlled verification of stocked/supplier/mixed fulfillment before sales |
| Archive/export/deletion | P-022–P-023, P-027 | Archive/unarchive and export a representative record; verify history/capacity preservation and protected deletion, including CSV safety |
| Free-limit and recovery exercise | P-024, P-026 | Lower preview thresholds, observe pause/phone message/Tyson alert, restore a private snapshot in isolation and reconcile later events; measure budget/CPU/export costs |
| Migration and launch review | P-028–P-029 | Compare source/import counts, preserve unpaid legacy orders and approved assets, review account/recovery register and complete capability gates |

## 11. Traceability, assumptions and review outcome

### Design baseline mapping

| Source requirement | Production treatment |
| --- | --- |
| D-001–D-005 | Preserved in P-004/P-006 with actual merchandise photo continuity |
| D-006–D-007 | Preserved in P-005/P-006; approved local merchandise showcase in DF-01 |
| D-008–D-012 | Preserved in P-007/P-011, with configured seasonal availability |
| D-013 | Rates retained; durable quote versions and deposit/balance added in P-009/P-016 |
| D-014–D-015 | Request form retained; production approval, deposit, expiry, private access and emails replace inquiry-only follow-up |
| D-016 | FAQ retained and updated for the approved reservation sequence and current official guidance |
| D-017–D-018 | One-photo stories/editor retained; public demo placeholders hidden under DF-06 |
| D-019–D-022 | Replaced by Square/Printful commerce and the approved branded showcase; merchandise/orders editing belongs to the providers |
| D-023 | Google-protected two-admin workspace with the explicit Tyson-only slot-approval exception |
| D-024 | Demo volatility replaced by durable D1/R2 records, explicit archive/deletion and recovery requirements |
| D-025 | Preserved and given concrete interaction/verification requirements in P-025/P-030 |

### Decision mapping

| Decision-log items | Production requirements |
| --- | --- |
| U-001, U-004a, U-011a, U-012a | P-001, P-003, P-024, P-029 |
| U-002a–g, U-006a, U-008a–c, U-010b | P-009–P-019 |
| U-005a–d, later exception U-010a | P-002–P-003, P-012, P-019, P-022, P-025 |
| U-003a/b, U-009a/b | P-005–P-006, P-020–P-021 |
| U-007a | P-012–P-015 |
| U-010a | P-018–P-019 |
| U-004b | P-023, P-026–P-028 |
| U-013 / K-019 | DF-01–DF-08 approved; 31-minute–72-hour range in P-012–P-015/P-019 and provider-attempt records/verification in P-027/P-029–P-030 |

### Assumptions and risks, separate from confirmed rules

- **R-01 — Approval record (resolved):** The client approved DF-01–DF-08 in question 19 with the maximum deposit window revised to 3 days. No product question remains pending. Future changes to these approved rules require an explicit decision and corresponding PRD update.
- **R-02 — Free-plan fit:** Provider allowances can change and do not establish uptime guarantees. R2 is usage billed beyond its allowance; application caps cannot constrain unrelated provider-console use. Free Worker CPU/backup feasibility must be demonstrated before launch. Current evidence and primary sources are in the decision log.
- **R-03 — Account and content setup:** Actual identities, domain, credentials, business terms, photos and merchandise configuration are owner-supplied gates with explicit temporary behavior in P-029. They are not fictional defaults or completed setup.
- **R-04 — External boundaries:** Square/Printful have their own checkout, styling, role, shipping, data and financial behavior. Validate the chosen Free capabilities and mixed fulfillment before merchandising launch. Provider dashboards are separate from website Google login.
- **R-05 — Recovery:** Seven daily recovery copies and an owner-managed off-provider export are approved operating commitments to implement, not an existing backup service. Stripe/Square financial reconciliation is necessary after restore; private customer data never belongs in Git.
- **R-06 — Booking and provider lifetimes:** Stripe's 24-hour session ceiling remains a provider constraint; it does not reduce the approved 72-hour booking window. DF-03 requires application-owned payment access, safe attempt replacement and proactive final-window preparation. Demonstrate these mechanics and their outage behavior in preview before accepting live deposits.

**Final review outcome:** **Ready with stated assumptions** for implementation. The product interview is complete at 19 of 20 questions and DF-01–DF-08 were approved on October 18 with the original 30-minute–3-day deadline correction; the October 21 owner amendment sets the current minimum to 31 minutes. R-02–R-06 and P-029 are explicit implementation/setup/validation gates with owners and safe temporary behavior. They do not leave product defaults awaiting approval. Public launch remains gated on those checks and explicit launch sign-off; this approval has not started implementation or provisioned services.
