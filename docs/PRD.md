# Product Requirements Document: Fishing guide service website demo

For current design/content planning of the live website, use the new [Website Design PRD](WEBSITE-DESIGN-PRD.md). This earlier document retains its requirement IDs and technical implementation history.

For the November 2026 Stripe/Printful merchandise replacement, use the focused [Merchandise PRD](MERCHANDISE-PRD.md) and [task breakdown](MERCHANDISE-TASKS.md). Its REQ-201–REQ-222 supplement does not rewrite the demo requirements below or authorize implementation/provider activation.

- **Status:** Modern demo with client identity, Texas destinations, rates, and personal electronics trips implemented; automated verification not rerun for this update
- **Source:** “Plan fishing guide website” task; current conversation, including the detailed navigation/page request and approval of JavaScript for interactions
- **Last updated:** 2026-10-18

## Objective

Build a locally runnable fishing guide service demo with HTML pages, Java server code, CSS for a modern responsive interface, and JavaScript for browser interactions. Visitors can explore lakes, learn about crappie and bass trips and the guide’s origin, browse client trip testimonials, compare half-day/full-day pricing, and submit a booking inquiry.

## Current state and evidence

The repository now includes a Java 21 application, HTML templates, plain JavaScript interactions, local placeholder illustrations, portable Windows tooling, and a Maven verification suite. The initial planning documents were committed as `89ca00b` and pushed to the private repository `Cooper2Rich/fishing-guide-website`. The user’s page/navigation instructions replace the earlier generic Home/Trips & Rates/About/FAQ/Contact layout. The original no-CSS presentation was rejected in the latest user feedback. The current direction retains HTML, Java, and plain JavaScript, and adds local CSS for a clean, responsive, Vercel-inspired interface. On 2026-10-17, the user authorized implementation with placeholder business content and selected a protected guide inbox with inquiries cleared on restart.

## Scope

### Guide price and merchandise management — 2026-10-18

- Put **FAQ immediately to the right of Merch** in the shared navigation.
- The existing guide login opens a workspace with Inquiries, Trip prices, and Merchandise tabs. All price and merchandise mutations require authentication and a per-session CSRF token.
- Let the guide edit the half-day/full-day fishing base rates, separate White Bass / Hybrids half-day rate, electronics appointment rate, and additional-angler tiers. Update public price copy, FAQs, booking selections, and newly accepted inquiry totals immediately. Existing inquiries retain their quoted package snapshot.
- Let the guide add and edit merchandise names, descriptions, USD prices, and uploaded photos; replace photos; save drafts; publish or hide items. The public Merch page shows only published items and remains empty until the guide supplies items. Do not add sample merchandise or checkout.
- Accept bounded, decoded JPEG/PNG photos with server-generated filenames. Draft previews require guide access. Public photo routes expose only current published item images.
- Persist guide-managed prices, merchandise, and images locally across restarts, using an ignored `.data/` folder with documented backup/relocation. Sessions and inquiries retain their original in-memory lifetime. Include the complete implementation in the repository; runtime guide data is not committed.

### Runnable repository, booking phone, and Merch update — 2026-10-18

- Commit the current runnable demo, local assets and licenses, editable content, setup/run scripts, Maven build configuration, existing verification sources, and documentation to the repository’s `main` branch and push it to origin. Tool downloads, generated classes/packages, logs, inquiry data, and local secrets are not source artifacts.
- Fishing and electronics booking inquiries require a phone number so Tyson can call people back about their trip. Enforce presence in both HTML and server validation, validate its format, retain it when correcting a form, store it with the inquiry, and show it on the receipt and in the protected guide inbox. Existing lake recommendations retain an optional phone number.
- Add a direct **Merch** navigation tab at `/merch`. Render an empty coming-soon page, with no merchandise, prices, cart, or checkout.

### Seasonal Trips update — 2026-10-18

- Rename the About page’s Crappie Fishing card and related category links to **Seasonal Trips**, opening `/about/seasonal-trips`.
- Present **Crappie Fishing** and **White Bass / Hybrids** with descriptions focused on family fun, shared excitement, and catching fish together. Do not guarantee catches.
- Crappie trips are offered only on **Cedar Creek and Lake Athens**. White Bass / Hybrids trips are offered only on **Cedar Creek**. These restrictions apply to lake-page listings, booking selection, visible requirements, and server validation.
- The client approved the current **$300 half-day rate for White Bass / Hybrids**, including two anglers. Existing additional-angler tiers apply. Keep its price editable for future changes. No full-day White Bass / Hybrids package was requested.
- White bass/hybrid seasonal dates, approach, and equipment are confirmed by Tyson. Crappie retains the supplied spring/live-bait/brush-pile details.
- Bass wording becomes **“Learn a new approach or master a lake.”**
- Preserve supplied photographs, footer credits, the protected in-memory inbox, existing rates for other experiences, and the direct main navigation.

### Latest navigation, recommendation, and FAQ requirements — 2026-10-18

These client instructions supersede the earlier dropdown navigation and general crappie-trip descriptions below:

- Direct navigation tabs: Home (`/`), Lakes (`/lakes`), About (`/about`), Client Testimonials (`/testimonials`), Book a Trip (`/book-a-trip`), and FAQ (`/faq`). Each opens a page; no header dropdowns. Tabs remain visible and scroll horizontally when needed.
- Homepage booking section offers **Book online** and **Call (903) 286-3878**. Both paths require Tyson to confirm final arrangements.
- **Other East Texas Waters** is a lake recommendation flow. Explain half/full-day possibilities depend on location. Collect selected East Texas lake, name, email, optional phone, and optional notes. Include unlisted-lake entry. Store it in the protected guide inbox, without selecting or pricing a package. Tyson determines feasibility and contacts the requester; demo sends no automatic messages. Inquiries still clear on restart.
- Bass trips operate throughout the year, with rods, tackle, and artificial lures provided. Examples of instruction: Texas rigs, wacky rigs, and deep crankbait fishing; visitors may ask about other techniques.
- Crappie trips operate during spring crappie season, using live bait over brush piles with provided rods and bait. Limited instruction; no artificial lures. Exact seasonal dates require Tyson’s confirmation. Outside spring, offer bass trips.
- Fishing booking includes a personal-equipment dropdown and optional equipment notes. Bringing personal equipment requires Tyson’s agreement, online or by phone. Request details appear in receipts and the guide inbox.
- FAQ includes Texas license requirements and exemptions (including Purtis Creek State Park Lake), provided gear, water and optional snacks fitting in a gallon-sized Ziploc bag, personal gear approval, instruction, and crappie season/method.
- The new trip type mentioned by the client is deferred until they provide it.
- Implementation build uses tests skipped for this update. Historical verification records below do not establish coverage for these new requirements.

### Client content update — 2026-10-17

These supplied details supersede earlier placeholder-content references in this document:

**Photography update:** The user subsequently requested real web photographs with no AI-generated photos. The demo now uses credited photographs of Lake Athens, Purtis Creek, and Cedar Creek. The user approved a real representative family-fishing boat photo with no verified lake location for Other Texas waters. Remove generated images throughout the site, retain source/license attribution, and do not claim the representative family was photographed in East Texas or is a Tyson client.

**Latest photo and card requirements:** Cedar Creek must use a real daytime photograph with substantial lake water visible, no guardrail, and an existing license permitting commercial use without contacting the owner. Keep photo attribution in the footer. The fourth destination is titled **Other East Texas Waters**, with no representative-photo or unspecified-location note beneath its card; source context may remain in the footer.

**Client branding update:** Use the supplied Tyson Rich Outdoors logo intact, preserving its black, white, and lime colors. Lead with **Cast. Hook. Remember.** and retain the feeling of fishing, shared time, and lasting memories in the copy. The logo supplies the contact number **(903) 286-3878**. Keep the clean modern layout, accessible navigation, and photo credits in the footer.

- Service: **Tyson Rich Outdoors**, Athens, Texas. All guided fishing destinations must be in Texas.
- Lakes: **Lake Athens**, **Purtis Creek**, **Cedar Creek**, and **Other East Texas Waters**, depending on the trip. Remove the fictional Willow Lake and Cedar Lake offerings and routes. The Other East Texas Waters card has no representative-photo or unspecified-location note beneath it; photo-source context remains in the footer.
- Half-day fishing: **$300 for two anglers**. Full-day fishing: **$650 for two anglers**, updated by the client. The same duration rate applies to the existing crappie and bass choices.
- One additional angler: **+$75**. Two additional anglers: **+$200 total**. The booking summary, validated receipt, and guide inbox must use these tiers, with one to four anglers selectable.
- Electronics set-up: **$200**, a separate personal trip. The customer schedules Tyson to come aboard the customer’s boat at a confirmed meeting point in the Athens, Texas area and tune the boat’s electronics. Collect boat/electronics and meeting details in the inquiry. Do not apply fishing-trip extra-angler charges to this service.
- Present Texas freshwater-license guidance, age exemptions, Purtis Creek’s park-lake license exception, lake-specific access/rule links, and official TPWD sources. No license is required merely to send an inquiry.
- Tyson’s personal testimony/story is pending. Leave a clear coming-soon state and remove fictional public reviews. Keep photographs visibly illustrative until approved photos are supplied.
- Exact hours, cancellation/deposit terms, and electronics appointment length remain pending; do not present the old sample four/eight-hour durations as confirmed. Equipment inclusions were supplied on October 18. The contact phone is supplied in the approved logo.

- **Permitted repository changes:** Local demo application, HTML pages, Java server code, JavaScript interactions, local demo images/content, run instructions, and automated verification for the requirements below.
- **Preserved behavior:** Keep the HTML + Java decision, the modern responsive presentation requested in the latest user feedback, the booking-inquiry model, and clearly labeled demo content. Retain stable requirement IDs when updating this document.
- **External side effects:** The demo runs locally. Publishing, customer messages, live payments, and external service connections require a later scope decision. Updating the private source repository is separate from publishing the website.

## Website structure

The primary navigation appears on every public page in this order:

| Navigation item | Interaction | Destination/content |
| --- | --- | --- |
| Home | Direct link | Homepage with contact number, lake images, introduction, and booking entry point |
| Lakes | Direct link | Lakes landing page, linking to each destination and the Other East Texas Waters recommendation form |
| About | Direct link | About landing page, linking to Seasonal Trips, Bass Fishing, and Guide’s Origin |
| Client Testimonials | Direct link; no dropdown | Client/trip photo testimonials with horizontal automatic playback |
| Book a Trip | Direct link | Online/call booking landing page with Half-Day, Full-Day, Electronics Set-up, and lake recommendation entry points |
| Merch | Direct link | Published merchandise, or the coming-soon state when no items are published |
| FAQ | Direct link | License, equipment, preparation, instruction, season, and booking answers |

### Proposed routes

These are local application paths, not domain names.

| Page | Route |
| --- | --- |
| Home | `/` |
| Individual lake | `/lakes/{lake-slug}` |
| Crappie fishing | `/about/crappie-fishing` |
| Bass fishing | `/about/bass-fishing` |
| Guide’s origin | `/about/guide-origin` |
| Client testimonials | `/testimonials` |
| Half-day pricing and booking inquiry | `/book-a-trip/half-day` |
| Full-day pricing and booking inquiry | `/book-a-trip/full-day` |
| Personal electronics set-up inquiry | `/book-a-trip/electronics-setup` |

FAQ has a dedicated page and navigation tab. Preparation and policy details also remain on relevant pages; the phone is linked from booking, FAQ, and the footer.

## Non-goals

- Domain registration, hosting configuration, or publishing the website.
- Live payments, card storage, guaranteed availability, automatic confirmed reservations, or calendar integration.
- JavaScript frameworks, remote runtime dependencies, or an application framework migration. Plain local CSS is now part of the implementation.
- Production Clerk integration or production customer accounts. The earlier Clerk/payment preference is retained in the future-work section below.
- Inventing real guide credentials, lake offerings, prices, customer endorsements, or client photos. Missing business details use visibly labeled demo examples.

## Requirements

### REQ-001 — Run the demo locally

- **Statement:** A documented local command starts the Java web server.
- **Rationale:** The website must be runnable as a local demo.
- **Depends on:** None

#### Acceptance criteria

- [x] On a checkout with the documented prerequisites, the documented command starts the server at a documented local address; requesting `/` returns HTTP 200.
- [x] The documented stop procedure ends the server process and releases its port.

#### Verification

- **Command:** `mvn verify`
- **Pass condition:** Local startup/HTTP/shutdown checks pass with exit code 0.
- **Evidence:** Verification report with server address, response status, and process termination result.

### REQ-002 — Serve the requested page structure

- **Statement:** Every public destination in the website structure has its own directly accessible page.
- **Rationale:** Visitors need stable links to the specific content they select.
- **Depends on:** REQ-001

#### Acceptance criteria

- [x] The homepage, every configured lake, all three About destinations, testimonials, and both trip-duration pages return HTTP 200 with distinct headings.
- [x] Loading a destination URL directly or refreshing it displays the same page as following its navigation link.
- [x] An unknown lake slug returns a clear not-found response with a route back to the public navigation.

#### Verification

- **Command:** `mvn verify`
- **Pass condition:** Route checks pass for every configured page and an unknown lake route returns HTTP 404.
- **Evidence:** Route/status/heading assertion report.

### REQ-003 — Collect booking inquiries

- **Statement:** A Java handler accepts validated inquiries for the selected trip package.
- **Rationale:** The booking flow needs to connect a visitor’s package choice with their requested trip.
- **Depends on:** REQ-001, REQ-011

#### Acceptance criteria

- [x] Selecting a pricing option opens or populates an inquiry form with the chosen duration and fishing type; visitors can review those choices before submitting.
- [x] The form collects name, email, preferred date, party size, preferred lake, and trip notes. Name, email, date, duration, fishing type, and party size are required; lake preference and notes are optional.
- [x] Valid submissions return an inquiry receipt identifying the requested package and clearly state that availability and the trip still require guide confirmation.
- [x] Missing/invalid required values produce field-specific messages without accepting the inquiry. Java validates the duration, fishing type, party size, and price/package lookup; submitted values cannot create an unsupported package.
- [x] A submitted inquiry cannot contain a price that differs from the selected server-side package. Demo prices remain explicitly labeled as sample prices.
- [x] Retention behavior across application restarts is documented once the open persistence decision is resolved.

#### Verification

- **Command:** `mvn verify`
- **Pass condition:** Valid, missing-field, invalid-email, invalid-party-size, unsupported-package, and altered-price cases produce the specified acceptance/rejection results.
- **Evidence:** Inquiry validation report and valid receipt assertions.

### REQ-004 — Provide a guide-only inquiry view

- **Statement:** A protected demo view displays submitted inquiries to the guide.
- **Rationale:** The user selected a guide inbox with volatile inquiry storage on 2026-10-17.
- **Depends on:** REQ-003

#### Acceptance criteria

- [x] When this requirement is retained, unauthenticated requests cannot read inquiry data.
- [x] With the documented demo access method, the guide can read the selected package and customer inquiry details, identified as unconfirmed requests.
- [x] The demo access method is documented as a prototype rather than production authentication.

#### Verification

- **Command:** `mvn verify`
- **Pass condition:** If retained, denied/allowed access checks pass. If deferred by an explicit scope decision, update this requirement and completion contract before implementation.
- **Evidence:** Recorded scope decision; authentication/inquiry-view verification report if retained.

### REQ-005 — Provide a modern responsive interface

- **Statement:** The demo presents a clean, modern interface with clear hierarchy, responsive layouts, and smooth interactions.
- **Rationale:** On 2026-10-17, the user rejected the unstyled presentation and requested a modern Vercel-inspired UI and UX. This supersedes the earlier CSS prohibition.
- **Depends on:** REQ-001

#### Acceptance criteria

- [x] The site uses a coherent local CSS design system with Geist typography, clear spacing, restrained colors, legible controls, and consistent navigation.
- [x] Desktop and phone layouts do not overflow horizontally; phone navigation opens and closes accessibly.
- [x] Booking presents selectable packages, the correct live trip summary, grouped fields, and clear confirmation expectations.
- [x] Galleries use native responsive scrolling with paired content, smooth controls, and a reduced-motion alternative; the earlier iframe presentation is removed.
- [x] Styles, fonts, and generated demo imagery are served locally. Sample business details remain labeled and Java retains server-side validation.

#### Verification

- **Command:** `mvn verify`
- **Pass condition:** HTTP asset/MIME checks, browser interaction checks, responsive layout assertions, and desktop/phone screenshot captures pass.
- **Evidence:** `target/surefire-reports/`, `target/screenshots/redesign-*.png`, and `docs/IMPLEMENTATION.md`.

### REQ-006 — Provide direct navigation tabs

- **Statement:** The shared navigation exposes the menu choices specified in the website structure.
- **Rationale:** Direct tabs make each main destination reachable without opening a menu.
- **Depends on:** REQ-002, REQ-005

#### Acceptance criteria

- [x] Every public page shows Home, Lakes, About, Client Testimonials, Book a Trip, Merch, and FAQ in that order.
- [x] Every tab is a direct link, with the current page or section indicated visually and accessibly.
- [x] Lakes, About, and Book a Trip open landing pages linking to their deeper destinations.
- [x] On small screens, tabs stay visible and scroll horizontally where needed.
- [x] The header contains no submenu triggers or dropdowns.
- [x] All navigation works through ordinary links without JavaScript.

#### Verification

- **Command:** `mvn verify`
- **Pass condition:** Browser checks pass for navigation order, hover opening, pointer transfer, submenu destinations, direct links, keyboard/touch operation, dismissal, and JavaScript-disabled links.
- **Evidence:** Navigation interaction report.

### REQ-007 — Introduce the service on the homepage

- **Statement:** The homepage presents the service’s contact number and lake imagery.
- **Rationale:** The user wants visitors to immediately see a contact number and pictures of the lakes.
- **Depends on:** REQ-002

#### Acceptance criteria

- [x] The homepage displays the guide service name, a brief fishing-service introduction, its service area, a contact phone number, and introductory lake pictures.
- [x] Lake pictures identify their lake and link to the matching lake page. A Book a Trip entry point leads into the half-day/full-day choices.
- [x] A real supplied number uses a `tel:` link; an unsupplied number is visibly labeled as a placeholder and does not dial a fabricated business number.
- [x] Images have meaningful alternative text. Missing business details remain visibly labeled as demo content.

#### Verification

- **Command:** `mvn verify`
- **Pass condition:** Homepage checks confirm the required content, matching lake links, booking entry point, and correct real/placeholder contact behavior.
- **Evidence:** Homepage content/link assertions.

### REQ-008 — Present each lake with a trip gallery

- **Statement:** Each configured lake page presents its own lake information and horizontal photo gallery.
- **Rationale:** The user requested an individual destination for each lake with a presentation similar to the testimonials.
- **Depends on:** REQ-002, REQ-012

#### Acceptance criteria

- [x] Each lake page includes the lake name, overview, fishing types offered there, lake/trip pictures, short captions, and a booking entry point.
- [x] The gallery contains only entries assigned to the selected lake; images and captions change together as the gallery advances.
- [x] A lake with multiple entries uses the same horizontal automatic playback and controls as REQ-012.
- [x] A lake with one image displays it without repeated motion; a lake with no supplied imagery displays a labeled placeholder rather than a broken image.

#### Verification

- **Command:** `mvn verify`
- **Pass condition:** Browser/data checks pass for two distinct sample lakes, lake-specific gallery filtering, caption pairing, and zero/one/multiple-entry behavior.
- **Evidence:** Lake content/gallery report.

### REQ-009 — Explain fishing trips and the guide’s origin

- **Statement:** The three About destinations display readable informational content.
- **Rationale:** Visitors need descriptions of crappie fishing, bass fishing, and the guide’s background.
- **Depends on:** REQ-002

#### Acceptance criteria

- [x] Crappie Fishing explains that fishing experience, target species, offered lakes, general trip expectations, included equipment, and what visitors should bring.
- [x] Bass Fishing provides the corresponding bass-trip information.
- [x] Guide’s Origin tells the guide’s background, how the service began, and relevant experience using approved facts or labeled sample copy.
- [x] These pages use headings and paragraphs that can be read at the visitor’s pace; they do not automatically rotate or replace their body text.
- [x] Fishing pages provide a route to the half-day/full-day pricing choices. Unsupported credentials and business policies are not presented as facts.

#### Verification

- **Command:** `mvn verify`
- **Pass condition:** Content/link assertions pass for all three pages; body text remains present while gallery timers elsewhere advance.
- **Evidence:** About-page content and navigation report.

### REQ-010 — Show client trip testimonials

- **Statement:** The Client Testimonials page presents photo testimonials as a horizontally advancing gallery.
- **Rationale:** The user wants visitors to see individual clients, their trips, and short trip descriptions on automatic playback.
- **Depends on:** REQ-002, REQ-012

#### Acceptance criteria

- [x] Each entry groups a client’s displayed name, a picture showing that client, photos of that trip, lake, fishing type, a short trip description, and testimonial text. A photo showing the client on the trip can satisfy both photo roles.
- [x] The photo, attribution, and trip description stay paired when moving between entries. Separate trips by one client remain separate trip entries.
- [x] With multiple entries, playback advances horizontally from left to right on a timer using REQ-012.
- [x] Demo entries are visibly identified as examples, with placeholder photos/attribution where necessary. They are not represented as real endorsements.
- [x] A page with no entries displays a readable empty state; one entry remains readable without unnecessary automatic movement.

#### Verification

- **Command:** `mvn verify`
- **Pass condition:** Browser checks pass for entry pairing, horizontal progression, automatic timing, sample labels, and zero/one/multiple-entry cases.
- **Evidence:** Testimonial content and playback report.

### REQ-011 — Display duration-specific fishing prices

- **Statement:** Each trip-duration page displays pricing options for the offered fishing types.
- **Rationale:** Visitors choose half-day or full-day before comparing crappie and bass options.
- **Depends on:** REQ-002

#### Acceptance criteria

- [x] The Half-Day Trip page shows Bass Fishing, Crappie Fishing, and White Bass / Hybrids. The Full-Day Trip page shows Bass Fishing and Crappie Fishing. Seasonal experiences are limited to their supplied lakes.
- [x] Each of the four packages identifies duration, fishing type, price, included party size, included equipment/services, offered lakes, and any supplied additional-person terms.
- [x] Each package has an inquiry action carrying its duration and fishing type into REQ-003. Visitors can change duration without carrying over an incorrect package or price.
- [x] Unknown prices, exact trip hours, group limits, and extra-person terms are explicitly labeled sample values or “Contact guide for details.” The demo does not invent a real price or policy.
- [x] Supplied weather, cancellation, deposit, preparation, and license information appears beside the booking details; missing policies are labeled as awaiting guide confirmation.

#### Verification

- **Command:** `mvn verify`
- **Pass condition:** All four package combinations have correct duration/type labels, pricing states, and inquiry selections; changing duration updates the selected package consistently.
- **Evidence:** Package/pricing matrix and booking-selection report.

### REQ-012 — Control gallery playback

- **Statement:** Visitors can control gallery playback through labeled HTML buttons.
- **Rationale:** Visitors need time to read each entry and controls to choose which trip to view.
- **Depends on:** REQ-005

#### Acceptance criteria

- [x] Galleries advance horizontally from left to right at a configurable interval; the demo default is five seconds. After the last entry, playback returns to the first.
- [x] Galleries provide Previous, Next, and Pause/Play buttons. Pausing stops automatic advancement until the visitor explicitly resumes it.
- [x] Gallery playback pauses while a visitor hovers over it or focuses a gallery control. Resuming after that interaction does not override a visitor’s explicit Pause selection.
- [x] Visitors requesting reduced motion start with automatic playback disabled and can still use manual controls.
- [x] Gallery controls work with pointer, keyboard, and touch. With JavaScript unavailable, lake/testimonial content remains readable in document order.

#### Verification

- **Command:** `mvn verify`
- **Pass condition:** Browser checks pass for timed horizontal movement, wraparound, pointer/keyboard/touch controls, pause states, reduced motion, and the JavaScript-disabled fallback.
- **Evidence:** Interaction assertions and captured gallery states before/after advancement.

## Constraints

- HTML supplies document structure; Java supplies server behavior; local CSS supplies the modern responsive presentation; JavaScript controls menus, selection, and gallery playback.
- The local demo must work without paid services, API credentials, or external accounts; keep demo assets local.
- Do not collect payment card details. An inquiry receipt does not confirm trip availability.
- All visible prices use one package data source to prevent mismatches between pricing pages and inquiry receipts.
- Business content and menu lake names must be replaceable without rewriting navigation/gallery behavior.
- Only use approved client names, photographs, and testimonials in a real launch. Demo substitutes must be identified as examples.

## Dependencies and assumptions

- Java 21 and Maven 3.9+ are development prerequisites; `scripts/setup.ps1` provides portable, checksum-verified Windows tooling. Installed Chrome (or an explicitly configured Chromium browser) is needed for browser verification. Application runtime has no third-party dependencies.
- `mvn verify` runs JUnit HTTP/process checks and Playwright browser checks. Execution results and coverage are recorded in `docs/IMPLEMENTATION.md`; the original document audit is historical evidence, not application verification.
- Lakes receives one page per actual offered lake. Until supplied, use at least two clearly labeled sample lake entries so the dropdown and per-lake behavior can be demonstrated.
- “Similar” lake presentation is interpreted as the same horizontal automatic gallery experience used for client testimonials, with lake-specific pictures and captions.
- The five-second interval, gallery controls, wraparound, and input alternatives are proposed demo defaults, not guide business policies.
- Actual lake names, guide/service name, phone number, origin story, images, testimonial copy, pricing, exact half-day/full-day hours, capacities, and policies have not been supplied. Labeled sample content permits the public demo to proceed.

### Content checklist for the client

| Content group | Needed for real client content |
| --- | --- |
| Service identity | Service name, guide name, phone number, service area, approved logo if available |
| Homepage | Introduction and selected lake pictures |
| Each lake | Name, overview, offered fishing types, trip pictures, captions |
| Fishing pages | Crappie/bass descriptions, offered lakes, equipment included, what to bring |
| Guide’s Origin | Guide biography, service origin, approved credentials/experience, guide photo |
| Testimonials | Client display name, permission to use photos/review, photos, lake, fishing type, short trip description, testimonial text |
| Four trip packages | Half-day/full-day crappie and bass prices, exact hours, included people, extra-person rules, gear/services, eligible lakes |
| Booking policies | Weather/cancellation policy, deposits/payment expectations, license guidance, meeting instructions, expected inquiry response time |

### Future production work retained from earlier planning

Clerk for guide/customer authentication and a payment provider for deposits or checkout remain future integration preferences. Hosting, a domain, production data storage, live availability, payment webhooks, and operational notifications need a separate production plan. They are not required to preview this local public-site demo.

## Scope and storage decisions

- **Guide view scope:** Retain REQ-004. The user selected the password-protected guide inbox on 2026-10-17. `/guide` uses an HTML sign-in form and expiring in-memory sessions on the loopback-only server; this replaces browser-native HTTP Basic access after the user reported the inbox was unreachable.
- **Inquiry persistence:** The user selected in-memory storage with all inquiries cleared on restart. Receipts also expire on restart. The inbox is bounded at 500 entries.
- Business content can stay explicitly labeled sample content for the demo. Missing real business details do not block the public pages.
- **Readiness baseline:** Application implementation and automated checks now exist. Final verification evidence is recorded separately from the original structural PRD audit.

## Ralph completion contract

Run the application’s verification from the repository root after the open scope/storage decisions are recorded and the verification suite exists. One `mvn verify` run may prove multiple requirements; the mapping below identifies the evidence it must include.

1. **REQ-001:** `mvn verify` — local server startup, homepage HTTP response, shutdown.
2. **REQ-002:** `mvn verify` — route coverage, direct links, unknown lake handling.
3. **REQ-003:** `mvn verify` — package selection, inquiry validation, receipt, selected retention behavior.
4. **REQ-004:** `mvn verify` — inquiry-view access checks if retained; record deferral otherwise.
5. **REQ-005:** `mvn verify` — local stylesheet/font loading, responsive desktop/phone layouts, overflow checks, reduced motion, and screenshots.
6. **REQ-006:** Future `mvn verify` update — direct tab choices, current-section state, link destinations, narrow-screen visibility. Prior dropdown checks are historical.
7. **REQ-007:** `mvn verify` — homepage contact, lake imagery, entry points.
8. **REQ-008:** `mvn verify` — lake-specific content, photos, gallery edge cases.
9. **REQ-009:** `mvn verify` — readable fishing/origin pages and package links.
10. **REQ-010:** `mvn verify` — testimonial content pairing and gallery cases.
11. **REQ-011:** `mvn verify` — four package combinations, displayed prices, inquiry choices.
12. **REQ-012:** `mvn verify` — timer, horizontal direction, wraparound, gallery controls, input alternatives, readable fallback.
13. **Regression:** `mvn verify` — all HTTP, Java validation, and browser interaction checks in one successful run.

Completion requires:

- [x] Every retained requirement has its acceptance criteria implemented and evidenced.
- [x] The full verification command exits 0 and preserves the reports mapped above.
- [x] The responsive presentation loads local styles and fonts, respects reduced motion, and has reviewed desktop/phone captures.
- [x] Open scope/storage decisions have been recorded; no unresolved question changes required behavior.
- [x] Every proposed verification has been exercised against the application before marking this PRD Ralph-ready.

### PRD audit notes

The original document audit checked structure, fields, dependencies, and completion traceability before application implementation. It did not run application tests. The guide-view and storage decisions have since been resolved by the user; current application coverage and execution evidence are recorded in `docs/IMPLEMENTATION.md`.

The two original structural warnings for REQ-007 and REQ-008 were reviewed: those requirements group the specified content of a single homepage or lake page. Their acceptance criteria enumerate independently observable content and gallery cases. They remain grouped by destination for readability. Implementation verification now covers their content and gallery behavior.
