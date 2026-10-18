package fishing;

import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.stream.Collectors;
import static fishing.Html.*;
import static fishing.MerchPages.hidden;

final class GuideOrdersPage {
    static String render(List<MerchOrders.Order> orders, String csrf, boolean saved) {
        StringBuilder cards = new StringBuilder();
        var dates = DateTimeFormatter.ofPattern("MMM d, yyyy · h:mm a z").withZone(ZoneId.of("America/Chicago"));
        for (MerchOrders.Order o : orders) {
            cards.append("<article class=\"guide-order\" id=\"order-").append(o.id()).append("\"><div class=\"guide-order-heading\"><div><p class=\"eyebrow\">ORDER ")
                .append(o.reference()).append(" · UNPAID REQUEST</p><h2>").append(escape(o.name())).append("</h2><p>").append(escape(dates.format(o.created()))).append("</p></div><span class=\"pill\">").append(escape(o.status())).append("</span></div>")
                .append("<div class=\"guide-order-body\"><div class=\"guide-order-contact\"><h3>Contact the customer</h3><a href=\"tel:").append(escape(o.phone().replaceAll("[^+0-9]", ""))).append("\">").append(escape(o.phone()))
                .append("</a><a href=\"mailto:").append(escape(URLEncoder.encode(o.email(), StandardCharsets.UTF_8).replace("+", "%20").replace("%40", "@"))).append("\">").append(escape(o.email())).append("</a>");
            if (!o.notes().isEmpty()) cards.append("<h3>Order notes</h3><p class=\"order-notes\">").append(escape(o.notes())).append("</p>");
            cards.append("<form class=\"guide-order-status\" action=\"/guide/orders/status\" method=\"post\">").append(hidden("csrf", csrf)).append(hidden("id", o.id()))
                .append("<label for=\"status-").append(o.id()).append("\">Follow-up status</label><select id=\"status-").append(o.id()).append("\" name=\"status\">")
                .append(MerchOrders.STATUSES.stream().map(status -> "<option" + (status.equals(o.status()) ? " selected" : "") + ">" + status + "</option>").collect(Collectors.joining()))
                .append("</select><button type=\"submit\" class=\"button button-secondary\">Save status</button><p class=\"field-help\">Status is for your records. No message is sent and no payment is collected.</p></form></div>")
                .append(MerchPages.summary(o.lines(), o.total(), "Requested items")).append("</div></article>");
        }
        String body = cards.isEmpty() ? "<div class=\"guide-empty\"><h2>No merchandise orders yet.</h2><p>Customer checkout requests will appear here with their options, quantities, and callback details.</p><a class=\"text-link\" href=\"/merch\">View Merch page ↗</a></div>" : "<div class=\"guide-orders\">" + cards + "</div>";
        return GuidePages.workspace("/guide/orders", "Merchandise orders.", "Unpaid requests, ready for your follow-up. Contact each customer to confirm availability, the final total, payment, and fulfillment.", body, saved ? "Order status saved." : "");
    }
}
