package fishing;

import java.util.*;
import java.util.stream.Collectors;
import static fishing.Html.*;
import static fishing.MerchPages.hidden;

/** One photo and one short story per entry, with explicit demo labeling. */
final class TestimonialsPage {
    static String figures(SiteData data) {
        return data.testimonials().stream().filter(SiteData.Testimonial::published).map(t ->
            "<figure data-slide data-trip=\"" + t.id() + "\"><img src=\"" + t.imageUrl(false) + "\" alt=\"" + escape(t.placeholder() ? "Representative photograph for a demo testimonial layout" : "Trip photograph — " + t.title()) + "\" loading=\"lazy\">"
            + "<figcaption><span class=\"pill\">" + (t.placeholder() ? "DEMO PLACEHOLDER · NOT A CLIENT REVIEW" : "A MEMORY FROM THE WATER") + "</span><h2 class=\"testimonial-title\">" + escape(t.title())
            + "</h2><p class=\"testimonial-transcript\">" + escape(t.transcript()) + "</p>" + (t.placeholder() ? "<p class=\"trip-description\">A scrolling demo. Real client stories and photos will replace these entries.</p>" : "") + "</figcaption></figure>").collect(Collectors.joining());
    }
    static String editor(SiteData data, String csrf, Map<String, String> fields, Map<String, String> errors, boolean saved) {
        SiteData.Testimonial existing = data.testimonial(fields.getOrDefault("id", "")).orElse(null);
        Map<String, String> values = new HashMap<>();
        if (existing != null) {
            values.put("id", existing.id()); values.put("title", existing.title()); values.put("transcript", existing.transcript());
            if (existing.published()) values.put("published", "yes"); if (existing.placeholder()) values.put("placeholder", "yes");
        }
        if (!errors.isEmpty()) { values.remove("published"); values.remove("placeholder"); }
        values.putAll(fields);
        String form = "<section class=\"guide-editor-card\" id=\"testimonial-form\"><p class=\"eyebrow\">CLIENT TESTIMONIALS</p><h2>" + (existing == null ? "Add a memory." : "Edit this story.")
            + "</h2><p>Pair one photo with a short caption or transcript. Use client-approved photos and words for real testimonials.</p>" + GuidePages.errorSummary(errors)
            + "<form action=\"/guide/testimonials/save\" method=\"post\" enctype=\"multipart/form-data\">" + hidden("csrf", csrf) + hidden("id", values.getOrDefault("id", ""))
            + "<div class=\"form-grid\"><div class=\"field field-wide\"><label for=\"testimonial-title\">Client name or story title <span>Required · 80 characters</span></label><input id=\"testimonial-title\" name=\"title\" maxlength=\"80\" required value=\"" + escape(values.getOrDefault("title", "")) + "\"></div>"
            + "<div class=\"field field-wide\"><label for=\"testimonial-transcript\">Short caption / transcript <span>Required · 500 characters</span></label><textarea id=\"testimonial-transcript\" name=\"transcript\" rows=\"4\" maxlength=\"500\" required>" + escape(values.getOrDefault("transcript", "")) + "</textarea><p class=\"field-help\">A few sentences about the photo or the client’s experience.</p></div>"
            + "<div class=\"field field-wide\"><label for=\"testimonial-photo\">" + (existing == null ? "Trip photo <span>Required</span>" : "Replace photo <span>Optional</span>") + "</label>"
            + (existing == null ? "" : "<img class=\"guide-photo-preview\" src=\"" + existing.imageUrl(true) + "\" alt=\"" + escape(existing.title()) + "\">")
            + "<input type=\"file\" id=\"testimonial-photo\" name=\"photo\" accept=\"image/jpeg,image/png\"" + (existing == null ? " required" : "") + "><p class=\"field-help\">One JPEG or PNG · Up to 8 MB and 20 megapixels. Leave blank when editing to keep the current photo."
            + (!errors.isEmpty() ? " Select any new photo again before saving." : "") + "</p></div>"
            + "<div class=\"field field-wide guide-publish\"><label><input type=\"checkbox\" name=\"placeholder\" value=\"yes\"" + checked(values, "placeholder") + "> Label this as a demo placeholder</label><p class=\"field-help\">Keep the demo label until both the photo and story are from a real client trip.</p></div>"
            + "<div class=\"field field-wide guide-publish\"><label><input type=\"checkbox\" name=\"published\" value=\"yes\"" + checked(values, "published") + "> Show on Client Testimonials</label><p class=\"field-help\">Uncheck to hide an entry or save it as a draft.</p></div></div>"
            + "<div class=\"button-row\"><button class=\"button button-primary\" type=\"submit\">Save testimonial ↗</button>" + (existing == null ? "" : "<a class=\"text-link\" href=\"/guide/testimonials#testimonial-form\">Add another story ↗</a>") + "</div></form></section>";
        String cards = data.testimonials().stream().map(t -> "<article class=\"guide-merch-item\"><img src=\"" + t.imageUrl(true) + "\" alt=\"" + escape(t.title()) + "\"><div><p class=\"pill\">"
            + (t.published() ? "PUBLISHED" : "DRAFT · HIDDEN") + (t.placeholder() ? " · DEMO" : "") + "</p><h3>" + escape(t.title()) + "</h3><p class=\"testimonial-list-caption\">" + escape(t.transcript())
            + "</p><a class=\"text-link\" href=\"/guide/testimonials?id=" + t.id() + "#testimonial-form\">Edit story ↗</a></div></article>").collect(Collectors.joining());
        String collection = "<section class=\"guide-merch-collection\"><div class=\"section-heading\"><h2>Your stories.</h2><div class=\"button-row\"><a class=\"text-link\" href=\"/guide/testimonials#testimonial-form\">Add a story ↗</a><a class=\"text-link\" href=\"/testimonials\">View testimonials ↗</a></div></div>"
            + (cards.isEmpty() ? "<div class=\"guide-empty\"><p>Your client stories will appear here.</p></div>" : "<div class=\"guide-merch-list guide-testimonial-list\">" + cards + "</div>") + "</section>";
        return GuidePages.workspace("/guide/testimonials", "Client testimonials.", "Share the memories, one photo and a few words at a time. Edit the demo entries or add a new story.",
            existing != null || !errors.isEmpty() || data.testimonials().isEmpty() ? form + collection : collection + form, saved ? "Testimonial saved." : "");
    }
    private static String checked(Map<String, String> values, String key) { return values.getOrDefault(key, "").equals("yes") ? " checked" : ""; }
}
