package fishing;

import java.util.*;
import java.util.stream.Collectors;
import static fishing.Html.*;

/** Renders the public experience; HTTP, validation, and storage stay outside this module. */
public final class Pages {
    private final Catalog catalog;
    public Pages(Catalog catalog) { this.catalog = catalog; }
    private String text(String key) { return escape(catalog.text(key)); }
    private String lakeName(Catalog.Lake lake) { return lake.name().replace(" [Sample Lake]", ""); }

    public String page(String title, String path, String body) {
        return template("layout", Map.of("title", escape(title), "service", escape(catalog.text("service.name").replace(" [Demo]", "")),
            "area", text("service.area"), "phone", text("service.phone"), "phoneLink", text("service.phone-link"), "navigation", navigation(path), "body", body,
            "photoCredits", Photos.footer(catalog)));
    }
    public String navigation(String path) {
        StringBuilder nav = new StringBuilder("<nav id=\"primary-navigation\" class=\"site-nav\" aria-label=\"Main navigation\"><ul>");
        for (var entry : List.of(Map.entry("/", "Home"), Map.entry("/lakes", "Lakes"), Map.entry("/about", "About"),
            Map.entry("/testimonials", "Client Testimonials"), Map.entry("/book-a-trip", "Book a Trip"), Map.entry("/merch", "Merch"), Map.entry("/faq", "FAQ")))
            nav.append("<li>").append(navLink(entry.getKey(), entry.getValue(), path)).append("</li>");
        return nav.append("</ul></nav>").toString();
    }
    private String navLink(String href, String label, String path) {
        boolean active = href.equals(path) || (!href.equals("/") && path.startsWith(href + "/"));
        return "<a href=\"" + href + "\"" + (active ? " aria-current=\"" + (href.equals(path) ? "page" : "location") + "\"" : "") + ">" + escape(label) + "</a>";
    }

    private String lakeCards() {
        StringBuilder lakes = new StringBuilder();
        for (var lake : catalog.lakes()) {
            lakes.append("<article class=\"lake-card\"><a href=\"/lakes/").append(escape(lake.slug())).append("\"><div class=\"lake-card-image\">");
            if (!lake.images().isEmpty()) lakes.append(picture(catalog.picture(lake.images().getFirst()), 800));
            else lakes.append("<p>Lake photograph coming soon.</p>");
            lakes.append("</div><div class=\"lake-card-info\"><div><h3>").append(escape(lakeName(lake)))
                .append("</h3><p class=\"lake-subtitle\">").append(escape(catalog.text("lake." + lake.slug() + ".location"))).append("</p></div><span class=\"arrow-circle\" aria-hidden=\"true\">↗</span></div></a>")
                .append("<p class=\"lake-card-description\">").append(escape(lake.overview())).append("</p>");
            lakes.append("</article>");
        }
        return lakes.toString();
    }
    public String home() {
        var values = tripPrices();
        values.put("lakes", lakeCards());
        values.put("phone", text("service.phone")); values.put("phoneLink", text("service.phone-link"));
        var hero = catalog.picture("lake-sunrise");
        values.put("heroImage", Photos.image(hero).replace("loading=\"lazy\"", "fetchpriority=\"high\""));
        return template("home", values);
    }
    private HashMap<String, String> tripPrices() {
        var values = new HashMap<String, String>();
        values.put("halfDayPrice", catalog.tripPackage("half-day", "crappie").orElseThrow().price());
        values.put("fullDayPrice", catalog.tripPackage("full-day", "crappie").orElseThrow().price());
        values.put("electronicsPrice", catalog.tripPackage("electronics-setup", "electronics").orElseThrow().price());
        values.put("whiteBassPrice", catalog.tripPackage("half-day", "white-bass-hybrids").orElseThrow().price());
        values.put("extraOne", catalog.text("party.extra-one")); values.put("extraTwo", catalog.text("party.extra-two"));
        return values;
    }
    public String lakes() { return template("lakes", Map.of("lakes", lakeCards())); }
    public String about() { return template("about", Map.of("image", Photos.image(catalog.picture("lake-sunrise")))); }
    public String seasonal() {
        var values = tripPrices();
        values.put("familyImage", Photos.image(catalog.picture("family-fishing")));
        values.put("whiteBassPrice", catalog.tripPackage("half-day", "white-bass-hybrids").orElseThrow().price());
        return template("seasonal", values);
    }
    public String book() {
        var values = tripPrices();
        values.put("phone", text("service.phone")); values.put("phoneLink", text("service.phone-link"));
        return template("book", values);
    }
    public String faq() {
        var values = tripPrices();
        values.put("license", new TripRequirements(catalog).general());
        values.put("phone", text("service.phone")); values.put("phoneLink", text("service.phone-link"));
        return template("faq", values);
    }
    public String merch() {
        var products = catalog.data().published();
        if (products.isEmpty()) return template("merch", Map.of());
        String cards = products.stream().map(p -> "<article class=\"merch-card\"><img src=\"/merch-images/" + escape(p.image())
            + "\" alt=\"" + escape(p.name()) + "\" loading=\"lazy\"><div><h2>" + escape(p.name()) + "</h2><p class=\"merch-price\">"
            + p.price() + "</p><p>" + escape(p.description()) + "</p></div></article>").collect(Collectors.joining());
        return "<section class=\"page-heading container\"><p class=\"eyebrow\">TYSON RICH OUTDOORS</p><h1>Merch.</h1><p class=\"page-description\">Cast. Hook. Remember.</p></section>"
            + "<section class=\"container merch-grid\" aria-label=\"Merchandise\">" + cards + "</section>";
    }
    public String otherWaters(Map<String, String> fields, Map<String, String> errors) {
        return new LakeRecommendationPage(catalog).render(fields, errors);
    }
    private String picture(Catalog.Picture picture, int width) {
        return Photos.image(picture);
    }
    public String lake(Catalog.Lake lake) {
        if (lake.slug().equals("other-texas")) return otherWaters(Map.of(), Map.of());
        String figures = lake.images().stream().map(id -> {
            var image = catalog.picture(id);
            return "<figure data-slide data-lake=\"" + escape(lake.slug()) + "\">" + picture(image, 1200)
                + "<figcaption><p>" + escape(image.caption()) + "</p></figcaption></figure>";
        }).collect(Collectors.joining());
        return template("lake", Map.of("lake", escape(lakeName(lake)), "overview", escape(lake.overview()), "slug", escape(lake.slug()),
            "types", lake.types().stream().map(t -> link(Catalog.seasonal(t) ? "/about/seasonal-trips#" + t : "/about/" + t + "-fishing", Catalog.experienceLabel(t))).collect(Collectors.joining(" · ")),
            "tripDescription", escape(lake.slug().equals("purtis-creek") ? "Learn a new approach or master this lake on a bass fishing trip. Choose a half-day or full day, and tell Tyson what you have in mind."
                : lake.slug().equals("cedar-creek") ? "Choose a half-day or full-day bass or spring crappie trip. Seasonal White Bass / Hybrids half-day trips are also offered here. Bring the family and enjoy time catching fish together."
                : "Choose a half-day or full-day bass trip, or bring the family for spring crappie fishing. Tyson will help plan your time on Lake Athens."),
            "gallery", gallery(lakeName(lake) + " trip gallery", figures),
            "location", escape(catalog.text("lake." + lake.slug() + ".location")), "requirements", new TripRequirements(catalog).lake(lake)));
    }
    public String fishing(String type) {
        var values = new HashMap<String, String>();
        values.put("type", Catalog.typeLabel(type)); values.put("typeId", type);
        var photo = catalog.picture(type.equals("bass") ? "lake-open-water" : "lake-sunrise");
        values.put("image", Photos.image(photo));
        values.put("photoLabel", type.equals("bass") ? "CEDAR CREEK RESERVOIR · TEXAS" : "LAKE ATHENS · TEXAS");
        values.put("description", type.equals("crappie")
            ? "Springtime bites. Shared smiles. Bring the family for crappie fishing on Cedar Creek or Lake Athens."
            : "Learn a new approach or master a lake. Build confidence with a technique or get to know the water with Tyson.");
        values.put("approachTitle", type.equals("crappie") ? "Good company." : "Learn a new approach.");
        values.put("approachSubtitle", type.equals("crappie") ? "Great fish stories." : "Or master a lake.");
        values.put("expectations", type.equals("crappie")
            ? catalog.text("policy.crappie")
            : catalog.text("policy.bass"));
        values.put("lakes", lakeLinks(type));
        for (String key : List.of("equipment", "preparation", "license", "weather")) values.put(key, text("policy." + key));
        values.put("license", new TripRequirements(catalog).general(type));
        return template("fishing", values);
    }
    private String lakeLinks(String type) {
        return "<ul>" + catalog.lakesFor(type).stream().map(l -> "<li>" + link("/lakes/" + l.slug(), lakeName(l)) + "</li>").collect(Collectors.joining()) + "</ul>";
    }
    public String origin() {
        var photo = catalog.picture("lake-sunrise");
        return template("origin", Map.of("guide", escape(catalog.text("guide.name").replace(" [Placeholder]", "")), "origin", text("guide.origin"),
            "image", Photos.image(photo)));
    }
    public String testimonials() {
        String figures = catalog.trips().stream().map(trip -> {
            var image = catalog.picture(trip.image());
            String lake = catalog.lake(trip.lake()).map(this::lakeName).orElse("Texas waters");
            return "<figure data-slide data-trip=\"" + escape(trip.id()) + "\">" + picture(image, 900)
                + "<figcaption><span class=\"pill\">A DAY ON THE WATER</span>"
                + "<blockquote><p>“" + escape(trip.quote().replace("Sample review: ", "")) + "”</p></blockquote>"
                + "<div class=\"trip-attribution\"><span class=\"client-avatar\" aria-label=\"Client photo placeholder\">"
                + escape(trip.client().isBlank() ? "?" : trip.client().substring(0, 1)) + "</span><div><h3>" + escape(trip.client())
                + "</h3><p>" + escape(lake) + " · " + Catalog.typeLabel(trip.type()) + " Fishing</p></div></div>"
                + "<p class=\"trip-description\">" + escape(trip.description()) + "</p>"
                + "</figcaption></figure>";
        }).collect(Collectors.joining());
        return template("testimonials", Map.of("gallery", figures.isEmpty()
            ? "<div class=\"guide-empty\" data-gallery-empty><p class=\"eyebrow\">STORIES TO COME</p><h2>Real stories. Coming soon.</h2><p>Client testimonials and trip photographs will be added when supplied.</p></div>"
            : gallery("Client trip stories", figures)));
    }
    public String gallery(String label, String figures) {
        if (figures.isEmpty()) return "<p class=\"gallery-empty\" data-gallery-empty>Photo gallery placeholder — no entries supplied yet. Approved photos and captions will appear here.</p>";
        return "<section data-gallery data-interval=\"" + text("gallery.interval") + "\" aria-label=\"" + escape(label) + "\">"
            + "<div data-gallery-viewport tabindex=\"0\" aria-label=\"" + escape(label) + " slides\"><div data-gallery-source>" + figures + "</div></div>"
            + "<div data-gallery-controls hidden><div class=\"gallery-status-group\"><p data-gallery-status role=\"status\" aria-live=\"off\"></p>"
            + "<p data-playback-status></p></div><div class=\"gallery-buttons\"><button type=\"button\" data-previous aria-label=\"Previous\">←</button>"
            + "<button type=\"button\" data-next aria-label=\"Next\">→</button><button type=\"button\" data-playback aria-pressed=\"false\">Pause</button></div></div></section>";
    }

    public String booking(String duration, Map<String, String> fields, Map<String, String> errors) {
        return new BookingPage(catalog).render(duration, fields, errors);
    }
    public String receipt(Inquiries.Inquiry inquiry) {
        boolean recommendation = inquiry.request() instanceof Inquiries.LakeRequest;
        return "<section class=\"receipt-panel\"><span class=\"receipt-success\" aria-hidden=\"true\">✓</span><p class=\"eyebrow\">A GOOD DAY STARTS HERE</p>"
            + "<h1>" + (recommendation ? "Lake recommendation received" : "Demo inquiry received") + "</h1><p><strong>"
            + (recommendation ? "Tyson will review your lake and determine whether a trip is possible. He can use the contact details below to discuss it with you."
                : "This is an unconfirmed request. Availability and the trip require guide confirmation.") + "</strong></p>"
            + "<p>No customer message has been sent. No payment has been collected.</p>" + inquiryDetails(inquiry)
            + (inquiry.request() instanceof Inquiries.TripRequest request && request.tripPackage().fishing() ? "<div class=\"receipt-requirements\"><h2>Before your trip</h2>"
                + catalog.lake(request.lake()).map(lake -> new TripRequirements(catalog).lake(lake)).orElseGet(() -> new TripRequirements(catalog).general(request.tripPackage().type())) + "</div>" : "")
            + "<p>Your receipt is available at this private, unlisted demo link until the server restarts.</p>"
            + "<a class=\"button button-primary\" href=\"/\">Return to Home ↗</a></section>";
    }
    private String inquiryDetails(Inquiries.Inquiry inquiry) {
        String details = switch (inquiry.request()) {
            case Inquiries.LakeRequest request -> "<dt>Request type</dt><dd>Lake recommendation · Awaiting Tyson’s review</dd>"
                + "<dt>Requested lake</dt><dd>" + escape(request.lake())
                + "</dd><dt>Next step</dt><dd>Tyson determines whether a trip can work and contacts the requester. No package, date, or rate has been agreed.</dd>";
            case Inquiries.TripRequest request -> tripDetails(request);
        };
        return "<dl class=\"inquiry-details\"><dt>Inquiry reference</dt><dd>" + escape(inquiry.id()) + "</dd><dt>Status</dt><dd>Unconfirmed request</dd>" + details
            + "<dt>Name</dt><dd>" + escape(inquiry.name()) + "</dd><dt>Email</dt><dd>" + escape(inquiry.email())
            + "</dd><dt>Phone</dt><dd>" + escape(inquiry.phone().isEmpty() ? "Not supplied — use email" : inquiry.phone())
            + "</dd><dt>Trip notes</dt><dd>"
            + escape(inquiry.notes().isEmpty() ? "None" : inquiry.notes()) + "</dd><dt>Received</dt><dd>" + inquiry.created() + "</dd></dl>";
    }
    private String tripDetails(Inquiries.TripRequest request) {
        String lake = request.lake().isEmpty() ? "No preference" : catalog.lake(request.lake()).map(this::lakeName).orElse("Unknown lake");
        var trip = request.tripPackage();
        return "<dt>Package</dt><dd>" + escape(trip.label()) + "</dd><dt>Base rate</dt><dd>" + trip.price() + "</dd>"
            + (trip.fishing() ? "<dt>Additional anglers</dt><dd>$" + trip.extraDollars(request.partySize()) + " USD</dd>" : "")
            + "<dt>Trip total</dt><dd>$" + request.totalDollars() + " USD</dd><dt>Schedule</dt><dd>" + escape(trip.hours())
            + "</dd><dt>Preferred date</dt><dd>" + request.date() + "</dd>"
            + (trip.fishing() ? "<dt>Number of anglers</dt><dd>" + request.partySize() + "</dd><dt>Fishing equipment</dt><dd>"
                + (request.equipment().equals("personal") ? "Personal equipment requested — Tyson must approve. " + escape(request.equipmentNotes())
                    : trip.type().equals("white-bass-hybrids") ? "Trip equipment to be confirmed with Tyson." : "Use the provided gear.") + "</dd>"
                : "<dt>Service area</dt><dd>Your boat · Athens, Texas area</dd>")
            + "<dt>Preferred lake / location</dt><dd>" + escape(!trip.fishing() && request.lake().equals("other-texas") ? "Other Athens-area meeting point" : lake) + "</dd>"
            + (Catalog.seasonal(trip.type()) ? "<dt>Season &amp; waters</dt><dd>" + escape(catalog.text("experience." + trip.type() + ".note")) + "</dd>" : "");
    }
    public String guideLogin(String username, boolean invalid) {
        return template("guide-login", Map.of("username", escape(username),
            "error", invalid ? "<p class=\"guide-login-error\" role=\"alert\" id=\"guide-login-error\">That username or password isn’t correct. Please try again.</p>" : "",
            "passwordError", invalid ? " aria-invalid=\"true\" aria-describedby=\"guide-login-error\"" : ""));
    }
    public String guide(List<Inquiries.Inquiry> inquiries) {
        return "<section class=\"container guide-inbox\"><div class=\"guide-toolbar\"><p class=\"eyebrow\">GUIDE WORKSPACE</p>"
            + "<form action=\"/guide/logout\" method=\"post\"><button class=\"button button-secondary\" type=\"submit\">Sign out</button></form></div>" + GuidePages.tabs("/guide") + "<h1>Guide inquiry inbox</h1>"
            + "<p>Review incoming trip requests. All inquiries are unconfirmed and clear when the demo restarts.</p>"
            + "<p>" + inquiries.size() + (inquiries.size() == 1 ? " inquiry" : " inquiries") + "</p>"
            + (inquiries.isEmpty() ? "<div class=\"guide-empty\"><span class=\"eyebrow\">READY FOR YOUR NEXT DAY OUT</span><h2>No inquiries yet.</h2><p>New trip requests will appear here.</p>"
            + "<a class=\"button button-primary\" href=\"/book-a-trip/half-day\">Create a demo inquiry <span aria-hidden=\"true\">↗</span></a></div>"
            : inquiries.stream().map(i -> "<article><h2>" + escape(i.name()) + " — " + escape(i.request().label()) + "</h2>" + inquiryDetails(i) + "</article>").collect(Collectors.joining()))
            + "</section>";
    }
}
