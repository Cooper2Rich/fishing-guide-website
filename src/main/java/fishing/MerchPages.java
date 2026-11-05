package fishing;

import java.math.BigDecimal;
import java.util.*;
import java.util.stream.Collectors;
import static fishing.Html.*;

/** Server-rendered shop: browsing, option selection, cart, and an explicitly unpaid checkout. */
final class MerchPages {
    private final Catalog catalog;
    MerchPages(Catalog catalog) { this.catalog = catalog; }
    static String money(long cents) { return "$" + BigDecimal.valueOf(cents, 2).toPlainString(); }
    private String toolbar(int count) {
        return "<section class=\"container shop-page\"><div class=\"shop-toolbar\"><a class=\"text-link\" href=\"/merch\">TYSON RICH OUTDOORS · MERCH</a>"
            + "<a class=\"cart-link\" href=\"/merch/cart\">Cart <span>" + count + "</span></a></div>";
    }
    private String copy(String title, String description) {
        return "<p class=\"eyebrow\">CAST. HOOK. REMEMBER.</p><h1>" + escape(title) + "</h1><p>" + escape(description) + "</p>";
    }
    private String header(String title, String description, int count) {
        return toolbar(count) + "<header class=\"shop-heading\">" + copy(title, description) + "</header>";
    }
    private String photoHeader(String title, String description, int count) {
        return toolbar(count) + "<header class=\"shop-heading page-split\"><div class=\"hero-copy\">" + copy(title, description) + "</div><figure class=\"hero-landscape\">"
            + Photos.hero(catalog.picture("lake-open-water")) + "</figure></header>";
    }
    String browse(int count) {
        String cards = catalog.data().published().stream().map(p -> "<article class=\"merch-card\"><a class=\"merch-card-image\" href=\"/merch/item?id=" + p.id()
            + "\"><img src=\"/merch-images/" + p.image() + "\" alt=\"" + escape(p.name()) + "\" loading=\"lazy\"></a><div><h2><a href=\"/merch/item?id=" + p.id()
            + "\">" + escape(p.name()) + "</a></h2><p class=\"merch-price\">" + p.price() + "</p><p>" + escape(p.description()) + "</p>"
            + "<a class=\"text-link\" href=\"/merch/item?id=" + p.id() + "\">" + (p.colors().isEmpty() && p.sizes().isEmpty() ? "View item" : "Choose options") + " ↗</a></div></article>").collect(Collectors.joining());
        return photoHeader("Made for your next adventure.", "Gear from Tyson Rich Outdoors. Send me an unpaid order and I’ll confirm availability and arrangements with you.", count)
            + (cards.isEmpty() ? empty("Something good is on the way.", "New merchandise will appear here when it’s ready.", "/", "Back to Home") : "<div class=\"merch-grid\">" + cards + "</div>") + "</section>";
    }
    String product(SiteData.Product p, ShoppingCart.Session s, int count, Map<String, String> fields, String error) {
        StringBuilder photos = new StringBuilder(), thumbs = new StringBuilder();
        for (int i = 0; i < p.images().size(); i++) {
            String image = p.images().get(i);
            photos.append("<a class=\"product-photo\" href=\"/merch-images/").append(image).append("\" data-product-photo=\"").append(i).append("\"><img src=\"/merch-images/")
                .append(image).append("\" alt=\"").append(escape(p.name())).append(" — photo ").append(i + 1).append("\"></a>");
            if (p.images().size() > 1) thumbs.append("<button type=\"button\" class=\"product-thumbnail\" data-photo-index=\"").append(i)
                .append("\" aria-label=\"View photo ").append(i + 1).append("\" aria-pressed=\"").append(i == 0).append("\"><img src=\"/merch-images/").append(image).append("\" alt=\"\"></button>");
        }
        return header(p.name(), "A little East Texas, wherever you go.", count) + "<div class=\"product-layout\"><div class=\"product-gallery\" data-product-gallery>"
            + "<div class=\"product-photos\">" + photos + "</div><div class=\"product-thumbnails\">" + thumbs + "</div></div><div class=\"product-details\">"
            + "<p class=\"product-price\">" + p.price() + "</p><p class=\"product-description\">" + escape(p.description()) + "</p>" + error(error)
            + "<form action=\"/merch/cart/add\" method=\"post\">" + hidden("csrf", s.csrf) + hidden("id", p.id())
            + select("color", "Color", p.colors(), fields.getOrDefault("color", "")) + select("size", "Size", p.sizes(), fields.getOrDefault("size", ""))
            + "<div class=\"field quantity-field\"><label for=\"quantity\">Quantity</label><input type=\"number\" id=\"quantity\" name=\"quantity\" min=\"1\" max=\"20\" step=\"1\" required value=\""
            + escape(fields.getOrDefault("quantity", "1")) + "\"></div><button class=\"button button-primary\" type=\"submit\">Add to cart ↗</button></form>"
            + "<div class=\"shop-note\"><strong>Your order, personally confirmed.</strong><p>No payment is collected online. I’ll confirm availability, payment, and pickup or delivery arrangements directly.</p></div>"
            + "<a class=\"text-link\" href=\"/merch\">← All merchandise</a></div></div></section>";
    }
    String cart(ShoppingCart.Session s, ShoppingCart.Quote quote, String message, String error) {
        String head = header("Your cart.", "Choose your favorites. I’ll take care of the next steps with you.", quote.count()) + notice(message) + error(error);
        if (quote.items().isEmpty()) return head + empty("Your next adventure starts here.", "Your cart is empty. Browse the latest merchandise to add an item.", "/merch", "Explore merchandise") + "</section>";
        StringBuilder items = new StringBuilder();
        for (ShoppingCart.Item item : quote.items()) {
            SiteData.Product p = item.product(); ShoppingCart.Entry e = item.entry();
            String name = p == null ? "Unavailable item" : p.name();
            items.append("<article class=\"cart-item\">");
            if (p != null && p.available()) items.append("<img src=\"/merch-images/").append(p.image()).append("\" alt=\"").append(escape(name)).append("\">");
            else items.append("<div class=\"cart-image-placeholder\" aria-hidden=\"true\">—</div>");
            items.append("<div class=\"cart-item-info\"><h2>").append(escape(name)).append("</h2><p>").append(escape(String.join(" · ", java.util.stream.Stream.of(e.choice().color(), e.choice().size()).filter(v -> !v.isEmpty()).toList())))
                .append("</p>");
            if (!item.valid()) items.append("<p class=\"shop-problem\">").append(escape(item.problem())).append("</p>");
            else items.append("<p>").append(money(p.cents())).append(" each</p>");
            items.append("<form action=\"/merch/cart/update\" method=\"post\" class=\"cart-update\">").append(hidden("csrf", s.csrf)).append(hidden("line", e.key()))
                .append("<label for=\"qty-").append(e.key()).append("\">Qty</label><input id=\"qty-").append(e.key()).append("\" type=\"number\" name=\"quantity\" min=\"0\" max=\"20\" step=\"1\" value=\"").append(e.quantity())
                .append("\" required><button type=\"submit\" name=\"action\" value=\"update\" class=\"shop-inline-button\">Update</button><button type=\"submit\" name=\"action\" value=\"remove\" formnovalidate class=\"shop-inline-button\">Remove</button></form></div>")
                .append("<strong class=\"cart-line-total\">").append(item.valid() ? money(item.total()) : "Unavailable").append("</strong></article>");
        }
        String summary = "<aside class=\"shop-summary\"><p class=\"eyebrow\">YOUR ORDER</p><h2>Ready when you are.</h2><div class=\"shop-total\"><span>Item subtotal</span><strong>" + money(quote.total())
            + "</strong></div><p>USD. Any applicable tax or delivery costs will be confirmed with me before payment. No payment is collected here.</p>"
            + (quote.ready() ? "<a class=\"button button-primary\" href=\"/merch/checkout\">Continue to checkout ↗</a>" : "<p class=\"shop-problem\">Remove unavailable selections to continue.</p>")
            + "<a class=\"text-link\" href=\"/merch\">Continue shopping</a></aside>";
        return head + "<div class=\"cart-layout\"><div class=\"cart-items\">" + items + "</div>" + summary + "</div></section>";
    }
    String checkout(ShoppingCart.Session s, ShoppingCart.Quote quote, Map<String, String> fields, Map<String, String> errors) {
        String head = header("Let’s make it yours.", "Send me your order. I’ll call to confirm availability and arrange payment and fulfillment.", quote.count());
        if (!quote.ready()) return head + error("Your cart needs attention before checkout.") + "<a class=\"button button-primary\" href=\"/merch/cart\">Review cart ↗</a></section>";
        String errorList = errors.isEmpty() ? "" : "<section class=\"shop-errors\" id=\"shop-errors\" tabindex=\"-1\" role=\"alert\"><h2>Check your order.</h2><ul>"
            + errors.values().stream().map(v -> "<li>" + escape(v) + "</li>").collect(Collectors.joining()) + "</ul></section>";
        return head + "<div class=\"cart-layout\"><div class=\"checkout-details\">" + errorList
            + "<form action=\"/merch/checkout\" method=\"post\" class=\"checkout-form\">" + hidden("csrf", s.csrf) + hidden("checkout", s.checkoutKey) + hidden("quote", quote.fingerprint())
            + "<h2>How can I reach you?</h2><div class=\"form-grid\">"
            + field("name", "Your name", "text", "name", 100, fields, errors) + field("phone", "Phone number", "tel", "tel", 40, fields, errors)
            + field("email", "Email address", "email", "email", 254, fields, errors)
            + "<div class=\"field field-wide\"><label for=\"order-notes\">Order notes <span>Optional</span></label><textarea id=\"order-notes\" name=\"notes\" rows=\"3\" maxlength=\"1000\">" + escape(fields.getOrDefault("notes", ""))
            + "</textarea><p class=\"field-help\">Questions or pickup preferences? Leave them here. I’ll confirm the arrangements.</p></div></div>"
            + "<label class=\"shop-acknowledge\"><input type=\"checkbox\" name=\"acknowledge\" value=\"yes\" required" + (fields.getOrDefault("acknowledge", "").equals("yes") ? " checked" : "")
            + "> I understand this is an unpaid order request that requires guide confirmation.</label><button class=\"button button-primary\" type=\"submit\">Send unpaid order ↗</button>"
            + "<p class=\"field-help\">Your contact details come directly to my private guide workspace. Nothing is charged or confirmed automatically.</p></form></div>"
            + summary(quote.lines(), quote.total(), "Order request") + "</div><a class=\"text-link\" href=\"/merch/cart\">← Back to cart</a></section>";
    }
    String receipt(MerchOrders.Order o, int count) {
        return header("Your request is with me.", "Your unpaid order request has been received. I’ll contact you to confirm the details.", count)
            + "<div class=\"cart-layout\"><div class=\"shop-receipt\"><p class=\"pill\">UNPAID · REQUIRES CONFIRMATION</p><h2>Thanks, " + escape(o.name()) + ".</h2>"
            + "<p>Order reference <strong>" + o.reference() + "</strong></p><p>I can reach you at <strong>" + escape(o.phone()) + "</strong> or <strong>" + escape(o.email())
            + "</strong>. Availability, any applicable taxes or delivery charges, and payment arrangements will be confirmed directly.</p><p>No payment has been collected.</p>"
            + "<a class=\"button button-primary\" href=\"/merch\">Keep exploring ↗</a></div>" + summary(o.lines(), o.total(), "Request received") + "</div></section>";
    }
    static String summary(List<MerchOrders.Line> lines, long total, String title) {
        return "<aside class=\"shop-summary\"><p class=\"eyebrow\">" + escape(title) + "</p><h2>The details.</h2><ul class=\"order-lines\">"
            + lines.stream().map(l -> "<li><div><strong>" + escape(l.name()) + " × " + l.quantity() + "</strong><span>" + escape(l.options()) + "</span></div><span>" + money(l.total()) + "</span></li>").collect(Collectors.joining())
            + "</ul><div class=\"shop-total\"><span>Item subtotal</span><strong>" + money(total) + "</strong></div><p>USD · Unpaid. I’ll confirm the final total and fulfillment before payment.</p></aside>";
    }
    static String hidden(String name, String value) { return "<input type=\"hidden\" name=\"" + name + "\" value=\"" + escape(value) + "\">"; }
    static String error(String message) { return message.isEmpty() ? "" : "<p class=\"shop-errors\" id=\"shop-errors\" tabindex=\"-1\" role=\"alert\">" + escape(message) + "</p>"; }
    private static String notice(String message) { return message.isEmpty() ? "" : "<p class=\"guide-save-notice\" role=\"status\">" + escape(message) + "</p>"; }
    private static String empty(String title, String description, String href, String label) {
        return "<div class=\"shop-empty\"><span class=\"shop-empty-symbol\" aria-hidden=\"true\">↗</span><h2>" + escape(title) + "</h2><p>" + escape(description) + "</p><a class=\"button button-primary\" href=\"" + href + "\">" + escape(label) + " ↗</a></div>";
    }
    private static String select(String name, String label, List<String> values, String selected) {
        if (values.isEmpty()) return "";
        return "<div class=\"field\"><label for=\"product-" + name + "\">" + label + "</label><select id=\"product-" + name + "\" name=\"" + name + "\" required><option value=\"\">Choose " + label.toLowerCase(Locale.ROOT)
            + "</option>" + values.stream().map(v -> "<option value=\"" + escape(v) + "\"" + (v.equals(selected) ? " selected" : "") + ">" + escape(v) + "</option>").collect(Collectors.joining()) + "</select></div>";
    }
    private static String field(String name, String label, String type, String autocomplete, int max, Map<String, String> fields, Map<String, String> errors) {
        return "<div class=\"field" + (name.equals("email") ? " field-wide" : "") + "\"><label for=\"order-" + name + "\">" + label + " <span>Required</span></label><input id=\"order-" + name + "\" name=\"" + name
            + "\" type=\"" + type + "\" autocomplete=\"" + autocomplete + "\" maxlength=\"" + max + "\" required value=\"" + escape(fields.getOrDefault(name, "")) + "\"" + (errors.containsKey(name) ? " aria-invalid=\"true\"" : "") + "></div>";
    }
}
