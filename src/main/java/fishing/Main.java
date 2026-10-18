package fishing;

import com.sun.net.httpserver.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;

/** One loopback server, explicit routes, zero application dependencies. */
public final class Main implements AutoCloseable {
    private final HttpServer server;
    private final ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor();
    private final Catalog catalog;
    private final Pages pages;
    private final Inquiries inquiries;
    private final GuideAccess guideAccess;
    private final GuidePages guidePages;
    private final GuideEdits guideEdits;
    private final MerchOrders merchOrders;
    private final ShoppingCart carts;
    private final MerchPages merchPages;
    private final AtomicBoolean closed = new AtomicBoolean();

    public Main(int port, Catalog catalog, String password) throws IOException {
        this.catalog = catalog; this.pages = new Pages(catalog); this.inquiries = new Inquiries(catalog); this.guideAccess = new GuideAccess(password);
        this.guidePages = new GuidePages(catalog); this.guideEdits = new GuideEdits(catalog.data());
        this.merchOrders = new MerchOrders(catalog.data().directory());
        this.carts = new ShoppingCart(catalog.data(), merchOrders); this.merchPages = new MerchPages(catalog);
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", port), 0);
        server.setExecutor(executor);
        server.createContext("/", this::handle);
    }
    public void start() { server.start(); }
    public int port() { return server.getAddress().getPort(); }
    public String address() { return "http://127.0.0.1:" + port(); }
    @Override public void close() {
        if (closed.compareAndSet(false, true)) { server.stop(0); executor.shutdownNow(); }
    }
    public static void main(String[] args) throws IOException {
        int port = args.length == 0 ? 8080 : Integer.parseInt(args[0]);
        String password = System.getenv().getOrDefault("DEMO_GUIDE_PASSWORD", "lake-demo-only");
        if (password.isBlank()) throw new IllegalArgumentException("DEMO_GUIDE_PASSWORD must not be blank.");
        String dataDirectory = System.getenv().getOrDefault("DEMO_DATA_DIR", System.getProperty("fishing.data.dir", ".data"));
        Main app = new Main(port, new Catalog(SiteData.open(Path.of(dataDirectory))), password);
        Runtime.getRuntime().addShutdownHook(new Thread(app::close));
        app.start();
        System.out.println("Fishing guide demo: " + app.address());
        System.out.println("Guide workspace: /guide (username: guide; default password: lake-demo-only unless DEMO_GUIDE_PASSWORD is set)");
        System.out.println("Trip prices, merchandise, and unpaid merchandise orders persist in: " + Path.of(dataDirectory).toAbsolutePath().normalize());
        System.out.println("Press Ctrl+C or type stop and Enter to stop. Inquiries clear on restart.");
        Thread.ofPlatform().daemon().name("demo-console").start(() -> {
            try {
                var input = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
                for (String line; (line = input.readLine()) != null;) {
                    if (line.trim().equalsIgnoreCase("stop")) {
                        app.close();
                        System.out.println("Demo stopped. Inquiries cleared.");
                        return;
                    }
                }
            } catch (IOException e) { System.err.println("Console input unavailable; use Ctrl+C to stop."); }
        });
    }

    private void handle(HttpExchange exchange) throws IOException {
        try (exchange) {
            headers(exchange);
            try {
                String host = exchange.getRequestHeaders().getFirst("Host");
                if (!Set.of("127.0.0.1:" + port(), "localhost:" + port()).contains(host == null ? "" : host)) {
                    error(exchange, 400, "Invalid local host", "Open this demo using its documented local address."); return;
                }
                String path = exchange.getRequestURI().getPath();
                String method = exchange.getRequestMethod();
                // One gate covers every current and future guide workspace route and private image.
                if ((path.equals("/guide") || path.startsWith("/guide/")) && !path.equals("/guide/login")
                    && !guideAccess.authorized(exchange.getRequestHeaders().getFirst("Cookie"))) {
                    redirect(exchange, "/guide/login"); return;
                }
                if (path.equals("/merch") || path.startsWith("/merch/")) { shop(exchange, path, method); return; }
                if (path.equals("/guide/merch/action") || path.equals("/guide/orders/status")) {
                    if (method.equals("POST")) guideAction(exchange, path);
                    else { exchange.getResponseHeaders().set("Allow", "POST"); error(exchange, 405, "Use the guide form", "Make changes from your guide workspace."); }
                    return;
                }
                if ((path.equals("/guide/prices") && method.equals("POST")) || path.equals("/guide/merch/save") || path.equals("/guide/testimonials/save")) {
                    if (method.equals("POST")) guideEdit(exchange, path);
                    else { exchange.getResponseHeaders().set("Allow", "POST"); error(exchange, 405, "Use the merchandise form", "Save items from the guide workspace."); }
                    return;
                }
                if (path.equals("/inquiries")) {
                    if (!method.equals("POST")) { exchange.getResponseHeaders().set("Allow", "POST"); error(exchange, 405, "Use the inquiry form", "Submit inquiries from a trip page."); }
                    else submit(exchange);
                    return;
                }
                if (path.equals("/guide/login") || path.equals("/guide/logout")) {
                    if (method.equals("POST")) { guideForm(exchange, path); return; }
                    if (path.equals("/guide/logout")) {
                        exchange.getResponseHeaders().set("Allow", "POST"); error(exchange, 405, "Use the sign out button", "Sign out from the guide inbox."); return;
                    }
                }
                if (!method.equals("GET") && !method.equals("HEAD")) {
                    exchange.getResponseHeaders().set("Allow", "GET, HEAD"); error(exchange, 405, "Method not allowed", "Use the links to explore this demo."); return;
                }
                if (path.startsWith("/assets/")) { asset(exchange, path); return; }
                if (path.startsWith("/merch-images/") || path.startsWith("/guide/images/") || path.startsWith("/testimonial-images/") || path.startsWith("/guide/testimonial-images/")) { merchandiseImage(exchange, path); return; }
                Map<String, String> query = parameters(exchange.getRequestURI().getRawQuery());
                if (path.equals("/guide/orders")) {
                    html(exchange, 200, "Merchandise orders", path, GuideOrdersPage.render(merchOrders.all(), guideAccess.csrf(exchange.getRequestHeaders().getFirst("Cookie")), query.containsKey("saved"))); return;
                }
                if (path.equals("/guide/merch/delete")) {
                    var product = catalog.data().product(query.getOrDefault("id", ""));
                    if (product.isEmpty()) error(exchange, 404, "Item not found", "Choose an item from Merchandise in the guide workspace.");
                    else html(exchange, 200, "Delete merchandise", "/guide/merch", GuideMerchPage.delete(product.get(), guideAccess.csrf(exchange.getRequestHeaders().getFirst("Cookie"))));
                    return;
                }
                if (path.equals("/guide/prices") || path.equals("/guide/merch") || path.equals("/guide/testimonials")) {
                    String cookies = exchange.getRequestHeaders().getFirst("Cookie");
                    if (!guideAccess.authorized(cookies)) { redirect(exchange, "/guide/login"); return; }
                    if (path.equals("/guide/merch") && query.containsKey("id") && catalog.data().product(query.get("id")).isEmpty()) {
                        error(exchange, 404, "Item not found", "Open Merchandise in the guide workspace to choose an item."); return;
                    }
                    if (path.equals("/guide/testimonials") && query.containsKey("id") && catalog.data().testimonial(query.get("id")).isEmpty()) {
                        error(exchange, 404, "Testimonial not found", "Choose a story from Testimonials in the guide workspace."); return;
                    }
                    html(exchange, 200, "Guide workspace", path, guideEditor(path, guideAccess.csrf(cookies), Map.of("id", query.getOrDefault("id", "")), Map.of(), query.containsKey("saved"))); return;
                }
                if (path.equals("/")) { html(exchange, 200, "Home", path, pages.home()); return; }
                if (path.equals("/lakes")) { html(exchange, 200, "East Texas Lakes", path, pages.lakes()); return; }
                if (path.equals("/about")) { html(exchange, 200, "About Tyson Rich Outdoors", path, pages.about()); return; }
                if (path.equals("/about/seasonal-trips")) { html(exchange, 200, "Seasonal Trips", path, pages.seasonal()); return; }
                if (path.equals("/book-a-trip")) { html(exchange, 200, "Book a Trip", path, pages.book()); return; }
                if (path.equals("/faq")) { html(exchange, 200, "Frequently Asked Questions", path, pages.faq()); return; }
                if (path.startsWith("/lakes/")) {
                    var lake = catalog.lake(path.substring(7));
                    if (lake.isPresent()) html(exchange, 200, lake.get().name(), path, pages.lake(lake.get()));
                    else error(exchange, 404, "Lake not found", "That lake is not offered in this demo. Choose a lake from the navigation.");
                    return;
                }
                if (path.equals("/about/crappie-fishing") || path.equals("/about/bass-fishing")) {
                    String type = path.contains("crappie") ? "crappie" : "bass";
                    html(exchange, 200, Catalog.typeLabel(type) + " Fishing", path, pages.fishing(type)); return;
                }
                if (path.equals("/about/guide-origin")) { html(exchange, 200, "Guide’s Origin", path, pages.origin()); return; }
                if (path.equals("/testimonials")) { html(exchange, 200, "Client Testimonials", path, pages.testimonials()); return; }
                if (path.equals("/photo-credits")) { html(exchange, 200, "Photo credits", path, Photos.page(catalog)); return; }
                if (Catalog.durations().stream().anyMatch(duration -> path.equals("/book-a-trip/" + duration))) {
                    String duration = path.substring("/book-a-trip/".length());
                    Map<String, String> safe = bookingSelection(duration, query);
                    html(exchange, 200, Catalog.durationLabel(duration) + " Trip", path, pages.booking(duration, safe, Map.of())); return;
                }
                if (path.equals("/inquiry-receipt")) {
                    var inquiry = inquiries.find(query.getOrDefault("id", ""));
                    if (inquiry.isPresent()) html(exchange, 200, "Inquiry receipt", path, pages.receipt(inquiry.get()));
                    else error(exchange, 404, "Receipt not found", "Receipts expire when this demo restarts. You can send a new inquiry from a trip page.");
                    return;
                }
                if (path.equals("/guide") || path.equals("/guide/login")) {
                    boolean signedIn = guideAccess.authorized(exchange.getRequestHeaders().getFirst("Cookie"));
                    if (path.equals("/guide/login")) {
                        if (signedIn) redirect(exchange, "/guide");
                        else html(exchange, 200, "Guide sign in", path, pages.guideLogin("guide", false));
                    } else if (!signedIn) redirect(exchange, "/guide/login");
                    else html(exchange, 200, "Guide inquiry inbox", path, pages.guide(inquiries.all()));
                    return;
                }
                error(exchange, 404, "Page not found", "Choose a destination from the navigation or return Home.");
            } catch (IllegalArgumentException e) { error(exchange, 400, "Invalid request", "Check your form fields or use the site navigation."); }
            catch (Exception e) {
                System.err.println("Request failed: " + e.getClass().getSimpleName() + ": " + e.getMessage());
                error(exchange, 500, "Unable to complete request", "Please try again from a trip page.");
            }
        }
    }

    private void guideForm(HttpExchange exchange, String path) throws IOException {
        String origin = exchange.getRequestHeaders().getFirst("Origin");
        if (origin != null && !Set.of(address(), "http://localhost:" + port()).contains(origin)) {
            error(exchange, 403, "Local form required", "Use the sign-in form on this local demo."); return;
        }
        String cookies = exchange.getRequestHeaders().getFirst("Cookie");
        if (path.equals("/guide/logout")) {
            exchange.getResponseHeaders().set("Set-Cookie", guideAccess.signOut(cookies));
            redirect(exchange, "/guide/login"); return;
        }
        String contentType = exchange.getRequestHeaders().getFirst("Content-Type");
        if (contentType == null || !contentType.split(";", 2)[0].trim().equalsIgnoreCase("application/x-www-form-urlencoded")) {
            error(exchange, 415, "Use the sign-in form", "Enter your guide credentials using the form."); return;
        }
        byte[] body = exchange.getRequestBody().readNBytes(4097);
        if (body.length > 4096) { error(exchange, 413, "Sign-in form too large", "Use the guide sign-in form."); return; }
        Map<String, String> fields = parameters(new String(body, StandardCharsets.UTF_8));
        String username = fields.getOrDefault("username", "");
        String cookie = guideAccess.signIn(username, fields.getOrDefault("password", ""), cookies);
        if (cookie == null) html(exchange, 401, "Check your sign-in details", "/guide/login", pages.guideLogin(username, true));
        else {
            exchange.getResponseHeaders().set("Set-Cookie", cookie);
            redirect(exchange, "/guide");
        }
    }

    private void guideEdit(HttpExchange exchange, String path) throws IOException {
        String cookies = exchange.getRequestHeaders().getFirst("Cookie");
        if (!guideAccess.authorized(cookies)) { redirect(exchange, "/guide/login"); return; }
        String origin = exchange.getRequestHeaders().getFirst("Origin");
        if (origin != null && !Set.of(address(), "http://localhost:" + port()).contains(origin)) {
            error(exchange, 403, "Use the guide workspace", "Save your changes from this local website."); return;
        }
        boolean prices = path.equals("/guide/prices");
        boolean testimonials = path.equals("/guide/testimonials/save");
        String section = prices ? "/guide/prices" : testimonials ? "/guide/testimonials" : "/guide/merch";
        Map<String, String> fields = Map.of();
        try {
            List<byte[]> photos = List.of();
            String contentType = exchange.getRequestHeaders().getFirst("Content-Type");
            if (prices) {
                if (contentType == null || !contentType.split(";", 2)[0].trim().equalsIgnoreCase("application/x-www-form-urlencoded"))
                    throw new IllegalArgumentException("Use the trip price form.");
                byte[] body = exchange.getRequestBody().readNBytes(16385);
                if (body.length > 16384) throw new IllegalArgumentException("Price form is too large.");
                fields = parameters(new String(body, StandardCharsets.UTF_8));
            } else {
                var form = MultipartForm.read(contentType, exchange.getRequestBody());
                fields = form.fields(); photos = form.photos();
            }
            if (!guideAccess.validCsrf(cookies, fields.get("csrf"))) { error(exchange, 403, "Refresh the guide page", "Your form has expired. Reopen the guide workspace and try again."); return; }
            Map<String, String> errors = prices ? guideEdits.prices(fields) : testimonials ? guideEdits.testimonial(fields, photos) : guideEdits.merchandise(fields, photos);
            if (errors.isEmpty()) { redirect(exchange, section + "?saved=1"); return; }
            guideEditError(exchange, cookies, section, fields, errors, 422);
        } catch (IllegalArgumentException e) { guideEditError(exchange, cookies, section, fields, Map.of(prices ? "prices" : "photo", e.getMessage()), 422); }
        catch (IOException e) {
            System.err.println("Guide settings could not be saved: " + e.getMessage());
            guideEditError(exchange, cookies, section, fields, Map.of("storage", "Unable to save changes on this computer. Your previous settings are unchanged. Please try again."), 503);
        }
    }
    private String guideEditor(String path, String csrf, Map<String, String> fields, Map<String, String> errors, boolean saved) {
        return switch (path) {
            case "/guide/prices" -> guidePages.prices(csrf, fields, errors, saved);
            case "/guide/testimonials" -> TestimonialsPage.editor(catalog.data(), csrf, fields, errors, saved);
            default -> guidePages.merchandise(csrf, fields, errors, saved);
        };
    }
    private void guideEditError(HttpExchange exchange, String cookies, String path, Map<String, String> fields, Map<String, String> errors, int status) throws IOException {
        html(exchange, status, "Check your changes", path, guideEditor(path, guideAccess.csrf(cookies), fields, errors, false));
    }
    private void merchandiseImage(HttpExchange exchange, String path) throws IOException {
        boolean privateImage = path.startsWith("/guide/");
        boolean testimonial = path.contains("testimonial-images/");
        if (privateImage && !guideAccess.authorized(exchange.getRequestHeaders().getFirst("Cookie"))) { redirect(exchange, "/guide/login"); return; }
        String name = path.substring(path.lastIndexOf('/') + 1);
        boolean known = testimonial ? catalog.data().testimonialImage(name, !privateImage) : privateImage ? catalog.data().knownImage(name) : catalog.data().publicImage(name);
        if (!SiteData.imageName(name) || !known) {
            error(exchange, 404, "Photo not found", "Choose a current merchandise item."); return;
        }
        try {
            byte[] photo = catalog.data().image(name);
            exchange.getResponseHeaders().set("Content-Type", name.endsWith(".png") ? "image/png" : "image/jpeg");
            send(exchange, 200, photo);
        } catch (NoSuchFileException e) { error(exchange, 404, "Photo not found", "Ask the guide to update this item’s photo."); }
    }

    private void guideAction(HttpExchange exchange, String path) throws IOException {
        Map<String, String> fields = localForm(exchange);
        String cookies = exchange.getRequestHeaders().getFirst("Cookie");
        if (!guideAccess.validCsrf(cookies, fields.get("csrf"))) { error(exchange, 403, "Refresh the workspace", "Reopen the guide page before saving changes."); return; }
        try {
            if (path.equals("/guide/orders/status")) {
                merchOrders.status(fields.getOrDefault("id", ""), fields.getOrDefault("status", ""));
                redirect(exchange, "/guide/orders?saved=1#order-" + fields.get("id"));
            } else {
                String action = fields.getOrDefault("action", "");
                if (action.equals("delete") && !fields.getOrDefault("confirm", "").equals("yes")) {
                    error(exchange, 422, "Confirm deletion", "Review the item and select the confirmation box before deleting it."); return;
                }
                catalog.data().changeProduct(fields.getOrDefault("id", ""), action);
                redirect(exchange, "/guide/merch?saved=1");
            }
        } catch (IllegalArgumentException e) { error(exchange, 422, "Check your change", e.getMessage()); }
        catch (IOException e) { error(exchange, 503, "Unable to save", "Your previous records are unchanged. Please try again from the guide workspace."); }
    }

    private void shop(HttpExchange exchange, String path, String method) throws IOException {
        var visit = carts.visit(exchange.getRequestHeaders().getFirst("Cookie"));
        var session = visit.session();
        if (!visit.cookie().isEmpty()) exchange.getResponseHeaders().add("Set-Cookie", visit.cookie());
        if (method.equals("POST")) {
            if (!Set.of("/merch/cart/add", "/merch/cart/update", "/merch/checkout").contains(path)) {
                exchange.getResponseHeaders().set("Allow", "GET, HEAD"); error(exchange, 405, "Use the shop links", "Open merchandise to choose an item."); return;
            }
            Map<String, String> fields = localForm(exchange);
            if (!ShoppingCart.validCsrf(session, fields.get("csrf"))) { error(exchange, 403, "Reopen your cart", "Your shopping session expired. Return to Merch and open your cart to continue."); return; }
            if (path.equals("/merch/checkout")) {
                Map<String, String> errors = new LinkedHashMap<>(MerchOrders.contactErrors(fields));
                if (!fields.getOrDefault("acknowledge", "").equals("yes")) errors.put("acknowledge", "Confirm that this is an unpaid order requiring my confirmation.");
                if (errors.isEmpty()) try {
                    var order = carts.checkout(session, fields);
                    redirect(exchange, "/merch/receipt?id=" + order.id()); return;
                } catch (IllegalArgumentException e) { errors.put("cart", e.getMessage()); }
                catch (IOException e) { errors.put("storage", "Your order could not be saved. Your cart is still here; please try again or give me a call."); }
                html(exchange, errors.containsKey("storage") ? 503 : 422, "Review your order", path, merchPages.checkout(session, carts.quote(session), fields, errors)); return;
            }
            try {
                if (path.endsWith("/add")) carts.add(session, fields); else carts.update(session, fields);
                redirect(exchange, "/merch/cart?updated=1");
            } catch (IllegalArgumentException e) {
                var product = catalog.data().product(fields.getOrDefault("id", "")).filter(SiteData.Product::available);
                if (path.endsWith("/add") && product.isPresent()) html(exchange, 422, "Choose item options", "/merch/item", merchPages.product(product.get(), session, carts.quote(session).count(), fields, e.getMessage()));
                else html(exchange, 422, "Review your cart", "/merch/cart", merchPages.cart(session, carts.quote(session), "", e.getMessage()));
            }
            return;
        }
        if (!method.equals("GET") && !method.equals("HEAD")) {
            exchange.getResponseHeaders().set("Allow", "GET, HEAD, POST"); error(exchange, 405, "Use the shop forms", "Browse merchandise using the site links."); return;
        }
        Map<String, String> query = parameters(exchange.getRequestURI().getRawQuery());
        var quote = carts.quote(session);
        switch (path) {
            case "/merch" -> html(exchange, 200, "Merch", path, merchPages.browse(quote.count()));
            case "/merch/item" -> {
                var product = catalog.data().product(query.getOrDefault("id", "")).filter(SiteData.Product::available);
                if (product.isEmpty()) error(exchange, 404, "Item unavailable", "This item is no longer available. Browse the Merch page for current items.");
                else html(exchange, 200, product.get().name(), path, merchPages.product(product.get(), session, quote.count(), Map.of(), ""));
            }
            case "/merch/cart" -> html(exchange, 200, "Your cart", path, merchPages.cart(session, quote, query.containsKey("updated") ? "Cart updated." : "", ""));
            case "/merch/checkout" -> html(exchange, 200, "Checkout", path, merchPages.checkout(session, quote, Map.of(), Map.of()));
            case "/merch/receipt" -> {
                var order = carts.receipt(session, query.getOrDefault("id", ""));
                if (order.isEmpty()) error(exchange, 404, "Order receipt unavailable", "Receipts are available only in the browser session that placed the order. Give me a call with any questions.");
                else html(exchange, 200, "Order request received", path, merchPages.receipt(order.get(), quote.count()));
            }
            default -> error(exchange, 404, "Shop page not found", "Open Merch to browse the current collection.");
        }
    }
    private Map<String, String> localForm(HttpExchange exchange) throws IOException {
        String origin = exchange.getRequestHeaders().getFirst("Origin");
        if (origin != null && !Set.of(address(), "http://localhost:" + port()).contains(origin)) throw new IllegalArgumentException("Use a form on this local website.");
        String type = exchange.getRequestHeaders().getFirst("Content-Type");
        if (type == null || !type.split(";", 2)[0].trim().equalsIgnoreCase("application/x-www-form-urlencoded")) throw new IllegalArgumentException("Use the website’s form.");
        byte[] body = exchange.getRequestBody().readNBytes(16385);
        if (body.length > 16384) throw new IllegalArgumentException("Form is too large.");
        return parameters(new String(body, StandardCharsets.UTF_8));
    }

    private void redirect(HttpExchange exchange, String path) throws IOException {
        exchange.getResponseHeaders().set("Location", path);
        exchange.sendResponseHeaders(303, -1);
    }

    private Map<String, String> bookingSelection(String duration, Map<String, String> fields) {
        Map<String, String> safe = new HashMap<>(fields);
        String type = fields.getOrDefault("type", "bass");
        if (catalog.tripPackage(duration, type).isEmpty()) type = Catalog.typesFor(duration).getFirst();
        safe.put("type", type);
        final String chosen = type;
        if (catalog.lake(fields.getOrDefault("lake", "")).filter(l -> chosen.equals("electronics") || (!l.slug().equals("other-texas") && l.types().contains(chosen))).isEmpty()) safe.remove("lake");
        if (!safe.containsKey("lake") && catalog.lakesFor(type).size() == 1) safe.put("lake", catalog.lakesFor(type).getFirst().slug());
        return safe;
    }

    private void submit(HttpExchange exchange) throws IOException {
        String origin = exchange.getRequestHeaders().getFirst("Origin");
        if (origin != null && !Set.of(address(), "http://localhost:" + port()).contains(origin)) {
            error(exchange, 403, "Local form required", "Send inquiries using the form on this local demo."); return;
        }
        String contentType = exchange.getRequestHeaders().getFirst("Content-Type");
        if (contentType == null || !contentType.split(";", 2)[0].trim().equalsIgnoreCase("application/x-www-form-urlencoded")) {
            error(exchange, 415, "Unsupported form format", "Use the booking inquiry form."); return;
        }
        byte[] body = exchange.getRequestBody().readNBytes(16385);
        if (body.length > 16384) { error(exchange, 413, "Inquiry too large", "Keep notes within 2,000 characters."); return; }
        Map<String, String> fields = parameters(new String(body, StandardCharsets.UTF_8));
        var validation = inquiries.validate(fields);
        String duration = Catalog.durations().contains(fields.getOrDefault("duration", "")) ? fields.get("duration") : "half-day";
        if (!validation.errors().isEmpty()) {
            if (fields.getOrDefault("kind", "").equals("lake-recommendation")) {
                html(exchange, 422, "Check your lake request", "/lakes/other-texas", pages.otherWaters(fields, validation.errors())); return;
            }
            html(exchange, 422, "Check your inquiry", "/book-a-trip/" + duration,
                pages.booking(duration, bookingSelection(duration, fields), validation.errors())); return;
        }
        try {
            var inquiry = inquiries.accept(fields, validation);
            exchange.getResponseHeaders().set("Location", "/inquiry-receipt?id=" + inquiry.id());
            exchange.sendResponseHeaders(303, -1);
        } catch (IllegalStateException e) { error(exchange, 503, "Demo inbox is full", e.getMessage()); }
    }

    static Map<String, String> parameters(String input) {
        Map<String, String> result = new LinkedHashMap<>();
        if (input == null || input.isEmpty()) return result;
        if (input.length() > 16384) throw new IllegalArgumentException("Parameters too long");
        for (String item : input.split("&")) {
            String[] pair = item.split("=", 2);
            String key = URLDecoder.decode(pair[0], StandardCharsets.UTF_8);
            String decoded = URLDecoder.decode(pair.length > 1 ? pair[1] : "", StandardCharsets.UTF_8);
            String value = key.equals("password") ? decoded : decoded.trim();
            if (result.putIfAbsent(key, value) != null) throw new IllegalArgumentException("Duplicate field");
        }
        return result;
    }
    private void asset(HttpExchange exchange, String path) throws IOException {
        if (!path.matches("/assets/[a-z0-9-]+\\.(js|css|woff2|txt|svg|png|jpg|jpeg|webp|gif)")) { error(exchange, 404, "Asset not found", "Return Home."); return; }
        try (InputStream stream = Main.class.getResourceAsStream(path)) {
            if (stream == null) { error(exchange, 404, "Asset not found", "Return Home."); return; }
            byte[] body = stream.readAllBytes();
            String extension = path.substring(path.lastIndexOf('.') + 1);
            String mediaType = switch (extension) {
                case "js" -> "text/javascript; charset=utf-8";
                case "css" -> "text/css; charset=utf-8";
                case "woff2" -> "font/woff2";
                case "txt" -> "text/plain; charset=utf-8";
                case "svg" -> "image/svg+xml; charset=utf-8";
                case "jpg", "jpeg" -> "image/jpeg";
                default -> "image/" + extension;
            };
            exchange.getResponseHeaders().set("Content-Type", mediaType);
            send(exchange, 200, body);
        }
    }
    private void headers(HttpExchange exchange) {
        var headers = exchange.getResponseHeaders();
        headers.set("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'");
        headers.set("X-Content-Type-Options", "nosniff"); headers.set("Referrer-Policy", "strict-origin");
        headers.set("Cache-Control", "no-store");
    }
    private void error(HttpExchange exchange, int status, String title, String message) throws IOException {
        html(exchange, status, title, "", "<h1>" + Html.escape(title) + "</h1><p>" + Html.escape(message) + "</p><p><a href=\"/\">Return to Home</a></p>");
    }
    private void html(HttpExchange exchange, int status, String title, String path, String body) throws IOException {
        exchange.getResponseHeaders().set("Content-Type", "text/html; charset=utf-8");
        send(exchange, status, pages.page(title, path, body).getBytes(StandardCharsets.UTF_8));
    }
    private void send(HttpExchange exchange, int status, byte[] bytes) throws IOException {
        if (exchange.getRequestMethod().equals("HEAD")) {
            exchange.getResponseHeaders().set("Content-Length", Integer.toString(bytes.length)); exchange.sendResponseHeaders(status, -1);
        } else { exchange.sendResponseHeaders(status, bytes.length); exchange.getResponseBody().write(bytes); }
    }
}
