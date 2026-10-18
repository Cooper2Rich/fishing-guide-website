package fishing;

import static fishing.Html.*;

/** Visitor-facing Texas guidance with direct links to the regulating authority. */
final class TripRequirements {
    private final Catalog catalog;
    TripRequirements(Catalog catalog) { this.catalog = catalog; }

    String general() {
        return general("");
    }
    String general(String type) {
        String guidance = Catalog.seasonal(type)
            ? "Anglers age 17 and older generally need a valid Texas fishing license with a freshwater endorsement unless exempt. Bring your required license and check TPWD’s current requirements before your trip."
            : catalog.text("policy.license");
        return "<p>" + escape(guidance) + "</p><div class=\"requirement-links\">"
            + link("https://tpwd.texas.gov/regulations/outdoor-annual/licenses/fishing-licenses-stamps-tags-packages/fishing-licenses-and-packages", "TPWD licenses & exemptions ↗")
            + link("https://tpwd.texas.gov/regulations/outdoor-annual/licenses/fishing-licenses-stamps-tags-packages/fishing-endorsements-and-tags", "Freshwater endorsements ↗")
            + link("https://tpwd.texas.gov/regulations/outdoor-annual/licenses/purchase-requirements", "ID & purchase requirements ↗") + "</div>";
    }

    String lake(Catalog.Lake lake) {
        String key = "lake." + lake.slug() + ".";
        return "<p>" + escape(catalog.text(key + "requirements")) + "</p><div class=\"requirement-links\">"
            + link(catalog.text(key + "rules"), "Current TPWD fishing rules ↗")
            + link(catalog.text(key + "info"), lake.slug().equals("purtis-creek") ? "Park access & boating ↗" : "Lake information & access ↗")
            + "</div>";
    }

    String booking(String selectedLake, boolean fishing, String type) {
        StringBuilder result = new StringBuilder("<section class=\"trip-requirements\" aria-labelledby=\"requirements-title\"><p class=\"eyebrow\">TEXAS WATERS</p><h3 id=\"requirements-title\">Before your trip</h3>");
        if (!fishing) result.append("<p>Tyson comes aboard your boat in the Athens, Texas area. Confirm the launch or meeting point and share your boat and electronics details. If you also plan to fish, the relevant Texas license and lake rules apply.</p>");
        // Both variants remain available for instant experience changes; only the relevant one is visible.
        result.append("<div data-general-requirements=\"standard\"").append(Catalog.seasonal(type) ? " hidden" : "").append(">").append(general()).append("</div>")
            .append("<div data-general-requirements=\"seasonal\"").append(Catalog.seasonal(type) ? "" : " hidden").append(">").append(general("crappie")).append("</div><div id=\"lake-requirements\">");
        for (var lake : catalog.lakes()) {
            if (fishing && lake.slug().equals("other-texas")) continue;
            result.append("<details data-lake-requirements=\"").append(escape(lake.slug())).append("\" data-types=\"").append(escape(String.join(",", lake.types()))).append("\"")
            .append(fishing && !lake.types().contains(type) ? " hidden" : "")
            .append(lake.slug().equals(selectedLake) ? " open" : "").append("><summary>").append(escape(lake.name())).append(" requirements</summary>")
            .append(lake(lake)).append("</details>");
        }
        return result.append("</div><p class=\"requirements-date\">TPWD guidance checked October 17, 2026. Review current rules and access before your trip. Meeting arrangements are confirmed by Tyson.</p></section>").toString();
    }
}
