# Modern demo implementation and verification

## Personal voice, testimonial editing, and design brief — October 18, 2026

Public service narration now uses the guide’s first-person voice across the homepage, About, trip descriptions, lake recommendations, booking, FAQs, shop, and receipts. The business name stays unchanged. Customer acknowledgments retain customer perspective, and stored client-authored content is not rewritten.

`SiteData` now persists testimonial entries alongside prices and merchandise with backward-compatible loading. Existing records are preserved; older settings without a testimonial collection gain two labeled demo entries using the already approved real family and Lake Athens photographs. Each entry has a title/client name, 500-character caption/transcript, one photo, published/draft state, and demo-placeholder state. These are sample layout captions, not fabricated client quotes. The guide can replace or hide the entries through `/guide/testimonials`; uploads are JPEG/PNG, at most 8 MB and 20 megapixels, and use generated filenames. Replacement is optional on edit. The central guide login and per-session CSRF gate protect edits and private photo previews; only published uploaded photos are public. Changes survive restart without resetting merchandise, rates, or orders.

`TestimonialsPage` renders the existing accessible scrolling-gallery structure and the new editor. Public entries show one image and its transcript together with explicit demo labels where selected. The existing gallery provides previous/next, Play/Pause, interaction pause, and reduced-motion behavior.

The new [Website Design PRD](WEBSITE-DESIGN-PRD.md) records branding, visual direction, all public and guide experiences, rates, content, accessibility, demo states, and unresolved live-site decisions. It is a design review draft rather than a Ralph execution contract. Existing technical PRD/audit files are retained as history. No tests were added or run for this update; the package build skips tests.

## Merchandise lifecycle, options, and unpaid checkout — October 18, 2026

The client selected an unpaid order request for Tyson to confirm. Public `/merch`, `/merch/item`, `/merch/cart`, `/merch/checkout`, and session-private `/merch/receipt` now implement that flow. No payment provider, card collection, external messages, inventory guarantee, shipping charge, or tax amount has been invented. Checkout requires name, email, callback phone, and an explicit unpaid-request acknowledgment. Any applicable tax/delivery cost and fulfillment are confirmed directly by Tyson.

`ShoppingCart` isolates bounded, expiring customer sessions from guide access, with a separate HttpOnly/SameSite cookie and CSRF token. It validates published/unarchived items, exact color/size choices, quantity bounds, and server catalog prices. Unavailable items/options are retained visibly for customer correction and block checkout. A SHA-256 fingerprint of length-prefixed server-priced lines requires review after a price/cart change. A checkout key provides idempotence; successful receipt access requires the same customer session. Carts/receipts clear on restart. `MerchOrders` stores up to 2,000 unpaid requests atomically in ignored `.data/orders.properties`, preserving contact details and immutable item/option/price snapshots independently of the volatile fishing inbox.

The Merchandise workspace offers archive, restore-as-draft, and deletion via a separate confirmation page. Archived products and images disappear publicly. Editing permits six images, selective photo removal, and up to 20 comma-separated colors and sizes per item. Native multipart uploads allow repeated `photos` and `remove` fields with bounded counts and bytes; filenames remain generated and actual JPEG/PNG images are decoded before saving. Upload bounds are 8 MB per photo, 24 MB total, 20 megapixels, and 8,000 pixels per side. Existing legacy `.image` records load into the new image list with no data reset. Old unreferenced uploads remain local but are no longer served.

A central gate requires login for all `/guide` routes except the sign-in form. Guide CSRF checks also protect archive/delete/restore and order-status changes. The new Orders tab exposes contact details and internal New/Contacted/Completed/Cancelled follow-up statuses only after login; no automatic messages or payments occur. Customer option selection, cart updates, and checkout also work without JavaScript; JavaScript enhances the photo gallery with keyboard controls. Reduced-motion preferences remain respected. Source/run files are pushed to Git; private runtime data stays ignored and must be backed up separately.

The current package build skips tests. No tests were added or run for this change.

## Guide pricing and merchandise management — October 18, 2026

FAQ now follows Merch. The existing guide session protects `/guide/prices`, `/guide/merch`, their mutation routes, and private photo previews. Workspace tabs connect those editors to the existing inquiry inbox. Sessions include an independent random CSRF token; changes require that token and a local-origin form. Authentication, request limits, validation, and image decoding precede writes. No credentials changed.

`SiteData` stores price overrides and merchandise metadata in a UTF-8 properties file, replacing it atomically before switching the in-memory snapshot. The application entry point opens `.data/` (or `DEMO_DATA_DIR`); ordinary `Catalog` fixtures remain isolated in memory. The Windows runner sets an absolute checkout-relative data directory. Settings and photos survive restarts, while sessions and inquiries remain volatile. `.data/` is ignored by Git and must be backed up separately. Replaced image files remain on disk for recovery; only the current published filenames are available publicly.

`Catalog` combines tracked fallback prices with saved overrides. Policy text and FAQs use dynamic price values, and all existing booking/receipt pricing continues through the catalog. Existing inquiries hold immutable package snapshots. Rates cover shared bass/crappie half/full-day fishing, the separate White Bass / Hybrids half-day rate, electronics, and extra-angler tiers.

The merchandise editor supports new/edit forms, decimal USD prices, descriptions, photo replacement, and draft/published state. `MultipartForm` parses bounded native uploads without converting binary photo bytes to text. `GuideEdits` decodes JPEG/PNG images and caps bytes, dimensions, and pixels. Filenames are generated by the server. Public `/merch-images/` requests must match a current published record; `/guide/images/` also permits current draft previews after sign-in. There is no checkout, no seeded merchandise, and no automatic customer messaging.

No tests were added or run for this update; the package build skips tests. Existing login-fixture wording was updated for the workspace button.

## Repository handoff, inquiry phone, and Merch — October 18, 2026

Fishing and electronics booking forms require a phone number with `type=tel`, `required`, and phone autocomplete so Tyson can call guests back. Java also rejects missing or blank booking phone numbers, including submissions made without JavaScript or browser validation. Common inquiry validation applies the existing phone format and length rules to every inquiry. Lake recommendations retain an optional phone number. Phone is stored with the contact fields rather than a specific trip kind, preserved on validation errors, escaped in receipts, and visible in the protected guide inbox. No automatic calls or messages are sent.

The shared navigation and footer include Merch at `/merch`, an empty coming-soon page with no products, sales, or checkout.

The repository handoff includes application source/resources, local licensed photographs and font, client logo, content/provenance records, Maven configuration, Windows setup/run scripts, existing verification sources, and supporting documentation. Generated output and downloaded tooling remain ignored and are recreated with the documented commands. No local inquiry/contact data is written to Git. The current update is built with tests skipped; no tests were added or run. Pushing the source is separate from public hosting.

## Seasonal Trips and lake restrictions — October 18, 2026

The About card and footer category now say Seasonal Trips and open `/about/seasonal-trips`. The page presents Crappie Fishing and White Bass / Hybrids with family-focused copy and the existing real family photograph. Crappie retains spring live bait over brush piles, on Cedar Creek or Lake Athens only. White Bass / Hybrids is offered only on Cedar Creek; the client approved the existing $300 half-day rate for now. There is no full-day white bass/hybrid package. The type-specific price override in `content.properties` supports a later change without changing every half-day package.

Lake/type relationships in the catalog control public lake offerings, compatible booking choices, requirements panels, and server validation. Purtis Creek and Other East Texas Waters now list bass only. A single available lake is selected automatically for White Bass / Hybrids. JavaScript refreshes the lake list, trip notes, gear notes, requirements, duration comparison, and summary image when the fishing experience changes. Direct seasonal links render compatible lake options before JavaScript runs. The white bass/hybrid summary uses Cedar Creek photography and its place label. Booking receipts and the guide inbox retain the seasonal destination notes.

The bass card and detail page use “Learn a new approach or master a lake.” White bass/hybrid methods, gear, and dates await Tyson’s confirmation. No new factual fishing claims, photos, or exact season boundaries were invented. No tests were added or run for this update; package builds skip tests.

## Direct tabs, recommendations, and supplied FAQ answers — October 18, 2026

The header now links directly to Home, Lakes, About, Client Testimonials, Book a Trip, and FAQ. Landing pages preserve the deeper lake, fishing, guide, and service routes. Tabs stay visible on small screens and scroll horizontally where needed; there are no nested navigation menus. The homepage and booking landing page offer online inquiries or a telephone call to (903) 286-3878.

Other East Texas Waters now renders a short lake recommendation form with 41 named waters and an unlisted-lake option, name/email, optional phone, and notes. It does not collect a package, fixed rate, or date. Java validates the selected lake or custom name, contact details, and limits before storing a `LakeRequest`. Trip inquiries and recommendations share the existing bounded in-memory inbox, protected sign-in, redirect receipt, and restart lifetime. `Inquiries.Request` distinguishes `TripRequest` and `LakeRequest`, so a recommendation cannot accidentally acquire a fishing-package price. Tyson reviews feasibility and contacts the requester; this demo does not send email or text.

Lake names were checked against the official [TPWD Pineywoods lake directory](https://tpwd.texas.gov/fishboat/fish/recreational/lakes/ineast.phtml) and [TPWD alphabetical lake directory](https://tpwd.texas.gov/fishboat/fish/recreational/lakes/lakelist.phtml) on October 18, 2026. The selector includes nearby eastern Prairies & Lakes waters such as Palestine and Tawakoni. It is a recommendation list, not a service-area/access promise or an exhaustive inventory of private ponds. The custom field supports other East Texas waters.

The FAQ records the client-supplied preparation and equipment policies: bass rods/tackle/artificial lures; crappie rods/live bait; water; optional snack bag fitting inside a gallon-sized Ziploc bag; personal equipment approved by Tyson. The fishing booking form captures a provided/personal equipment choice and notes, preserved in the receipt and inbox. Bass instruction examples are Texas rigs, wacky rigs, and deep crankbait fishing, with other techniques available by discussion.

Crappie trips are spring-only live-bait outings over brush piles, with limited instruction and no artificial lures. Bass is the default booking experience and is offered throughout the year. Seasonal notes appear on the homepage, booking, fishing details, FAQ, and crappie receipts/inbox. No exact calendar boundaries were supplied, so the application asks Tyson to confirm that a preferred date is in season rather than inventing date restrictions. No extra trip type was added.

Build command: `mvn --batch-mode -Dmaven.test.skip=true package`. No tests were added or run for this update. Older automated navigation checks still target dropdown menus; historical verification sections below describe earlier versions and do not prove this new flow.

The current demo uses HTML templates, Java 21, local CSS, and plain JavaScript. The latest user request supersedes the original no-CSS constraint. The Java server, package catalog, validation, and protected guide inbox are retained; the public presentation and interactions have been rebuilt.

## Experience

The design uses local Geist typography, a restrained near-black and sage palette, a compact header, real lake photography, clear page hierarchy, and responsive desktop/phone layouts. Booking has selectable package cards, grouped fields, a live price summary, and clear confirmation expectations. Gallery iframes have been replaced with native responsive scrolling.

Hover, focus, menu, and supported cross-document transitions are subtle. Reduced motion disables transitions and automatic playback by default. The no-JavaScript fallback retains visible navigation, readable gallery entries, native form submission, and stationary buttons.

Current photograph sources, licensing, historical retired-image prompts, asset paths, and the local font license are documented in [DESIGN.md](DESIGN.md).

## Scope and storage

The user selected a protected guide inbox with in-memory inquiries cleared on restart. REQ-004 is retained. `/guide` redirects signed-out visitors to an HTML sign-in form at `/guide/login`, replacing browser-native HTTP Basic access after the user reported the inbox was unreachable. The old route returned 401 with a password challenge; the inbox returned 200 when credentials were supplied directly. Embedded-browser inspection was blocked by browser policy, so the missing native prompt remains an inference. A successful form submission now creates a random, eight-hour in-memory session with an HttpOnly, SameSite=Strict cookie scoped to `/guide`. Sign out revokes it. Sessions and inquiries clear on restart. The server remains loopback-only and the inbox holds at most 500 inquiries. Receipts use unpredictable identifiers and expire on restart. Nothing is emailed or charged.

This remains a local demo. The client has supplied Tyson Rich Outdoors, the official logo and phone number, the Texas destinations, and current rates. The original logo is shown in the header and footer; the homepage leads with “Cast. Hook. Remember.” and uses black, white, and lime brand accents. Real photographs have been sourced online with attribution. The personal guide story, real testimonials, current client-trip photographs, precise hours, and operational policies remain pending. Production hosting, accounts, live availability, customer messages, and payments remain future work.

## Real photography update

All website-generated imagery has been removed and replaced by sourced real photographs. Capture/upload records establish Lake Athens (2012) and Purtis Creek (2011). Cedar Creek now uses Brent Eckley / Quickpics.net’s “11449-39,” a real daytime drone photograph taken February 26, 2020 with a DJI FC6310. The source identifies a Gun Barrel City waterfront address; the adjoining property record confirms Cedar Creek Lake. Substantial water is visible and there is no guardrail. Its CC BY 2.0 license permits commercial reuse with attribution, and the footer retains the supplied title, author, source, license, and crop notice. The prior restricted image has been removed. The family fishing photo comes from the Water Sports Foundation’s royalty-free promotional library; its original camera metadata dates capture to January 24, 2017. Source/location context stays in the footer; the Other East Texas Waters card has no representative-photo note beneath it. It is not presented as a Tyson client trip. All source and license credits are centralized in the footer.

Every photo has a visible photographer/source and license credit. The footer links to `/photo-credits`. Sources and licenses are recorded in [DESIGN.md](DESIGN.md), and a machine-readable record with SHA-256 hashes lives in `src/main/resources/photo-sources.json`. Files are retained at their downloaded sizes; only responsive display crops are used. There was no AI generation or retouching.

The homepage and all four lake pages returned HTTP 200 with no retired generated-image references. The live browser displayed the new lake cards and credits, and the source-credit page displayed the four real photographs with their provenance. Source and existing verification code compiled, and the package build ran with tests skipped. No automated tests were added or run for this image update. The server restart cleared the prior fictional preview inquiries, consistent with the in-memory storage choice.

## Client content and service update

The public site now offers Lake Athens, Purtis Creek, Cedar Creek, and Other East Texas Waters. Fictional lake records, routes, and public testimonials have been removed. Brand navigation, metadata, homepage, footer, fishing pages, booking, receipts, and guide inbox use Tyson Rich Outdoors and the updated service details.

Fishing prices are $300 for a half-day or $650 for a full-day, including up to two anglers. Three anglers add $75; four add $200 total. The additional-person charge is a tier, not $75 multiplied by two. `Catalog.Package` calculates the final price; client-side summaries use the same catalog values, and the server independently calculates the receipt/inbox total. One or two anglers use the same base price.

Electronics set-up is a separate $200 appointment at `/book-a-trip/electronics-setup`. Tyson meets the customer around Athens, Texas, comes aboard the customer’s boat, and tunes their electronics. Inquiry notes ask for boat/equipment and meeting details. There are no fishing-trip additional-angler fees on this service. The internal appointment count is one request; it is not presented as a passenger limit.

Exact half/full-day hours and electronics appointment length are confirmed by Tyson. The previous sample four/eight-hour claims were removed. The approved guide story and client testimonials can be added later.

### Texas guidance and official sources

Guidance was checked on **October 17, 2026**. The lake pages and booking flow link directly to TPWD. Selecting a lake opens the relevant guidance; without JavaScript all lake guidance remains available in native disclosure sections.

- [Texas license requirements and exemptions](https://tpwd.texas.gov/regulations/outdoor-annual/licenses/fishing-licenses-stamps-tags-packages/fishing-licenses-and-packages): generally a license for anglers age 17 and older unless exempt; under-17 anglers are exempt.
- [Freshwater endorsement requirements](https://tpwd.texas.gov/regulations/outdoor-annual/licenses/fishing-licenses-stamps-tags-packages/fishing-endorsements-and-tags) and [current ID/purchase rules](https://tpwd.texas.gov/regulations/outdoor-annual/licenses/purchase-requirements).
- [Lake Athens information](https://tpwd.texas.gov/fishboat/fish/recreational/lakes/athens/) and [lake-specific harvest rules](https://tpwd.texas.gov/fishboat/fish/action/fishregs2.php?water=0031). The site flags special largemouth bass rules and links to the current limits.
- [Purtis Creek lake rules](https://tpwd.texas.gov/fishboat/fish/action/fishregs2.php?water=0593): the state park lake is license-exempt, fishing is by pole and line, and special bass rules apply. [Park access and boating](https://tpwd.texas.gov/state-parks/purtis-creek) specify idle/no-wake operation and a 50-motorized-boat limit. The older general park description says bass are catch-and-release, while the current detailed regulation page permits limited retention. The site points visitors to current detailed rules and does not repeat the conflicting blanket claim.
- [Cedar Creek information](https://tpwd.texas.gov/fishboat/fish/recreational/lakes/cedar_creek/) states statewide harvest rules apply. Other Texas destinations require confirmation and their own current rules.

License information is preparation guidance; visitors can send an inquiry before obtaining a license. Electronics clients are told that fishing-license rules apply if they also fish.

## Verification result

For the client content update, Java compilation succeeded. The live browser showed the new identity, all four destination choices, the three service rates, the $500 half-day total for four anglers, Purtis Creek-specific guidance after selection, and the $200 customer-boat electronics page. Direct use of the running server produced a four-angler full-day receipt totaling $750 with Purtis Creek guidance, and a $200 electronics receipt identifying the customer’s boat and Athens-area service. These two fictional preview inquiries remain in the volatile demo inbox. The existing verification fixtures were adapted to the new routes/rates, with gallery examples isolated from public content. No automated tests were added or run for this update. `mvn --batch-mode -DskipTests package` succeeded at **22:50:55 America/Chicago on October 17, 2026**, producing the updated JAR. Screenshots are `target/screenshots/tyson-electronics.png` and `target/screenshots/tyson-trip-options.png`. Earlier test results below predate these changes.

For the guide access fix, the app compiled and restarted successfully. Direct HTTP use of the running demo returned a 200 sign-in form without a browser password challenge, accepted the documented demo credentials, displayed the protected inbox with Sign out, and returned to sign-in after logout. Existing verification fixtures were adapted to use the HTML form. No automated tests were added or run for this fix. The in-app browser could not be inspected because its browser policy rejected access to the existing tab.

Redesign verification, before the subsequent guide sign-in fix, passed on **2026-10-17 at 22:18:33 America/Chicago**: **21 tests passed, zero failures, zero errors, zero skipped** (10 browser tests and 11 HTTP/process tests). This result does not cover the new sign-in flow. The complete command was:

`powershell -NoProfile -ExecutionPolicy Bypass -File .\verify.ps1`

This runs `mvn verify`, including 10 browser tests and 11 HTTP/process tests, and packages `target/guide-demo-1.0.0.jar`.

| Requirement | Verification coverage |
| --- | --- |
| REQ-001 | A real Java process starts, serves HTTP 200, accepts the documented graceful stop command, terminates, and allows restart on the same port. |
| REQ-002 | All nine public routes return distinct headings; direct loading and refresh work; unknown pages/lakes return 404 with navigation. |
| REQ-003 | All four packages submit and produce server-priced receipts. Required fields, invalid email/date/party size, unsupported packages, unknown lakes, and changed prices are rejected. Inputs remain escaped and preserved on validation errors. |
| REQ-004 | Anonymous and incorrect-password requests cannot read the inbox; authenticated guide requests can read unconfirmed inquiries. |
| REQ-005 | Local styles, fonts, images, and correct MIME types; computed typography; desktop/phone overflow checks; responsive navigation; live summary; reviewed screenshots. |
| REQ-006 | Navigation order, hover, pointer transfer, click toggling, keyboard opening/Escape/focus return, touch menu and links, direct destinations, and visible links without JavaScript. |
| REQ-007 | Homepage introduction, contact placeholder, service area, locally generated lake imagery, destination links, and trip choices. |
| REQ-008 | Separate lake content and assigned imagery. Empty, single-entry, and multi-entry fixtures exercise gallery filtering and appropriate playback behavior. |
| REQ-009 | Informational pages stay readable and unchanged as time advances; fishing pages include expectations, gear, preparation, lakes, and booking links. |
| REQ-010 | Three fictional trips retain name, lake/type, description, image, and review pairing; repeat-client trips remain distinct. Empty/single-entry states are covered. |
| REQ-011 | All four duration/type combinations use catalog prices and limits. Package cards update the summary without losing typed details; duration/type selections stay consistent on refresh and submission. |
| REQ-012 | Automatic horizontal progression, wraparound, previous/next, explicit pause/play, hover/focus pause, reduced motion, keyboard/touch controls, and readable fallback. |

Reports: `target/surefire-reports/`. Full output: `target/redesign-verification.log`. Startup evidence: `target/startup-verification.log`.

Visual evidence includes `target/screenshots/redesign-desktop.png`, `redesign-home-full.png`, `redesign-booking-desktop.png`, `redesign-mobile.png`, phone booking/testimonial/lake captures, and gallery before/after captures.

## Maintenance notes

Business details and the four prices come from `src/main/resources/content.properties`. Layout is in HTML templates and `assets/site.css`; progressive interactions are in `assets/app.js`.

Dropdown focus transfer uses `FocusEvent.relatedTarget`, keeping links available while a pointer or keyboard moves focus. Galleries scroll complete figures instead of creating separate documents. Package selection updates native form values and catalog-derived summaries without sending contact details into URLs.

The server allows only local styles/fonts in its content policy, validates every accepted inquiry, and escapes visitor input. Windows launchers configure a stable temporary socket directory to avoid packaged-app TEMP redirection. Process checks use the documented graceful stop command.
