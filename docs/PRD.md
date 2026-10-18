# Product Requirements Document: Local fishing guide service website demo

- **Status:** Blocked
- **Source:** User conversation, “Plan fishing guide website” task, and current request
- **Last updated:** 2026-10-17

## Objective

Create a locally runnable demo website for a fishing guide service using HTML pages and Java server-side code, with no CSS. Visitors can review the guide’s trips and practical information, then submit a booking inquiry. The guide can review submitted inquiries through a simple protected guide view.

## Current state and evidence

The repository has no commits and contains no application files. The website plan in the source conversation calls for Home, Trips & Rates, About the Guide, FAQ, and Contact information, with a booking inquiry form. The user specified HTML and Java and explicitly excluded CSS. The user said custom domain setup is not needed now.

## Scope

- **Permitted repository changes:** Add the local demo application, its HTML pages, Java server code, minimal build/run instructions, and automated verification needed to demonstrate the requirements.
- **Preserved behavior:** None; the repository is currently empty.
- **External side effects:** None. The demo runs locally and does not publish, send messages, accept real payments, or connect to external services.

## Non-goals

- Registering or configuring a domain, hosting, or publishing the site.
- Processing payments or storing card details.
- Live trip availability, automatic booking confirmation, or calendar integration.
- Customer accounts, Clerk authentication, or a production guide dashboard.
- CSS, styling frameworks, JavaScript frameworks, or externally hosted assets.
- Supplying real guide identity, location, trip rates, contact information, or customer reviews. The demo uses clearly labeled sample content until the client supplies approved details.

## Requirements

### REQ-001 — Run the demo locally

- **Statement:** The repository provides a documented command that starts the Java web server locally and serves the website pages.
- **Rationale:** The user wants a functioning demo they can run while building the site.
- **Depends on:** None

#### Acceptance criteria

- [ ] Given a clean checkout with the documented Java prerequisites, when the documented start command is run, then the server starts on the documented local address and serves the home page with HTTP 200.
- [ ] Given the server is running, when it is stopped using the documented method, then the process exits without leaving a background server running.

#### Verification

- **Command:** `mvn test`
- **Pass condition:** The build and automated checks exit 0; a local HTTP smoke check confirms the home page responds with HTTP 200.
- **Evidence:** Build/test output and the smoke check’s requested URL, status code, and response title.

### REQ-002 — Present the guide’s service information

- **Statement:** The site provides Home, Trips & Rates, About the Guide, FAQ, and Contact pages with clearly labeled sample content for unknown client-specific details.
- **Rationale:** Visitors need to understand the service, trips, guide, and how to make contact.
- **Depends on:** REQ-001

#### Acceptance criteria

- [ ] Given the demo is running, when a visitor follows the site navigation, then each of the five pages loads successfully and has a page-specific heading.
- [ ] Given trip information is displayed, then it identifies sample trip type, target species, season, duration, group size, included equipment, and sample price as sample content.
- [ ] Given the About and Contact pages are displayed, then sample identity, location, and contact details are visibly labeled as placeholders.

#### Verification

- **Command:** `mvn test`
- **Pass condition:** Automated HTTP checks receive HTTP 200 for all five pages and confirm required page headings and sample-content labels.
- **Evidence:** Test output listing each checked route and required content assertion.

### REQ-003 — Collect booking inquiries

- **Statement:** Visitors can submit a booking inquiry through an HTML form handled by Java server code.
- **Rationale:** A booking inquiry is the first-version conversion path identified in the source plan.
- **Depends on:** REQ-001

#### Acceptance criteria

- [ ] Given a visitor provides a name, valid email address, preferred date, trip type, party size, and message, when the inquiry form is submitted, then the server validates it and displays a clear receipt acknowledging the inquiry without implying a confirmed booking.
- [ ] Given required values are missing or invalid, when the form is submitted, then the server returns an understandable validation message and does not show a success receipt.
- [ ] Given the application restarts, then inquiries submitted in demo mode are not represented as durable bookings; any storage behavior is documented and clearly identified as demo-only.

#### Verification

- **Command:** `mvn test`
- **Pass condition:** Automated tests cover one valid inquiry and missing/invalid required fields, with correct success and validation responses.
- **Evidence:** Test output showing the valid and invalid submission cases and their asserted responses.

### REQ-004 — Provide a guide-only inquiry view

- **Statement:** The demo provides a guide-only view for reviewing submitted inquiries, protected by a documented demo credential or local-only access control.
- **Rationale:** The earlier conversation identified guide login as a possible need; the demo should demonstrate inquiry review without production identity integration.
- **Depends on:** REQ-003

#### Acceptance criteria

- [ ] Given an unauthenticated visitor requests the guide inquiry view, then the server denies access or redirects to the guide login page.
- [ ] Given the guide supplies the documented demo credential, then the guide can see submitted inquiries and their status as unconfirmed.
- [ ] Given the guide view is used, then the UI clearly states that demo access control is not production authentication.

#### Verification

- **Command:** `mvn test`
- **Pass condition:** Automated checks confirm unauthenticated access is denied and valid demo authentication can view a submitted inquiry.
- **Evidence:** Test output for denied and allowed access cases.

### REQ-005 — Use HTML without CSS

- **Statement:** All user-facing pages are authored in HTML and the application contains no CSS styling.
- **Rationale:** The user explicitly requested a demo using HTML and Java with no CSS.
- **Depends on:** REQ-001

#### Acceptance criteria

- [ ] Given the built application is inspected, then all pages use semantic HTML and no page references a stylesheet or contains a `<style>` block or `style` attribute.
- [ ] Given a browser renders the pages without custom styling, then headings, navigation, links, form labels, and validation messages remain present and usable.

#### Verification

- **Command:** `mvn test`
- **Pass condition:** Automated checks fail if CSS files or CSS references/style attributes are present and verify labels and navigation links exist on rendered pages.
- **Evidence:** Test output for the no-CSS and HTML usability assertions.

## Constraints

- Use HTML for page markup and Java for server-side behavior.
- Do not add CSS files, inline CSS, `<style>` elements, or `style` attributes.
- The demo must operate locally without paid services, API credentials, or external accounts.
- Do not collect or store payment card information.
- Clearly distinguish inquiries from confirmed bookings.
- Treat sample guide, trip, price, contact, and login details as non-production placeholders.

## Dependencies and assumptions

- A Java Development Kit and Maven are available for local development and verification.
- The client’s real location, guide biography, trip types, rates, policies, photos, and contact details have not been supplied; clearly labeled placeholders satisfy the demo scope.
- The user’s phrase “Java” means Java server-side code, with HTML as the page markup.
- Inquiry data only needs demo-level persistence for the local prototype; production data storage is out of scope.

## Open questions

- **Blocked readiness decision:** The conversation does not establish whether the guide-only inquiry view is required in the first demo. The user mentioned guide login in a separate hosting question, but did not confirm it as a requirement for this local demo. Resolve before implementation; dropping or retaining REQ-004 changes scope.
- **Blocked readiness decision:** Persistence for inquiry submissions is not decided. REQ-003 presently leaves durability open, so implementation cannot determine whether inquiries should survive restarts.
- The exact sample location, trip names, and rates can remain visibly labeled placeholders and do not block this demo objective.

## Ralph completion contract

Run these commands from the repository root in order:

1. **REQ-001:** `mvn test`
2. **REQ-002:** `mvn test`
3. **REQ-003:** `mvn test`
4. **REQ-004:** `mvn test`
5. **REQ-005:** `mvn test`
6. **Regression:** `mvn verify`

Completion requires:

- [ ] Every requirement's pass condition is satisfied.
- [ ] Every completion command exits successfully and its required evidence is preserved.
- [ ] Preserved behavior and constraints remain satisfied.
- [ ] No unresolved question changes required behavior.

