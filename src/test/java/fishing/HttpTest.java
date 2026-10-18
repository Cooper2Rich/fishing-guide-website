package fishing;

import org.junit.jupiter.api.*;
import java.io.*;
import java.net.*;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.time.LocalDate;
import java.util.*;
import java.util.stream.Collectors;
import static org.junit.jupiter.api.Assertions.*;

class HttpTest {
    private Main app;
    private final HttpClient client = HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NEVER).build();
    @BeforeEach void start() throws Exception { app = new Main(0, new Catalog(), "test-secret"); app.start(); }
    @AfterEach void stop() { app.close(); }
    private HttpResponse<String> get(String path) throws Exception {
        return client.send(HttpRequest.newBuilder(URI.create(app.address() + path)).GET().build(), HttpResponse.BodyHandlers.ofString());
    }
    private HttpResponse<String> guide(String password) throws Exception {
        var login = client.send(HttpRequest.newBuilder(URI.create(app.address() + "/guide/login"))
            .header("Content-Type", "application/x-www-form-urlencoded")
            .POST(HttpRequest.BodyPublishers.ofString("username=guide&password=" + URLEncoder.encode(password, StandardCharsets.UTF_8)))
            .build(), HttpResponse.BodyHandlers.ofString());
        if (login.statusCode() != 303) return login;
        String cookie = login.headers().firstValue("Set-Cookie").orElseThrow().split(";", 2)[0];
        return client.send(HttpRequest.newBuilder(URI.create(app.address() + "/guide")).header("Cookie", cookie).build(), HttpResponse.BodyHandlers.ofString());
    }
    private static Map<String, String> valid() {
        return new LinkedHashMap<>(Map.of("name", "Demo Angler", "email", "demo@example.com", "phone", "(903) 555-0123", "date", LocalDate.now().plusDays(7).toString(),
            "duration", "half-day", "type", "crappie", "partySize", "2", "lake", "lake-athens", "notes", "Sample outing"));
    }
    private HttpResponse<String> post(Map<String, String> fields) throws Exception {
        String body = fields.entrySet().stream().map(e -> URLEncoder.encode(e.getKey(), StandardCharsets.UTF_8) + "=" + URLEncoder.encode(e.getValue(), StandardCharsets.UTF_8)).collect(Collectors.joining("&"));
        return client.send(HttpRequest.newBuilder(URI.create(app.address() + "/inquiries"))
            .header("Content-Type", "application/x-www-form-urlencoded")
            .POST(HttpRequest.BodyPublishers.ofString(body)).build(), HttpResponse.BodyHandlers.ofString());
    }

    @Test void allPublicRoutesHaveDistinctHeadingsAndUnknownPagesReturn404() throws Exception {
        Map<String, String> routes = new LinkedHashMap<>();
        routes.put("/", "Good days start on the water.");
        routes.put("/lakes/lake-athens", "Lake Athens"); routes.put("/lakes/purtis-creek", "Purtis Creek");
        routes.put("/about/crappie-fishing", "Crappie Fishing"); routes.put("/about/bass-fishing", "Bass Fishing");
        routes.put("/about/guide-origin", "Guide’s Origin"); routes.put("/testimonials", "Client Testimonials");
        routes.put("/book-a-trip/half-day", "Half-Day Trip"); routes.put("/book-a-trip/full-day", "Full-Day Trip");
        for (var route : routes.entrySet()) {
            var response = get(route.getKey()); assertEquals(200, response.statusCode(), route.getKey());
            String heading = response.body().replaceAll("(?s).*?<h1[^>]*>(.*?)</h1>.*", "$1").replace("<br>", " ").replaceAll("<[^>]+>", "").trim(); assertEquals(route.getValue(), heading, route.getKey());
        }
        assertEquals(404, get("/lakes/unknown").statusCode()); assertEquals(404, get("/missing").statusCode());
        assertTrue(get("/lakes/unknown").body().contains("Return to Home"));
    }
    @Test void homeHasPlaceholderPhoneLinkedLakeImagesAndBookingChoices() throws Exception {
        String body = get("/").body();
        assertTrue(body.contains("Phone number awaiting client confirmation")); assertFalse(body.contains("tel:"));
        assertTrue(body.contains("/assets/lake-athens.jpg")); assertTrue(body.contains("/assets/purtis-creek.jpg"));
        assertTrue(body.contains("/book-a-trip/half-day")); assertTrue(body.contains("/book-a-trip/full-day"));
    }
    @Test void allPackagesDerivePricesAndCapacitiesFromCatalog() throws Exception {
        Catalog catalog = new Catalog();
        for (String duration : List.of("half-day", "full-day")) for (String type : List.of("crappie", "bass")) {
            var trip = catalog.tripPackage(duration, type).orElseThrow();
            var response = get("/book-a-trip/" + duration + "?type=" + type);
            assertTrue(response.body().contains(trip.price()));
            assertTrue(response.body().contains("value=\"" + type + "\" data-price=\"" + trip.dollars() + "\" data-capacity=\"" + trip.people() + "\" selected"));
            Map<String, String> fields = valid(); fields.put("duration", duration); fields.put("type", type);
            var submit = post(fields); assertEquals(303, submit.statusCode());
            String receipt = get(submit.headers().firstValue("Location").orElseThrow()).body();
            assertTrue(receipt.contains(trip.label())); assertTrue(receipt.contains(trip.price()));
        }
    }
    @Test void validInquiryUsesRedirectReceiptAndIsVisibleOnlyToGuide() throws Exception {
        var result = post(valid()); assertEquals(303, result.statusCode());
        String receiptPath = result.headers().firstValue("Location").orElseThrow();
        var receipt = get(receiptPath); assertEquals(200, receipt.statusCode());
        assertTrue(receipt.body().contains("Availability and the trip require guide confirmation"));
        assertTrue(receipt.body().contains("Demo Angler"));
        assertEquals("no-store", receipt.headers().firstValue("Cache-Control").orElseThrow());
        assertEquals(303, get("/guide").statusCode()); assertEquals(401, guide("wrong").statusCode());
        assertEquals(200, guide("test-secret").statusCode()); assertTrue(guide("test-secret").body().contains("Demo Angler"));
        assertEquals(404, get("/inquiry-receipt?id=unknown").statusCode());
    }
    @Test void requiredAndInvalidFieldsAreRejectedWithoutAcceptingData() throws Exception {
        for (String field : List.of("name", "email", "date", "duration", "type", "partySize")) {
            Map<String, String> fields = valid(); fields.remove(field);
            var result = post(fields); assertEquals(422, result.statusCode(), field);
            assertTrue(result.body().contains("id=\"error-" + field + "\""));
        }
        Map<String, String> invalid = Map.of("email", "not-an-email", "date", "2020-01-01", "duration", "week-long", "type", "shark",
            "partySize", "5", "lake", "unknown", "price", "1");
        for (var value : invalid.entrySet()) {
            Map<String, String> fields = valid(); fields.put(value.getKey(), value.getValue());
            var result = post(fields); assertEquals(422, result.statusCode(), value.getKey());
            assertTrue(result.body().contains("id=\"error-" + value.getKey() + "\""));
            assertTrue(result.body().contains("Demo Angler"));
        }
        for (String party : List.of("0", "-1", "1.5", "2147483648")) {
            Map<String, String> fields = valid(); fields.put("partySize", party); assertEquals(422, post(fields).statusCode());
        }
        assertTrue(guide("test-secret").body().contains("No inquiries yet"));
    }
    @Test void optionalFieldsAndTodayAreAcceptedButOversizedFieldsAreRejected() throws Exception {
        Map<String, String> fields = valid(); fields.remove("notes"); fields.remove("lake"); fields.put("date", LocalDate.now().toString());
        assertEquals(303, post(fields).statusCode());
        fields.put("notes", "x".repeat(2001)); assertEquals(422, post(fields).statusCode());
        fields.remove("notes"); fields.put("name", "x".repeat(101)); assertEquals(422, post(fields).statusCode());
    }
    @Test void hostileVisitorTextIsEscapedAndCannotBecomeTemplateContent() throws Exception {
        Map<String, String> fields = valid(); fields.put("name", "<script>alert(1)</script>"); fields.put("notes", "{{navigation}} <img src=x onerror=alert(1)>");
        var response = post(fields); assertEquals(303, response.statusCode());
        String receipt = get(response.headers().firstValue("Location").orElseThrow()).body();
        assertTrue(receipt.contains("&lt;script&gt;")); assertTrue(receipt.contains("{{navigation}} &lt;img"));
        assertFalse(receipt.contains("<script>alert"));
    }
    @Test void modernStylesFontsAndImagesAreLocalAndHaveCorrectMediaTypes() throws Exception {
        assertTrue(get("/").body().contains("href=\"/assets/site.css\""));
        assertEquals("text/css; charset=utf-8", get("/assets/site.css").headers().firstValue("Content-Type").orElseThrow());
        assertEquals("font/woff2", get("/assets/geist.woff2").headers().firstValue("Content-Type").orElseThrow());
        for (String asset : List.of("app.js", "site.css", "geist.woff2", "lake-athens.jpg", "purtis-creek.jpg")) assertEquals(200, get("/assets/" + asset).statusCode());
        assertTrue(get("/").headers().firstValue("Content-Security-Policy").orElseThrow().contains("style-src 'self'"));
        assertTrue(get("/assets/site.css").body().contains("prefers-reduced-motion:reduce"));
    }
    @Test void methodsMalformedParametersAndCrossOriginRequestsAreHandled() throws Exception {
        assertEquals(405, get("/inquiries").statusCode());
        assertEquals(400, get("/book-a-trip/half-day?type=bass&type=crappie").statusCode());
        assertEquals(404, get("/assets/nope.js").statusCode());
        var response = client.send(HttpRequest.newBuilder(URI.create(app.address() + "/inquiries")).header("Origin", "https://example.com")
            .header("Content-Type", "application/x-www-form-urlencoded").POST(HttpRequest.BodyPublishers.ofString("name=x")).build(), HttpResponse.BodyHandlers.ofString());
        assertEquals(403, response.statusCode());
    }
    @Test void restartClearsInboxAndShutdownReleasesPort() throws Exception {
        var receipt = post(valid()).headers().firstValue("Location").orElseThrow();
        int port = app.port(); app.close();
        try (ServerSocket socket = new ServerSocket()) { socket.setReuseAddress(true); socket.bind(new InetSocketAddress("127.0.0.1", port)); }
        app = new Main(port, new Catalog(), "test-secret"); app.start();
        assertEquals(404, get(receipt).statusCode()); assertTrue(guide("test-secret").body().contains("No inquiries yet"));
    }
    @Test void realJavaProcessStartsServesAndTerminates() throws Exception {
        int port;
        try (ServerSocket socket = new ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"))) { port = socket.getLocalPort(); }
        String javaCommand = Path.of(System.getProperty("java.home"), "bin", System.getProperty("os.name").startsWith("Windows") ? "java.exe" : "java").toString();
        Process process = new ProcessBuilder(javaCommand, "-Djdk.net.unixdomain.tmpdir=" + System.getProperty("user.home"), "--add-modules", "jdk.httpserver", "-cp", "target/classes", "fishing.Main", Integer.toString(port))
            .redirectErrorStream(true).redirectOutput(Path.of("target/startup-verification.log").toFile()).start();
        try (HttpClient startupClient = HttpClient.newHttpClient()) {
            boolean ready = false;
            for (int attempt = 0; attempt < 50; attempt++) {
                try { ready = startupClient.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/")).build(), HttpResponse.BodyHandlers.discarding()).statusCode() == 200; }
                catch (IOException ignored) { Thread.sleep(100); }
                if (ready) break;
            }
            assertTrue(ready, "Java process serves homepage");
        } finally {
            try { process.getOutputStream().write("stop\n".getBytes(StandardCharsets.UTF_8)); process.getOutputStream().flush(); }
            catch (IOException ignored) { /* Startup may have failed before reading stdin. */ }
            boolean terminated = process.waitFor(10, java.util.concurrent.TimeUnit.SECONDS);
            if (!terminated) { process.destroyForcibly(); process.waitFor(); }
            assertTrue(terminated, "Documented stop command terminates the Java process");
            assertEquals(0, process.exitValue(), "Clean process exit");
        }
        try (Main restarted = new Main(port, new Catalog(), "test-secret")) {
            restarted.start();
            assertEquals(200, client.send(HttpRequest.newBuilder(URI.create(restarted.address() + "/")).build(), HttpResponse.BodyHandlers.discarding()).statusCode());
        }
    }
}
