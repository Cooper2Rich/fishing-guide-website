package fishing;

import java.math.BigDecimal;
import java.util.*;
import java.util.stream.Collectors;
import static fishing.Html.*;

/** Guide forms share the existing login and the public site’s visual language. */
final class GuidePages {
    private final Catalog catalog;
    GuidePages(Catalog catalog) { this.catalog = catalog; }
    static String tabs(String active) {
        StringBuilder nav = new StringBuilder("<nav class=\"guide-tabs\" aria-label=\"Guide workspace\">");
        for (var entry : List.of(Map.entry("/guide", "Inquiries"), Map.entry("/guide/prices", "Trip prices"), Map.entry("/guide/merch", "Merchandise")))
            nav.append("<a href=\"").append(entry.getKey()).append("\"").append(entry.getKey().equals(active) ? " aria-current=\"page\"" : "").append(">").append(entry.getValue()).append("</a>");
        return nav.append("</nav>").toString();
    }
    String prices(String csrf, Map<String, String> fields, Map<String, String> errors, boolean saved) {
        StringBuilder inputs = new StringBuilder();
        for (var field : SiteData.PRICE_FIELDS) {
            inputs.append("<div class=\"field\"><label for=\"price-").append(field.key()).append("\">").append(field.label()).append(" <span>USD</span></label>")
                .append("<input type=\"number\" inputmode=\"numeric\" id=\"price-").append(field.key()).append("\" name=\"").append(field.key())
                .append("\" min=\"").append(field.minimum()).append("\" max=\"100000\" step=\"1\" required value=\"")
                .append(escape(fields.getOrDefault(field.key(), catalog.text(field.key())))).append("\"").append(errorAttributes(field.key(), errors))
                .append("><p class=\"field-help\">").append(field.description()).append("</p></div>");
        }
        String body = "<div class=\"guide-editor-card\"><h2>Your current rates.</h2><p>Set prices in whole US dollars. Changes apply to new inquiries; existing inquiry receipts keep their original totals.</p>"
            + errorSummary(errors) + "<form action=\"/guide/prices\" method=\"post\"><input type=\"hidden\" name=\"csrf\" value=\"" + escape(csrf)
            + "\"><div class=\"form-grid\">" + inputs + "</div><div class=\"button-row\"><button class=\"button button-primary\" type=\"submit\">Save trip prices ↗</button>"
            + "<a class=\"text-link\" href=\"/book-a-trip\">View trip options ↗</a></div></form></div>";
        return workspace("/guide/prices", "Trip prices.", "Keep your rates up to date. Saved changes appear across the website and booking forms.", body, saved ? "Trip prices saved. Your new rates are now on the website." : "");
    }
    String merchandise(String csrf, Map<String, String> fields, Map<String, String> errors, boolean saved) {
        SiteData.Product existing = catalog.data().product(fields.getOrDefault("id", "")).orElse(null);
        Map<String, String> values = new HashMap<>();
        if (existing != null) {
            values.put("id", existing.id()); values.put("name", existing.name()); values.put("description", existing.description());
            values.put("price", BigDecimal.valueOf(existing.cents(), 2).toPlainString());
            if (existing.published()) values.put("published", "yes");
        }
        // A failed submission must retain an unchecked published box as well as typed fields.
        if (!errors.isEmpty()) values.remove("published");
        values.putAll(fields);
        String photo = existing == null ? "" : "<img class=\"guide-photo-preview\" src=\"/guide/images/" + escape(existing.image()) + "\" alt=\"" + escape(existing.name()) + "\">";
        String editor = "<section class=\"guide-editor-card\" id=\"merch-form\"><p class=\"eyebrow\">YOUR MERCHANDISE</p><h2>" + (existing == null ? "Add an item." : "Edit your item.")
            + "</h2><p>Upload a photo, set a price, and choose when it appears on your Merch page.</p>" + errorSummary(errors)
            + "<form action=\"/guide/merch/save\" method=\"post\" enctype=\"multipart/form-data\"><input type=\"hidden\" name=\"csrf\" value=\"" + escape(csrf)
            + "\"><input type=\"hidden\" name=\"id\" value=\"" + escape(values.getOrDefault("id", "")) + "\"><div class=\"form-grid\">"
            + "<div class=\"field\"><label for=\"merch-name\">Item name <span>Required</span></label><input id=\"merch-name\" name=\"name\" maxlength=\"80\" required value=\"" + escape(values.getOrDefault("name", "")) + "\"" + errorAttributes("name", errors) + "></div>"
            + "<div class=\"field\"><label for=\"merch-price\">Price <span>USD · Required</span></label><input type=\"number\" inputmode=\"decimal\" id=\"merch-price\" name=\"price\" min=\"0.01\" max=\"100000\" step=\"0.01\" required value=\"" + escape(values.getOrDefault("price", "")) + "\"" + errorAttributes("price", errors) + "></div>"
            + "<div class=\"field field-wide\"><label for=\"merch-description\">Description <span>Optional</span></label><textarea id=\"merch-description\" name=\"description\" rows=\"3\" maxlength=\"500\"" + errorAttributes("description", errors) + ">" + escape(values.getOrDefault("description", "")) + "</textarea></div>"
            + "<div class=\"field field-wide\"><label for=\"merch-photo\">" + (existing == null ? "Item photo <span>Required</span>" : "Replace photo <span>Optional</span>") + "</label>" + photo
            + "<input type=\"file\" id=\"merch-photo\" name=\"photo\" accept=\"image/jpeg,image/png\"" + (existing == null ? " required" : "") + errorAttributes("photo", errors)
            + "><p class=\"field-help\">JPEG or PNG · Up to 8 MB. Use a photo you own or have permission to use." + (!errors.isEmpty() ? " Select the photo again if you chose one before the error." : "") + "</p></div>"
            + "<div class=\"field field-wide guide-publish\"><label><input type=\"checkbox\" name=\"published\" value=\"yes\"" + (values.getOrDefault("published", "").equals("yes") ? " checked" : "")
            + "> Show this item on the public Merch page</label><p class=\"field-help\">Leave unchecked to save a draft or hide an item.</p></div></div>"
            + "<div class=\"button-row\"><button class=\"button button-primary\" type=\"submit\">" + (existing == null ? "Save merchandise" : "Save item changes")
            + " ↗</button>" + (existing == null ? "" : "<a class=\"text-link\" href=\"/guide/merch#merch-form\">Add another item ↗</a>") + "</div></form></section>";
        String items = catalog.data().products().stream().map(p -> "<article class=\"guide-merch-item\"><img src=\"/guide/images/" + escape(p.image()) + "\" alt=\"" + escape(p.name())
            + "\"><div><p class=\"pill\">" + (p.published() ? "ON YOUR WEBSITE" : "DRAFT · HIDDEN") + "</p><h3>" + escape(p.name()) + "</h3><p>" + p.price()
            + "</p><a class=\"text-link\" href=\"/guide/merch?id=" + p.id() + "#merch-form\">Edit item ↗</a></div></article>").collect(Collectors.joining());
        String collection = "<section class=\"guide-merch-collection\"><div class=\"section-heading\"><h2>Your items.</h2><a class=\"text-link\" href=\"/merch\">View Merch page ↗</a></div>"
            + (items.isEmpty() ? "<div class=\"guide-empty\"><h3>No merchandise yet.</h3><p>Your Merch page stays empty until you publish an item.</p></div>" : "<div class=\"guide-merch-list\">" + items + "</div>") + "</section>";
        return workspace("/guide/merch", "Merchandise.", "Your photos, your prices. Save drafts and publish when you’re ready.", editor + collection, saved ? "Merchandise saved." : "");
    }
    private String workspace(String active, String title, String description, String body, String message) {
        return template("guide-workspace", Map.of("tabs", tabs(active), "heading", escape(title), "description", escape(description), "content", body,
            "notice", message.isEmpty() ? "" : "<p class=\"guide-save-notice\" role=\"status\">✓ " + escape(message) + "</p>"));
    }
    private static String errorAttributes(String key, Map<String, String> errors) {
        return errors.containsKey(key) ? " aria-invalid=\"true\" aria-describedby=\"guide-error-" + escape(key) + "\"" : "";
    }
    private static String errorSummary(Map<String, String> errors) {
        if (errors.isEmpty()) return "";
        String items = errors.entrySet().stream().map(e -> "<li id=\"guide-error-" + escape(e.getKey()) + "\">" + escape(e.getValue()) + "</li>").collect(Collectors.joining());
        return "<section class=\"guide-errors\" role=\"alert\" id=\"guide-errors\" tabindex=\"-1\"><h3>Check your changes.</h3><ul>" + items + "</ul><p>Your changes have not been saved.</p></section>";
    }
}
