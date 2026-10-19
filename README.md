# Tyson Rich Outdoors demo

The approved [Production Website PRD](docs/PRODUCTION-WEBSITE-PRD.md) and [production decision log](docs/PRODUCTION-DECISIONS.md) define the live website: TypeScript/Cloudflare, Google administrator access, Tyson-only slot approval, Stripe deposits, Resend email, Square/Printful merchandise and durable records. Tyson can choose each deposit deadline from **30 minutes to 3 days**. The client approved the PRD on October 18, 2026, completing the interview after 19 questions. Production implementation is underway in the separate [Workers application](production/README.md), starting with a local preview foundation. Public launch and live integrations remain gated by the PRD's setup/validation requirements.

The [Website Design PRD](docs/WEBSITE-DESIGN-PRD.md) preserves the demo's visual/content baseline. The earlier technical [PRD](docs/PRD.md) remains implementation history. The run instructions and behavior below describe the existing local Java demo.

A locally runnable implementation of [the PRD](docs/PRD.md), built with HTML, local CSS, Java 21, and plain JavaScript. The modern responsive design uses the supplied logo, “Cast. Hook. Remember.” brand message, local Geist typography, real lake photography, and a guided inquiry flow. No JavaScript framework, database, or application dependencies are required. The name, logo, phone, Texas destinations, and prices were supplied by the client; Tyson’s personal story is pending.

## Default services and destinations

- **Contact:** (903) 286-3878, supplied in the client’s logo.
- **Lakes:** Lake Athens, Purtis Creek, Cedar Creek, and Other East Texas Waters depending on the trip. The previous fictional lakes have been removed.
- **Half-day:** $300 for up to two anglers. Three anglers: $375. Four anglers: $500.
- **Full-day:** $650 for up to two anglers. Three anglers: $725. Four anglers: $850.
- **Electronics set-up:** $200 for a personal trip on the customer’s boat in the Athens, Texas area. Tyson comes aboard and tunes their electronics. Equipment details, meeting point, and appointment length are confirmed directly.

One extra angler costs $75; two extra anglers cost $200 total. These charges apply to fishing trips. Prices are calculated again by the Java server and included in the receipt and guide inbox. Exact trip hours, weather/cancellation terms, and payment arrangements await Tyson’s confirmation. Texas license and lake guidance links directly to TPWD; see [implementation notes](docs/IMPLEMENTATION.md).

## Booking, lake recommendations, and FAQs

The header has direct Home, Lakes, About, Client Testimonials, Book a Trip, Merch, and FAQ tabs, always visible with horizontal scrolling on narrow screens. `/book-a-trip` offers online inquiries or a call to (903) 286-3878. The homepage also includes Book online / Call buttons. Fishing and electronics inquiries require a phone number so Tyson can call back; the number is validated in the browser and by the server, preserved when correcting a form, and shown on the receipt and in the guide inbox. Lake recommendations retain an optional phone field. `/merch` shows published, unarchived items and a coming-soon message when none are available. Merchandise supports a cart and unpaid checkout as described below.

`/lakes/other-texas` accepts a lake recommendation and contact details without selecting a package, date, or price. The dropdown covers 41 East Texas waters, with an Other lake field for smaller or unlisted waters. Tyson reviews feasibility and uses the contact details to discuss next steps. Recommendations share the protected, bounded, in-memory inbox with trip inquiries. Nothing is messaged automatically.

Bass trips are offered throughout the year; rods, tackle, and artificial lures are provided. The message is “Learn a new approach or master a lake.” `/about/seasonal-trips` replaces the Crappie Fishing About card with family-focused **Crappie Fishing** and **White Bass / Hybrids** options. Crappie is spring-only on **Cedar Creek or Lake Athens**, using provided rods and live bait over brush piles, with limited instruction and no artificial lures. White Bass / Hybrids is a seasonal **Cedar Creek half-day trip**, currently **$300 for two anglers**, with the existing extra-angler tiers. Its separate `package.half-day.white-bass-hybrids.price` property allows a later rate change. Tyson confirms its seasonal dates, approach, and gear; those details have not been invented.

The booking lake list and lake requirements follow the selected experience, including without JavaScript on a direct trip link. The server rejects incompatible lake/type combinations. Purtis Creek and Other East Texas Waters offer bass trips, not Seasonal Trips. Exact spring dates await Tyson’s confirmation; the demo does not invent calendar boundaries. Bass is the default booking experience. Personal equipment can be requested in a booking dropdown with gear notes for Tyson to approve. The FAQ at `/faq` records the client’s license, equipment, snack/water, teaching, and seasonal answers. Texas rigs, wacky rigs, and deep crankbait fishing are examples of bass techniques, not a claim about current trends.

## Run on Windows

Clone the repository and open it in PowerShell:

```powershell
git clone https://github.com/Cooper2Rich/fishing-guide-website.git
Set-Location fishing-guide-website
```

From the repository folder:

```powershell
# First time only, if Java 21 and Maven are not already installed:
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup.ps1

# Compile and start; Maven is not needed to run the app:
powershell -NoProfile -ExecutionPolicy Bypass -File .\run.ps1
```

Open **http://127.0.0.1:8080**. Stop with **Ctrl+C**, or type **stop** and press **Enter** in the server terminal; this releases the port and clears the inbox. To choose another port, use `-Port 8081` after `run.ps1`.

The setup script downloads checksum-verified Eclipse Temurin JDK 21 and Apache Maven into ignored `.tools/`. It does not change system Java settings. Internet access is needed for initial tool and verification dependency downloads. The running website uses only local files and Java.

All application source, templates, styles, JavaScript, photographs, logo, font/license, editable content, photo provenance, Maven configuration, and setup/run scripts are stored in this repository. `.tools/`, `.build/`, `.data/`, `target/`, logs, and local environment files are ignored. The setup and run commands recreate downloaded tools and compiled output; no file from the original developer’s Downloads folder is needed. The app starts locally; pushing source does not deploy a public website.

## Guide workspace and inquiries

Open `/guide` and use the page’s sign-in form. Prototype credentials: username **guide**, password **lake-demo-only**. To override the password, set `$env:DEMO_GUIDE_PASSWORD` before starting. Sign-in creates a random session in an HttpOnly, SameSite=Strict cookie scoped to `/guide`. Sessions expire after eight hours, can be ended with **Sign out**, and clear on restart. The server is bound only to `127.0.0.1`; this is a local prototype access method. No browser authentication popup is required, and sign-in works without JavaScript.

Inquiries are held in memory, up to 500 entries. They disappear when the server stops or restarts. Each successful submission redirects to an unlisted receipt, so refreshing the receipt does not submit twice. Receipts expire on restart. Use fictional contact information for demonstrations. Nothing is emailed, charged, or confirmed automatically.

### Edit prices and merchandise

After signing in, use the **Inquiries**, **Trip prices**, **Testimonials**, **Merchandise**, and **Orders** workspace tabs:

- `/guide/prices`: edit half-day/full-day bass and crappie rates, the separate White Bass / Hybrids half-day rate, electronics set-up, and the two additional-angler tiers. Prices are whole USD amounts. Saved changes immediately feed public pages, policies, FAQs, booking summaries, and new inquiry totals. Previously accepted inquiries keep their original package prices.
- `/guide/merch`: add a name, USD price, description, and one to six JPEG/PNG photos. Add optional comma-separated colors and sizes (up to 20 of each, 40 characters per choice); the same price applies to every combination. Customers must select each offered option. Save a draft or select **Show this item on the public Merch page**. Existing photos remain unless their **Remove photo** checkbox is selected; new photos append after those kept. The first kept photo is the cover. Photos are validated by decoded format and dimensions. Limits: 8 MB per photo, 24 MB per upload, 20 megapixels, 8,000 pixels per side, and 100 items. No sample products have been added.
- **Archive** immediately hides an item from customers while retaining its details, options, and photos. **Restore as draft** returns it to the active collection without publishing it. **Delete** opens a separate confirmation page, then permanently removes the item record. Previous order snapshots remain readable. Unreferenced uploads are retained locally for recovery, but cannot be served through public or private photo routes.
- `/guide/orders`: review customer contact details, quantities, selected options, and original item prices. Mark follow-up status **New**, **Contacted**, **Completed**, or **Cancelled**. These are internal workflow labels; they do not collect payment or send customer messages. All `/guide` routes, including action endpoints, order records, and private images, require the guide login.
- `/guide/testimonials`: add or edit a client name/story title (80 characters), a short caption/transcript (500 characters), and exactly one JPEG/PNG photo. Leave the upload empty when editing to keep the existing photo. Save drafts or publish, and mark demo entries explicitly. Photos use the same 8 MB / 20 megapixel validation as merchandise. Saved entries survive restart. Two labeled demo entries use the existing real family and Lake Athens photos to demonstrate scrolling; they are not presented as client reviews or guided-trip photographs. Edit or hide them when authentic client content is supplied.

Guide edits survive restart in `.data/site.properties` and `.data/uploads/`; unpaid merchandise orders persist separately in `.data/orders.properties`. Existing one-photo merchandise records load without resetting their content or images. `run.ps1` fixes this folder next to the checkout; when running the JAR directly, `.data/` is relative to the working directory. `DEMO_DATA_DIR` overrides the location. **Back up the entire data folder** when moving the demo to another computer. Runtime settings, uploaded photos, and customer order/contact records are not pushed to Git. Replaced photos stay on disk for recovery, but are not served publicly. Draft/archived current private previews require the guide session; public image URLs work only for current published, unarchived items.

Settings use atomic file replacement and are published in memory after a successful write. Invalid forms leave existing settings unchanged. Guide edit forms require both the existing sign-in session and its CSRF token. Sign-ins and inquiries still clear on restart. `content.properties` contains fallback prices; saved guide prices override those defaults. A failed or corrupt settings-file load stops startup while preserving the file instead of silently resetting the guide’s edits.

### Customer cart and unpaid checkout

`/merch/item?id=…` offers all current photos, optional color/size selectors, and quantity. `/merch/cart` supports quantity changes and removal. A separate random HttpOnly, SameSite=Strict customer cookie identifies the cart; it grants no guide access. Carts expire after 24 hours and clear on restart, with limits of 20 different selections and 20 units per selection. The shop works without JavaScript; JavaScript adds keyboard-accessible photo switching and upload feedback.

`/merch/checkout` requires a name, email, callback phone, and acknowledgment that the order is unpaid and requires Tyson’s confirmation. Orders arrive only in the protected guide Orders tab. No card data, payment, shipping promise, automatic email, or automatic SMS is involved. The displayed amount is the **item subtotal in USD**; Tyson confirms any applicable taxes, delivery costs, availability, payment, and fulfillment directly before payment.

Java validates products, publication/archive state, quantities, and the exact offered options, and calculates prices from the current catalog. Deleted/hidden items or removed choices block checkout until the cart is corrected. If a cart or price changes after checkout is displayed, the customer must review the updated subtotal and submit again. Accepted orders keep immutable item/option/price snapshots; repeat submissions of the same checkout do not create duplicate orders. A receipt is restricted to the browser session that submitted it and expires with that session; private order records survive restart. Storage supports up to 2,000 orders. Cart, checkout, and guide changes require session CSRF tokens and local-origin forms.

## Verify

Prerequisites: JDK 21, Maven 3.9+, and installed Google Chrome. The Windows setup script supplies Java and Maven. The verification suite uses JUnit and Playwright only as test dependencies.

```powershell
.\verify.ps1
# Or with Java and Maven on PATH:
mvn verify
```

The default browser channel is `chrome`. Set `$env:DEMO_BROWSER_CHANNEL = 'msedge'` to use installed Edge, or set `$env:DEMO_BROWSER_EXECUTABLE` to an installed Chromium browser executable. Test execution does not install a browser. On another OS, install the same prerequisites and run `mvn verify`, then `java --add-modules jdk.httpserver -jar target/guide-demo-1.0.0.jar`.

Reports: `target/surefire-reports/`; process startup evidence: `target/startup-verification.log`; gallery screenshot: `target/screenshots/testimonials.png`. Tests cover direct routes, process startup/shutdown, inquiry validation and price tampering, protected access, retention, navigation input methods, gallery timers/controls/reduced motion, empty/single galleries, no-JavaScript behavior, responsive desktop/phone layouts, local font/style loading, and visual captures.

## Replace client placeholders

Edit `src/main/resources/content.properties` for identity, phone text, lake descriptions, requirements and official links, image assignments, testimonials, the three service base rates, additional-angler tiers, schedule text, equipment, policies, and the gallery interval in milliseconds. Prices come from this catalog for pages, validation, and receipts. Images live in `src/main/resources/assets/`; register approved replacements in the catalog using lowercase names with letters, numbers, and hyphens. Templates live in `src/main/resources/templates/`. Restart after edits.

The supplied phone number has clickable `tel:` links. The testimonial gallery contains two clearly labeled demo placeholders, and Tyson’s story is marked coming soon. The guide can replace or hide the placeholders and add real client stories. Historical automated navigation checks target the previous dropdown layout and need updating before a future verification run; no tests were added or run for the direct-tab update.

## Real photographs

The destination images are real photographs of Lake Athens (2012), Purtis Creek (2011), and Cedar Creek (2020). The Cedar Creek daytime drone photograph is licensed CC BY 2.0, permitting commercial reuse with attribution. The family fishing image was captured in 2017 and is offered by the Water Sports Foundation for promotional use. Its lake is unidentified; source context remains in the footer, with no note below the Other East Texas Waters card. These are not presented as Tyson’s client trips.

The generated images have been removed. Photographs are stored locally, and author/source/license links appear only in the expandable Photo credits footer. Cedar Creek uses Brent Eckley / Quickpics.net’s “11449-39,” with its original title, author, source, CC BY 2.0 link, and display-crop notice in the footer. `/photo-credits` shows the collection; `src/main/resources/photo-sources.json` records original URLs, rights information, dates, and checksums. [Design notes](docs/DESIGN.md) contain the source register. Approved client-trip photographs can replace these representative photographs later.

## Implementation

- `Catalog`: editable content and server-authoritative packages.
- `Inquiries`: validation and bounded in-memory storage.
- `GuideAccess`: password checking and bounded, expiring in-memory guide sessions.
- `GuidePages` and `GuideEdits`: authenticated price/merchandise forms, validation, and photo checks.
- `SiteData`: atomic local settings storage and merchandise records/photos.
- `MultipartForm`: bounded native HTML photo-upload parsing.
- `ShoppingCart` and `MerchPages`: separate customer sessions, server-priced cart, option selection, unpaid checkout, and private receipts.
- `MerchOrders` and `GuideOrdersPage`: atomic private order storage, price snapshots, and guide follow-up statuses.
- `GuideMerchPage`: multiple photos, colors/sizes, archive/restore, and confirmed deletion.
- `TestimonialsPage`: public one-photo stories and a login-protected photo/caption editor with explicit demo labels.
- `Pages` and HTML templates: document rendering with escaped visitor input.
- `BookingPage`: fishing and customer-boat electronics inquiry pages and pricing summaries.
- `TripRequirements`: Texas license and lake guidance with official TPWD links.
- `Photos`: consistent real-image rendering, attribution, and the source credits page.
- `Main`: loopback HTTP server, routes, inquiry handler, receipt access, and guide authentication.
- `assets/app.js`: native horizontal galleries, package selection, compatible lake lists, equipment fields, and live pricing summaries. Package cards update without clearing typed details. Reduced-motion settings suppress automatic playback and transitions. Navigation uses direct HTML links. With JavaScript disabled, links and gallery entries stay readable and booking still works.

This implementation retains REQ-004 with prototype guide access and uses volatile trip inquiry storage, as selected by the user on 2026-10-17. Unpaid merchandise orders persist locally, as selected on 2026-10-18. Hosting, production accounts, live calendars, payment collection, and customer messages remain future PRD work. No tests were added or run for the merchandise/cart update; the package build skips tests.

The Windows runner and Maven test process point Java's temporary Unix-domain sockets at the existing user profile directory. This avoids packaged desktop app redirection of Windows TEMP; Java removes these temporary socket files when they close.

Modern styling is in src/main/resources/assets/site.css. Generated image prompts, design decisions, and the Geist license are documented in [docs/DESIGN.md](docs/DESIGN.md). Desktop and phone captures are in 	arget/screenshots/redesign-*.png. The latest request supersedes the original CSS restriction.
