package fishing;

import java.util.*;
import static fishing.Html.*;

/** A lake suggestion starts a conversation; it does not select a priced trip package. */
final class LakeRecommendationPage {
    private final Catalog catalog;
    LakeRecommendationPage(Catalog catalog) { this.catalog = catalog; }

    String render(Map<String, String> fields, Map<String, String> errors) {
        var values = new HashMap<String, String>();
        String selected = fields.getOrDefault("water", "");
        StringBuilder options = new StringBuilder("<option value=\"\">Choose an East Texas lake</option>");
        for (String lake : catalog.list("recommendation.lakes").stream().sorted(String.CASE_INSENSITIVE_ORDER).toList())
            options.append("<option value=\"").append(escape(lake)).append("\"")
                .append(lake.equals(selected) ? " selected" : "").append(">").append(escape(lake)).append("</option>");
        options.append("<option value=\"other\"").append(selected.equals("other") ? " selected" : "").append(">Other East Texas lake — tell us where</option>");
        values.put("waterOptions", options.toString());
        for (String key : List.of("name", "email", "phone", "otherWater", "notes")) values.put(key, escape(fields.getOrDefault(key, "")));
        for (String key : List.of("name", "email", "phone", "water", "otherWater", "notes"))
            values.put(key + "Error", errors.containsKey(key) ? " aria-invalid=\"true\" aria-describedby=\"error-" + key + "\"" : "");
        values.put("errors", BookingPage.errors(errors));
        values.put("image", Photos.image(catalog.picture("family-fishing")));
        values.put("phoneLink", escape(catalog.text("service.phone-link")));
        values.put("phoneNumber", escape(catalog.text("service.phone")));
        return template("other-waters", values);
    }
}
