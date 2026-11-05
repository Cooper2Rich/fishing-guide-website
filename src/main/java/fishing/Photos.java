package fishing;

import static fishing.Html.*;

/** Shared photograph markup and visible source/license attribution. */
final class Photos {
    private Photos() {}
    static String image(Catalog.Picture photo) {
        return "<img src=\"" + escape(photo.source()) + "\" alt=\"" + escape(photo.alt()) + "\" width=\"" + photo.width()
            + "\" height=\"" + photo.height() + "\" loading=\"lazy\">";
    }
    static String hero(Catalog.Picture photo) { return image(photo).replace("loading=\"lazy\"", "fetchpriority=\"high\""); }
    static String footer(Catalog catalog) {
        StringBuilder credits = new StringBuilder("<details id=\"photo-credits\" class=\"footer-photo-credits container\"><summary>Photo credits</summary><ul>");
        catalog.lakes().forEach(lake -> lake.images().forEach(id -> {
            var photo = catalog.picture(id);
            if (!photo.sourcePage().isBlank()) credits.append("<li>").append(link(photo.sourcePage(), photo.creditTitle()))
                .append(" — ").append(escape(photo.photographer())).append(" · ")
                .append(link(photo.licenseUrl(), photo.license())).append(" · Responsive display crop</li>");
        }));
        return credits.append("</ul><p>All destination images are real photographs. Other waters uses a representative family photo; its lake location is unverified and the people pictured are not Tyson Rich Outdoors clients. <a href=\"/photo-credits\">View the photo collection ↗</a></p></details>").toString();
    }
    static String page(Catalog catalog) {
        StringBuilder body = new StringBuilder("<section class=\"page-heading container\"><a class=\"breadcrumb\" href=\"/\">← Back to Tyson Rich Outdoors</a><p class=\"eyebrow\">THE REAL WATER</p><h1>The photo collection</h1><p class=\"page-description\">Real photographs of the water and time together. Source and license credits are in the footer.</p></section><section class=\"container photo-credits-list\">");
        catalog.lakes().stream().flatMap(lake -> lake.images().stream()).distinct().forEach(id -> {
            var photo = catalog.picture(id);
            body.append("<article>").append(image(photo)).append("<div><h2>").append(escape(photo.caption())).append("</h2>")
                .append("</div></article>");
        });
        return body.append("</section>").toString();
    }
}
