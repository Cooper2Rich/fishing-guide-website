# Product Requirements Document: Fishing guide service website demo

- **Status:** Blocked
- **Source:** “Plan fishing guide website” task; current conversation, including the detailed navigation/page request and approval of JavaScript for interactions
- **Last updated:** 2026-10-17

## Objective

Build a locally runnable fishing guide service demo with HTML pages, Java server code, and JavaScript for browser interactions, with no CSS. Visitors can explore lakes, learn about crappie and bass trips and the guide’s origin, browse client trip testimonials, compare half-day/full-day pricing, and submit a booking inquiry.

## Current state and evidence

The repository contains this PRD and its audit report; there are no application files or build configuration yet. The initial planning documents were committed as `89ca00b` and pushed to the private repository `Cooper2Rich/fishing-guide-website`. The user’s latest page/navigation instructions replace the earlier generic Home/Trips & Rates/About/FAQ/Contact layout. The user expressly approved JavaScript for hover menus and automatic galleries while retaining HTML, Java, and no CSS.

## Scope

- **Permitted repository changes:** Local demo application, HTML pages, Java server code, JavaScript interactions, local demo images/content, run instructions, and automated verification for the requirements below.
- **Preserved behavior:** Keep the HTML + Java decision, the prohibition on CSS, the booking-inquiry model, and clearly labeled demo content. Retain stable requirement IDs when updating this document.
- **External side effects:** The demo runs locally. Publishing, customer messages, live payments, and external service connections require a later scope decision. Updating the private source repository is separate from publishing the website.

## Website structure

The primary navigation appears on every public page in this order:

| Navigation item | Interaction | Destination/content |
| --- | --- | --- |
| Home | Direct link | Homepage with contact number, lake images, introduction, and booking entry point |
| Lakes | Hover dropdown; also opens by click, keyboard, or touch | One link per offered lake, leading to that lake’s own page |
| About | Hover dropdown; also opens by click, keyboard, or touch | Crappie Fishing; Bass Fishing; Guide’s Origin |
| Client Testimonials | Direct link; no dropdown | Client/trip photo testimonials with horizontal automatic playback |
| Book a Trip | Hover dropdown; also opens by click, keyboard, or touch | Half-Day Trip; Full-Day Trip, each leading to fishing-type pricing options |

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

FAQ material, preparation details, weather/cancellation information, and contact details belong within the relevant pages. Separate FAQ and Contact navigation items are not part of the latest requested layout.

## Non-goals

- Domain registration, hosting configuration, or publishing the website.
- Live payments, card storage, guaranteed availability, automatic confirmed reservations, or calendar integration.
- CSS files, inline CSS, `<style>` blocks, styling frameworks, or JavaScript frameworks.
- Production Clerk integration or production customer accounts. The earlier Clerk/payment preference is retained in the future-work section below.
- Inventing real guide credentials, lake offerings, prices, customer endorsements, or client photos. Missing business details use visibly labeled demo examples.

## Requirements

### REQ-001 — Run the demo locally

- **Statement:** A documented local command starts the Java web server.
- **Rationale:** The website must be runnable as a local demo.
- **Depends on:** None

#### Acceptance criteria

- [ ] On a checkout with the documented prerequisites, the documented command starts the server at a documented local address; requesting `/` returns HTTP 200.
- [ ] The documented stop procedure ends the server process and releases its port.

#### Verification

- **Command:** `mvn verify`
- **Pass condition:** Local startup/HTTP/shutdown checks pass with exit code 0.
- **Evidence:** Verification report with server address, response status, and process termination result.

### REQ-002 — Serve the requested page structure

- **Statement:** Every public destination in the website structure has its own directly accessible page.
- **Rationale:** Visitors need stable links to the specific content they select.
- **Depends on:** REQ-001

#### Acceptance criteria

- [ ] The homepage, every configured lake, all three About destinations, testimonials, and both trip-duration pages return HTTP 200 with distinct headings.
- [ ] Loading a destination URL directly or refreshing it displays the same page as following its navigation link.
- [ ] An unknown lake slug returns a clear not-found response with a route back to the public navigation.

#### Verification

- **Command:** `mvn verify`
- **Pass condition:** Route checks pass for every configured page and an unknown lake route returns HTTP 404.
- **Evidence:** Route/status/heading assertion report.

### REQ-003 — Collect booking inquiries

- **Statement:** A Java handler accepts validated inquiries for the selected trip package.
- **Rationale:** The booking flow needs to connect a visitor’s package choice with their requested trip.
- **Depends on:** REQ-001, REQ-011

#### Acceptance criteria

- [ ] Selecting a pricing option opens or populates an inquiry form with the chosen duration and fishing type; visitors can review those choices before submitting.
- [ ] The form collects name, email, preferred date, party size, preferred lake, and trip notes. Name, email, date, duration, fishing type, and party size are required; lake preference and notes are optional.
- [ ] Valid submissions return an inquiry receipt identifying the requested package and clearly state that availability and the trip still require guide confirmation.
- [ ] Missing/invalid required values produce field-specific messages without accepting the inquiry. Java validates the duration, fishing type, party size, and price/package lookup; submitted values cannot create an unsupported package.
- [ ] A submitted inquiry cannot contain a price that differs from the selected server-side package. Demo prices remain explicitly labeled as sample prices.
- [ ] Retention behavior across application restarts is documented once the open persistence decision is resolved.

#### Verification

- **Command:** `mvn verify`
- **Pass condition:** Valid, missing-field, invalid-email, invalid-party-size, unsupported-package, and altered-price cases produce the specified acceptance/rejection results.
- **Evidence:** Inquiry validation report and valid receipt assertions.

### REQ-004 — Provide a guide-only inquiry view (provisional scope)

- **Statement:** If retained after the scope decision, a protected demo view displays submitted inquiries to the guide.
- **Rationale:** Guide login was discussed earlier; its inclusion in this first public-site demo remains unconfirmed.
- **Depends on:** REQ-003

#### Acceptance criteria

- [ ] When this requirement is retained, unauthenticated requests cannot read inquiry data.
- [ ] With the documented demo access method, the guide can read the selected package and customer inquiry details, identified as unconfirmed requests.
- [ ] The demo access method is documented as a prototype rather than production authentication.

#### Verification

- **Command:** `mvn verify`
- **Pass condition:** If retained, denied/allowed access checks pass. If deferred by an explicit scope decision, update this requirement and completion contract before implementation.
- **Evidence:** Recorded scope decision; authentication/inquiry-view verification report if retained.

### REQ-005 — Use HTML without CSS

- **Statement:** The demo’s pages contain no CSS styling.
- **Rationale:** The user requested HTML and Java without CSS, then approved JavaScript for interactions.
- **Depends on:** REQ-001

#### Acceptance criteria

- [ ] Page source and local assets contain no CSS files, stylesheet references, `<style>` elements, or `style` attributes.
- [ ] JavaScript does not inject CSS, style attributes, stylesheets, or CSS declarations through the DOM.
- [ ] JavaScript controls menu visibility, gallery playback, and package selection through browser behavior and HTML state; the application uses Java for server behavior and HTML for document content.

#### Verification

- **Command:** `mvn verify`
- **Pass condition:** Asset/source scans and browser DOM checks detect no prohibited styling before or after menu/gallery interactions.
- **Evidence:** Styling constraint scan and runtime DOM assertion reports.

### REQ-006 — Provide the navigation dropdowns

- **Statement:** The shared navigation exposes the menu choices specified in the website structure.
- **Rationale:** The requested dropdowns organize lakes, fishing information, and booking options.
- **Depends on:** REQ-002, REQ-005

#### Acceptance criteria

- [ ] Every public page shows Home, Lakes, About, Client Testimonials, and Book a Trip in that order.
- [ ] Hovering Lakes shows one labeled link per configured lake. Moving the pointer from the trigger into the dropdown keeps its links available.
- [ ] Hovering About shows Crappie Fishing, Bass Fishing, and Guide’s Origin; selecting each link opens its readable page.
- [ ] Hovering Book a Trip shows Half-Day Trip and Full-Day Trip; selecting a duration opens that duration’s pricing page.
- [ ] Home and Client Testimonials navigate directly without opening submenus. Menus close after selecting a destination or leaving the trigger and its dropdown.
- [ ] Menus open by keyboard or click/tap as well as hover, expose expanded/collapsed state, and close with Escape while returning focus to their trigger.
- [ ] With JavaScript unavailable, every menu destination remains reachable through visible HTML links.

#### Verification

- **Command:** `mvn verify`
- **Pass condition:** Browser checks pass for navigation order, hover opening, pointer transfer, submenu destinations, direct links, keyboard/touch operation, dismissal, and JavaScript-disabled links.
- **Evidence:** Navigation interaction report.

### REQ-007 — Introduce the service on the homepage

- **Statement:** The homepage presents the service’s contact number and lake imagery.
- **Rationale:** The user wants visitors to immediately see a contact number and pictures of the lakes.
- **Depends on:** REQ-002

#### Acceptance criteria

- [ ] The homepage displays the guide service name, a brief fishing-service introduction, its service area, a contact phone number, and introductory lake pictures.
- [ ] Lake pictures identify their lake and link to the matching lake page. A Book a Trip entry point leads into the half-day/full-day choices.
- [ ] A real supplied number uses a `tel:` link; an unsupplied number is visibly labeled as a placeholder and does not dial a fabricated business number.
- [ ] Images have meaningful alternative text. Missing business details remain visibly labeled as demo content.

#### Verification

- **Command:** `mvn verify`
- **Pass condition:** Homepage checks confirm the required content, matching lake links, booking entry point, and correct real/placeholder contact behavior.
- **Evidence:** Homepage content/link assertions.

### REQ-008 — Present each lake with a trip gallery

- **Statement:** Each configured lake page presents its own lake information and horizontal photo gallery.
- **Rationale:** The user requested an individual destination for each lake with a presentation similar to the testimonials.
- **Depends on:** REQ-002, REQ-012

#### Acceptance criteria

- [ ] Each lake page includes the lake name, overview, fishing types offered there, lake/trip pictures, short captions, and a booking entry point.
- [ ] The gallery contains only entries assigned to the selected lake; images and captions change together as the gallery advances.
- [ ] A lake with multiple entries uses the same horizontal automatic playback and controls as REQ-012.
- [ ] A lake with one image displays it without repeated motion; a lake with no supplied imagery displays a labeled placeholder rather than a broken image.

#### Verification

- **Command:** `mvn verify`
- **Pass condition:** Browser/data checks pass for two distinct sample lakes, lake-specific gallery filtering, caption pairing, and zero/one/multiple-entry behavior.
- **Evidence:** Lake content/gallery report.

### REQ-009 — Explain fishing trips and the guide’s origin

- **Statement:** The three About destinations display readable informational content.
- **Rationale:** Visitors need descriptions of crappie fishing, bass fishing, and the guide’s background.
- **Depends on:** REQ-002

#### Acceptance criteria

- [ ] Crappie Fishing explains that fishing experience, target species, offered lakes, general trip expectations, included equipment, and what visitors should bring.
- [ ] Bass Fishing provides the corresponding bass-trip information.
- [ ] Guide’s Origin tells the guide’s background, how the service began, and relevant experience using approved facts or labeled sample copy.
- [ ] These pages use headings and paragraphs that can be read at the visitor’s pace; they do not automatically rotate or replace their body text.
- [ ] Fishing pages provide a route to the half-day/full-day pricing choices. Unsupported credentials and business policies are not presented as facts.

#### Verification

- **Command:** `mvn verify`
- **Pass condition:** Content/link assertions pass for all three pages; body text remains present while gallery timers elsewhere advance.
- **Evidence:** About-page content and navigation report.

### REQ-010 — Show client trip testimonials

- **Statement:** The Client Testimonials page presents photo testimonials as a horizontally advancing gallery.
- **Rationale:** The user wants visitors to see individual clients, their trips, and short trip descriptions on automatic playback.
- **Depends on:** REQ-002, REQ-012

#### Acceptance criteria

- [ ] Each entry groups a client’s displayed name, a picture showing that client, photos of that trip, lake, fishing type, a short trip description, and testimonial text. A photo showing the client on the trip can satisfy both photo roles.
- [ ] The photo, attribution, and trip description stay paired when moving between entries. Separate trips by one client remain separate trip entries.
- [ ] With multiple entries, playback advances horizontally from left to right on a timer using REQ-012.
- [ ] Demo entries are visibly identified as examples, with placeholder photos/attribution where necessary. They are not represented as real endorsements.
- [ ] A page with no entries displays a readable empty state; one entry remains readable without unnecessary automatic movement.

#### Verification

- **Command:** `mvn verify`
- **Pass condition:** Browser checks pass for entry pairing, horizontal progression, automatic timing, sample labels, and zero/one/multiple-entry cases.
- **Evidence:** Testimonial content and playback report.

### REQ-011 — Display duration-specific fishing prices

- **Statement:** Each trip-duration page displays pricing options for the offered fishing types.
- **Rationale:** Visitors choose half-day or full-day before comparing crappie and bass options.
- **Depends on:** REQ-002

#### Acceptance criteria

- [ ] The Half-Day Trip page shows half-day Crappie Fishing and half-day Bass Fishing options. The Full-Day Trip page shows the corresponding full-day options.
- [ ] Each of the four packages identifies duration, fishing type, price, included party size, included equipment/services, offered lakes, and any supplied additional-person terms.
- [ ] Each package has an inquiry action carrying its duration and fishing type into REQ-003. Visitors can change duration without carrying over an incorrect package or price.
- [ ] Unknown prices, exact trip hours, group limits, and extra-person terms are explicitly labeled sample values or “Contact guide for details.” The demo does not invent a real price or policy.
- [ ] Supplied weather, cancellation, deposit, preparation, and license information appears beside the booking details; missing policies are labeled as awaiting guide confirmation.

#### Verification

- **Command:** `mvn verify`
- **Pass condition:** All four package combinations have correct duration/type labels, pricing states, and inquiry selections; changing duration updates the selected package consistently.
- **Evidence:** Package/pricing matrix and booking-selection report.

### REQ-012 — Control gallery playback

- **Statement:** Visitors can control gallery playback through labeled HTML buttons.
- **Rationale:** Visitors need time to read each entry and controls to choose which trip to view.
- **Depends on:** REQ-005

#### Acceptance criteria

- [ ] Galleries advance horizontally from left to right at a configurable interval; the demo default is five seconds. After the last entry, playback returns to the first.
- [ ] Galleries provide Previous, Next, and Pause/Play buttons. Pausing stops automatic advancement until the visitor explicitly resumes it.
- [ ] Gallery playback pauses while a visitor hovers over it or focuses a gallery control. Resuming after that interaction does not override a visitor’s explicit Pause selection.
- [ ] Visitors requesting reduced motion start with automatic playback disabled and can still use manual controls.
- [ ] Gallery controls work with pointer, keyboard, and touch. With JavaScript unavailable, lake/testimonial content remains readable in document order.

#### Verification

- **Command:** `mvn verify`
- **Pass condition:** Browser checks pass for timed horizontal movement, wraparound, pointer/keyboard/touch controls, pause states, reduced motion, and the JavaScript-disabled fallback.
- **Evidence:** Interaction assertions and captured gallery states before/after advancement.

## Constraints

- HTML supplies document structure; Java supplies server behavior; JavaScript is allowed for the approved browser interactions. No CSS, including styling generated by JavaScript.
- The local demo must work without paid services, API credentials, or external accounts; keep demo assets local.
- Do not collect payment card details. An inquiry receipt does not confirm trip availability.
- All visible prices use one package data source to prevent mismatches between pricing pages and inquiry receipts.
- Business content and menu lake names must be replaceable without rewriting navigation/gallery behavior.
- Only use approved client names, photographs, and testimonials in a real launch. Demo substitutes must be identified as examples.

## Dependencies and assumptions

- Java and Maven are proposed development prerequisites; neither an application build nor its verification suite exists yet. Their availability has not been established by this document audit.
- All `mvn verify` commands below are the proposed implementation contract, not checks that currently exist or have passed. Implementation must supply meaningful HTTP and browser coverage for their stated pass conditions.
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

## Open questions

- **Guide view scope:** REQ-004 remains provisional because the earlier login discussion did not settle whether a guide inquiry dashboard belongs in this first local demo. Resolve this before implementing that view; public page and gallery requirements are already decided.
- **Inquiry persistence:** Decide whether submitted demo inquiries survive a restart. The earlier PRD left this unresolved; the latest navigation request does not settle it. Resolve before implementing inquiry storage.
- Business content can stay explicitly labeled sample content for the demo. Missing real business details do not block the public pages.
- **Readiness baseline:** No application or automated behavior checks exist yet, so the verification commands have not been exercised. Structural PRD audit success alone does not establish implementation readiness.

## Ralph completion contract

Run the application’s verification from the repository root after the open scope/storage decisions are recorded and the verification suite exists. One `mvn verify` run may prove multiple requirements; the mapping below identifies the evidence it must include.

1. **REQ-001:** `mvn verify` — local server startup, homepage HTTP response, shutdown.
2. **REQ-002:** `mvn verify` — route coverage, direct links, unknown lake handling.
3. **REQ-003:** `mvn verify` — package selection, inquiry validation, receipt, selected retention behavior.
4. **REQ-004:** `mvn verify` — inquiry-view access checks if retained; record deferral otherwise.
5. **REQ-005:** `mvn verify` — no CSS in source/assets or interactive runtime DOM.
6. **REQ-006:** `mvn verify` — navigation choices, dropdown behavior, link destinations.
7. **REQ-007:** `mvn verify` — homepage contact, lake imagery, entry points.
8. **REQ-008:** `mvn verify` — lake-specific content, photos, gallery edge cases.
9. **REQ-009:** `mvn verify` — readable fishing/origin pages and package links.
10. **REQ-010:** `mvn verify` — testimonial content pairing and gallery cases.
11. **REQ-011:** `mvn verify` — four package combinations, displayed prices, inquiry choices.
12. **REQ-012:** `mvn verify` — timer, horizontal direction, wraparound, gallery controls, input alternatives, readable fallback.
13. **Regression:** `mvn verify` — all HTTP, Java validation, and browser interaction checks in one successful run.

Completion requires:

- [ ] Every retained requirement has its acceptance criteria implemented and evidenced.
- [ ] The full verification command exits 0 and preserves the reports mapped above.
- [ ] Source/assets and browser interaction checks satisfy the no-CSS constraint.
- [ ] Open scope/storage decisions have been recorded; no unresolved question changes required behavior.
- [ ] Every proposed verification has been exercised against the application before marking this PRD Ralph-ready.

### PRD audit notes

The document audit checks structure, fields, dependencies, and completion traceability. A semantic review also needs to check requested page/menu content, accurate source attribution, the explicitly provisional guide view, the unresolved storage decision, and future implementation coverage. No application tests are added or run as part of this document-only change.

The two structural warnings for REQ-007 and REQ-008 were reviewed: those requirements group the specified content of a single homepage or lake page. Their acceptance criteria enumerate independently observable content and gallery cases. They remain grouped by destination for readability; the unresolved guide-view/storage decisions and absent application verification still prevent a Ralph-ready designation.
