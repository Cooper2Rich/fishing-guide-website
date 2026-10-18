package fishing;

import java.util.*;
import java.util.stream.Collectors;
import static fishing.Html.*;

/** Guide forms share the existing login and the public site’s visual language. */
final class GuidePages {
    private final Catalog catalog;
    GuidePages(Catalog catalog) { this.catalog = catalog; }
    static String tabs(String active) {
        StringBuilder nav = new StringBuilder("<nav class=\"guide-tabs\" aria-label=\"Guide workspace\">");
        for (var entry : List.of(Map.entry("/guide", "Inquiries"), Map.entry("/guide/prices", "Trip prices"), Map.entry("/guide/testimonials", "Testimonials"), Map.entry("/guide/merch", "Merchandise"), Map.entry("/guide/orders", "Orders")))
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
        return GuideMerchPage.render(catalog, csrf, fields, errors, saved);
    }
    static String workspace(String active, String title, String description, String body, String message) {
        return template("guide-workspace", Map.of("tabs", tabs(active), "heading", escape(title), "description", escape(description), "content", body,
            "notice", message.isEmpty() ? "" : "<p class=\"guide-save-notice\" role=\"status\">✓ " + escape(message) + "</p>"));
    }
    private static String errorAttributes(String key, Map<String, String> errors) {
        return errors.containsKey(key) ? " aria-invalid=\"true\" aria-describedby=\"guide-error-" + escape(key) + "\"" : "";
    }
    static String errorSummary(Map<String, String> errors) {
        if (errors.isEmpty()) return "";
        String items = errors.entrySet().stream().map(e -> "<li id=\"guide-error-" + escape(e.getKey()) + "\">" + escape(e.getValue()) + "</li>").collect(Collectors.joining());
        return "<section class=\"guide-errors\" role=\"alert\" id=\"guide-errors\" tabindex=\"-1\"><h3>Check your changes.</h3><ul>" + items + "</ul><p>Your changes have not been saved.</p></section>";
    }
}
