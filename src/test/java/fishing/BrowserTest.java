package fishing;

import com.microsoft.playwright.*;
import com.microsoft.playwright.options.*;
import org.junit.jupiter.api.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.time.LocalDate;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static com.microsoft.playwright.assertions.PlaywrightAssertions.assertThat;

class BrowserTest {
    private static Playwright playwright;
    private static Browser browser;
    private Main app;
    private BrowserContext context;
    private Page page;
    @BeforeAll static void browser() {
        playwright = Playwright.create();
        var options = new BrowserType.LaunchOptions().setHeadless(true);
        String executable = System.getenv("DEMO_BROWSER_EXECUTABLE");
        if (executable != null && !executable.isBlank()) options.setExecutablePath(Path.of(executable));
        else options.setChannel(System.getenv().getOrDefault("DEMO_BROWSER_CHANNEL", "chrome"));
        browser = playwright.chromium().launch(options);
    }
    @AfterAll static void closeBrowser() { if (browser != null) browser.close(); if (playwright != null) playwright.close(); }
    @BeforeEach void start() throws Exception {
        app = new Main(0, new Catalog(galleryFixture()), "test-secret"); app.start();
        context = browser.newContext(new Browser.NewContextOptions().setViewportSize(1440, 1000)); page = context.newPage();
    }
    @AfterEach void stop() { if (context != null) context.close(); if (app != null) app.close(); }
    /** Gallery examples are isolated in verification fixtures; the public site awaits real stories. */
    private Properties galleryFixture() throws IOException {
        Properties content = new Properties();
        try (var stream = getClass().getResourceAsStream("/content.properties")) { content.load(new InputStreamReader(stream, StandardCharsets.UTF_8)); }
        content.setProperty("testimonials", "trip-one,trip-two,trip-three");
        String[] ids = {"trip-one", "trip-two", "trip-three"};
        for (int i = 0; i < ids.length; i++) {
            String prefix = "testimonial." + ids[i] + ".";
            content.setProperty(prefix + "client", i == 1 ? "Sample Client B" : "Sample Client A");
            content.setProperty(prefix + "lake", i == 0 ? "lake-athens" : "purtis-creek");
            content.setProperty(prefix + "type", i == 1 ? "bass" : "crappie");
            content.setProperty(prefix + "image", i == 0 ? "lake-sunrise" : "lake-cove");
            content.setProperty(prefix + "description", i == 1 ? "Example full-day bass outing." : "Example crappie outing.");
            content.setProperty(prefix + "quote", "Example review used only by the gallery fixture.");
        }
        return content;
    }
    private void go(String path) { page.navigate(app.address() + path); }
    private void galleryReady() { assertThat(page.locator("[data-gallery-controls]")).isVisible(); }
    private void index(int value) { assertThat(page.locator("[data-gallery]")).hasAttribute("data-index", Integer.toString(value)); }
    private void finishInteraction() { page.locator("h1").click(); page.mouse().move(0, 0); }
    private void modernStyles(Page target) {
        assertThat(target.locator("link[rel=stylesheet]")).hasAttribute("href", "/assets/site.css");
        assertTrue((Boolean) target.locator("h1").evaluate("element => getComputedStyle(element).fontFamily.includes('Geist')"));
        assertTrue((Boolean) target.evaluate("() => document.documentElement.scrollWidth <= innerWidth + 1"), "No page overflow");
    }
    private void capture(Page target, String name, boolean fullPage) throws IOException {
        Files.createDirectories(Path.of("target/screenshots"));
        target.screenshot(new Page.ScreenshotOptions().setPath(Path.of("target/screenshots/" + name + ".png")).setFullPage(fullPage));
    }

    @Test void dropdownsSupportHoverPointerTransferKeyboardEscapeAndDirectLinks() {
        go("/");
        assertEquals(List.of("Home", "Lakes", "About", "Client Testimonials", "Book a Trip"),
            page.locator("nav > ul > li").evaluateAll("items => items.map(li => li.querySelector(':scope > a, :scope > button').textContent)"));
        var lakes = page.getByRole(AriaRole.BUTTON, new Page.GetByRoleOptions().setName("Lakes").setExact(true));
        lakes.hover(); assertThat(lakes).hasAttribute("aria-expanded", "true");
        page.locator("#menu-lakes a").first().hover(); assertThat(page.locator("#menu-lakes")).isVisible();
        page.mouse().move(0, 0); assertThat(page.locator("#menu-lakes")).isHidden();
        lakes.click(); assertThat(lakes).hasAttribute("aria-expanded", "true");
        lakes.click(); assertThat(lakes).hasAttribute("aria-expanded", "false");
        lakes.focus(); page.keyboard().press("ArrowDown"); assertThat(page.locator("#menu-lakes a").first()).isFocused();
        page.keyboard().press("Escape"); assertThat(lakes).isFocused(); assertThat(page.locator("#menu-lakes")).isHidden();
        var about = page.getByRole(AriaRole.BUTTON, new Page.GetByRoleOptions().setName("About").setExact(true));
        about.focus(); page.keyboard().press("Enter"); assertThat(about).hasAttribute("aria-expanded", "true");
        page.locator("#menu-about a").nth(1).click(); assertThat(page.locator("h1")).hasText("Bass Fishing");
        page.reload(); assertThat(page.locator("h1")).hasText("Bass Fishing");
        page.getByRole(AriaRole.LINK, new Page.GetByRoleOptions().setName("Client Testimonials").setExact(true)).click();
        assertThat(page.locator("h1")).hasText("Client Testimonials"); galleryReady(); modernStyles(page);
    }
    @Test void touchMenusAndGalleryControlsWorkOnNarrowScreens() {
        try (var touch = browser.newContext(new Browser.NewContextOptions().setHasTouch(true).setViewportSize(390, 844))) {
            var mobile = touch.newPage(); mobile.navigate(app.address() + "/");
            mobile.locator("[data-mobile-toggle]").tap();
            assertThat(mobile.locator("[data-mobile-toggle]")).hasAttribute("aria-expanded", "true");
            var button = mobile.getByRole(AriaRole.BUTTON, new Page.GetByRoleOptions().setName("Book a Trip").setExact(true));
            button.tap(); assertThat(button).hasAttribute("aria-expanded", "true");
            mobile.locator("#menu-booking a").first().tap(); assertThat(mobile.locator("h1")).hasText("Half-Day Trip");
            mobile.navigate(app.address() + "/testimonials"); assertThat(mobile.locator("[data-gallery-controls]")).isVisible();
            mobile.locator("[data-next]").tap(); assertThat(mobile.locator("[data-gallery]")).hasAttribute("data-index", "1");
            assertTrue(((Number) mobile.locator("[data-gallery-viewport]").evaluate("element => element.clientWidth")).intValue() <= 390);
            modernStyles(mobile);
        }
    }
    @Test void galleriesMoveHorizontallyKeepContentPairedWrapAndRespectPause() throws Exception {
        page.clock().install(); go("/testimonials"); galleryReady(); finishInteraction(); index(0);
        capture(page, "testimonials-before", false);
        page.clock().fastForward(5100); index(1);
        page.waitForFunction("() => document.querySelector('[data-gallery-viewport]').scrollLeft > 100");
        assertThat(page.locator("[data-trip=trip-two]")).containsText("Sample Client B");
        assertThat(page.locator("[data-trip=trip-two] img")).hasAttribute("src", "/assets/purtis-creek.jpg");
        assertThat(page.locator("[data-trip=trip-two]")).containsText("full-day bass outing");
        capture(page, "testimonials-after", false);
        page.clock().fastForward(5100); index(2); page.clock().fastForward(5100); index(0);
        page.locator("[data-previous]").click(); index(2); page.locator("[data-next]").click(); index(0);
        page.locator("[data-playback]").click(); assertThat(page.locator("[data-playback]")).hasText("Play");
        finishInteraction(); page.clock().fastForward(20000); index(0);
        page.locator("[data-gallery-viewport]").hover(); page.mouse().move(0, 0); page.clock().fastForward(10000); index(0);
        page.locator("[data-playback]").click(); finishInteraction(); page.clock().fastForward(5100); index(1);
        modernStyles(page); capture(page, "testimonials", true);
    }
    @Test void interactionPausesAndReducedMotionStartsWithPlaybackDisabled() {
        page.clock().install(); go("/testimonials"); galleryReady();
        page.locator("[data-gallery-viewport]").hover(); page.clock().fastForward(10000); index(0);
        page.mouse().move(0, 0); page.locator("[data-next]").focus(); page.clock().fastForward(10000); index(0);
        page.keyboard().press("Enter"); index(1); finishInteraction(); page.clock().fastForward(5100); index(2);
        try (var reduced = browser.newContext(new Browser.NewContextOptions().setReducedMotion(ReducedMotion.REDUCE))) {
            var quiet = reduced.newPage(); quiet.clock().install(); quiet.navigate(app.address() + "/testimonials");
            assertThat(quiet.locator("[data-playback]")).hasText("Play"); quiet.clock().fastForward(15000);
            assertThat(quiet.locator("[data-gallery]")).hasAttribute("data-index", "0");
            quiet.locator("[data-next]").click(); assertThat(quiet.locator("[data-gallery]")).hasAttribute("data-index", "1");
            assertEquals("auto", quiet.locator("html").evaluate("element => getComputedStyle(element).scrollBehavior"));
        }
    }
    @Test void javascriptDisabledLeavesEveryMenuDestinationAndGalleryEntryReadable() {
        try (var fallback = browser.newContext(new Browser.NewContextOptions().setJavaScriptEnabled(false))) {
            var plain = fallback.newPage(); plain.navigate(app.address() + "/testimonials");
            assertEquals(12, plain.locator("nav a").count());
            for (var link : plain.locator("nav a").all()) assertThat(link).isVisible();
            assertEquals(3, plain.locator("[data-slide]").count());
            for (var slide : plain.locator("[data-slide]").all()) assertThat(slide).isVisible();
            plain.navigate(app.address() + "/book-a-trip/full-day?type=bass");
            assertThat(plain.locator("#type")).hasValue("bass");
            plain.locator("#name").fill("Fallback Angler"); plain.locator("#email").fill("fallback@example.com");
            plain.locator("#phone").fill("(903) 555-0123");
            plain.locator("#date").fill(LocalDate.now().plusDays(10).toString()); plain.locator("button[type=submit]").click();
            assertThat(plain.locator("h1")).hasText("Demo inquiry received");
            assertThat(plain.locator("main")).containsText("Full-Day Bass Fishing");
        }
    }
    @Test void zeroOneAndMultipleGalleryEntriesWorkWithoutCrossLakeImages() throws Exception {
        go("/lakes/lake-athens"); assertEquals(1, page.locator("[data-lake=lake-athens]").count());
        assertEquals(0, page.locator("main img[src*=purtis-creek]").count());
        go("/lakes/purtis-creek"); assertEquals(0, page.locator("main img[src*=lake-athens]").count());
        Properties content = galleryFixture();
        content.setProperty("lake.lake-athens.images", ""); content.setProperty("lake.purtis-creek.images", "lake-cove"); content.setProperty("testimonials", "");
        try (Main fixture = new Main(0, new Catalog(content), "secret")) {
            fixture.start(); page.navigate(fixture.address() + "/lakes/lake-athens"); assertThat(page.locator("[data-gallery-empty]")).isVisible();
            page.navigate(fixture.address() + "/lakes/purtis-creek"); assertEquals(1, page.locator("[data-slide]").count());
            assertThat(page.locator("[data-gallery-controls]")).isHidden();
            page.navigate(fixture.address() + "/testimonials"); assertThat(page.locator("[data-gallery-empty]")).isVisible();
        }
        content.setProperty("testimonials", "trip-one"); content.setProperty("lake.lake-athens.images", "lake-sunrise,lake-sunrise");
        try (Main fixture = new Main(0, new Catalog(content), "secret")) {
            fixture.start(); page.navigate(fixture.address() + "/testimonials"); assertEquals(1, page.locator("[data-slide]").count());
            assertThat(page.locator("[data-gallery-controls]")).isHidden();
            page.navigate(fixture.address() + "/lakes/lake-athens"); galleryReady();
            assertEquals(2, page.locator("[data-lake=lake-athens]").count());
            assertEquals(0, page.locator("main img[src*=purtis-creek]").count());
        }
    }
    @Test void packageSelectionDurationChangesValidationReceiptAndGuideInboxWork() {
        go("/book-a-trip/half-day?type=bass&lake=purtis-creek");
        assertThat(page.locator("#type")).hasValue("bass"); assertThat(page.locator("#lake")).hasValue("purtis-creek");
        assertThat(page.locator("#package-summary")).containsText("$300");
        page.getByRole(AriaRole.LINK, new Page.GetByRoleOptions().setName("Compare Full-Day Trip options")).click();
        assertThat(page.locator("#package-summary")).containsText("$650"); assertThat(page.locator("#type")).hasValue("bass");
        page.locator("#name").fill("Browser Demo"); page.locator("#email").fill("browser@example.com");
        page.locator("#phone").fill("(903) 555-0123");
        page.locator("#type").selectOption("crappie");
        assertThat(page.locator("#package-summary")).containsText("$650"); assertThat(page.locator("#name")).hasValue("Browser Demo");
        assertThat(page.locator("[data-package=crappie]")).hasClass(java.util.regex.Pattern.compile(".*is-selected.*"));
        page.locator("#date").fill(LocalDate.now().plusDays(20).toString());
        page.locator("#partySize").fill("9"); page.locator("form").evaluate("form => form.noValidate = true");
        page.locator("button[type=submit]").click(); assertThat(page.locator("#error-partySize")).isVisible();
        assertThat(page.locator("#name")).hasValue("Browser Demo");
        page.locator("#partySize").fill("2"); page.locator("button[type=submit]").click();
        assertThat(page.locator("h1")).hasText("Demo inquiry received"); assertThat(page.locator("main")).containsText("Full-Day Crappie Fishing");
        try (var guide = browser.newContext()) {
            var inbox = guide.newPage(); inbox.navigate(app.address() + "/guide");
            inbox.locator("#guide-username").fill("guide"); inbox.locator("#guide-password").fill("test-secret");
            inbox.getByRole(AriaRole.BUTTON, new Page.GetByRoleOptions().setName("Sign in to workspace")).click();
            assertThat(inbox.locator("main")).containsText("Browser Demo"); assertThat(inbox.locator("main")).containsText("Unconfirmed request");
        }
        modernStyles(page);
    }
    @Test void packageCardsUpdateSummaryAndKeepTypedDetails() {
        go("/book-a-trip/half-day"); page.locator("#name").fill("Keep My Details");
        page.locator("[data-package-choice=bass]").click();
        assertThat(page.locator("#type")).hasValue("bass");
        assertThat(page.locator("#summary-price")).hasText("$300");
        assertThat(page.locator("[data-package-choice=bass]")).hasAttribute("aria-pressed", "true");
        assertThat(page.locator("#name")).hasValue("Keep My Details");
        assertTrue(page.url().contains("type=bass"));
        page.reload(); assertThat(page.locator("#type")).hasValue("bass"); assertThat(page.locator("#summary-price")).hasText("$300");
    }
    @Test void informationalPagesRemainReadableAndImagesHaveDescriptions() {
        List<String> failures = new ArrayList<>(); page.onPageError(failures::add); page.clock().install();
        for (String path : List.of("/", "/about/crappie-fishing", "/about/bass-fishing", "/about/guide-origin")) {
            go(path); String text = page.locator("main").innerText(); assertTrue(text.length() > 300);
            page.clock().fastForward(12000); assertEquals(text, page.locator("main").innerText()); modernStyles(page);
            assertEquals(true, page.locator("img").evaluateAll("images => images.every(image => image.alt.length > 0)"));
        }
        assertTrue(failures.isEmpty(), failures.toString());
    }
    @Test void desktopAndPhoneLayoutsAreStyledReadableAndFreeOfOverflow() throws Exception {
        go("/"); page.evaluate("() => document.fonts.ready");
        modernStyles(page); assertTrue(((Number) page.locator("h1").evaluate("element => parseFloat(getComputedStyle(element).fontSize)")).doubleValue() >= 48);
        assertEquals(true, page.locator(".hero-landscape img").evaluate("image => image.complete && image.naturalWidth > 1000"));
        capture(page, "redesign-desktop", false); capture(page, "redesign-home-full", true);
        go("/book-a-trip/half-day"); modernStyles(page);
        assertEquals("sticky", page.locator(".booking-sidebar").evaluate("element => getComputedStyle(element).position"));
        capture(page, "redesign-booking-desktop", true);
        try (var phone = browser.newContext(new Browser.NewContextOptions().setViewportSize(390, 844))) {
            var mobile = phone.newPage();
            for (String path : List.of("/", "/book-a-trip/half-day", "/testimonials", "/lakes/lake-athens")) {
                mobile.navigate(app.address() + path); modernStyles(mobile);
                capture(mobile, path.equals("/") ? "redesign-mobile" : "redesign-mobile-" + path.substring(path.lastIndexOf('/') + 1), path.equals("/") ? false : true);
            }
            assertEquals(0, mobile.locator("iframe").count());
        }
    }
}
