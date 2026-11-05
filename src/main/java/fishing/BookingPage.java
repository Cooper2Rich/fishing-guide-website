package fishing;

import java.time.LocalDate;
import java.util.*;
import static fishing.Html.*;

/** Renders the fishing and personal electronics inquiry flows from catalog pricing. */
final class BookingPage {
    private final Catalog catalog;
    BookingPage(Catalog catalog) { this.catalog = catalog; }

    String render(String duration, Map<String, String> fields, Map<String, String> errors) {
        String selectedType = fields.getOrDefault("type", Catalog.typesFor(duration).getFirst());
        var selected = catalog.tripPackage(duration, selectedType).orElseThrow();
        boolean fishing = selected.fishing();
        String selectedLake = fields.getOrDefault("lake", "");
        var values = new HashMap<String, String>();
        values.put("duration", Catalog.durationLabel(duration)); values.put("durationId", duration);
        values.put("selectedType", Catalog.typeLabel(selectedType)); values.put("price", Integer.toString(selected.dollars()));
        values.put("hours", escape(selected.hours()));
        var photo = catalog.picture(selectedType.equals("white-bass-hybrids") ? "lake-open-water" : "lake-sunrise");
        values.put("image", Photos.hero(catalog.picture("lake-open-water")));
        values.put("summaryPhoto", Photos.image(photo));
        values.put("summaryPhotoPlace", selectedType.equals("white-bass-hybrids") ? "Cedar Creek, Texas" : "Lake Athens, Texas");
        values.put("extraOne", Integer.toString(selected.extraOne())); values.put("extraTwo", Integer.toString(selected.extraTwo()));
        int party = fishing ? 2 : 1;
        try { int supplied = Integer.parseInt(fields.getOrDefault("partySize", Integer.toString(party))); if (supplied >= 1 && supplied <= selected.people()) party = supplied; }
        catch (NumberFormatException ignored) { /* Invalid values stay in the form; the summary uses the included group. */ }
        values.put("total", Integer.toString(selected.totalDollars(party)));
        values.put("extraCharge", Integer.toString(selected.extraDollars(party)));
        values.put("summaryParty", Integer.toString(party));
        values.put("threeTotal", Integer.toString(fishing ? selected.totalDollars(3) : selected.dollars()));
        values.put("fourTotal", Integer.toString(fishing ? selected.totalDollars(4) : selected.dollars()));
        values.put("summary", escape(selected.label() + " · $" + selected.totalDollars(party) + " USD · I’ll confirm the details with you."));
        values.put("requirements", new TripRequirements(catalog).booking(selectedLake, fishing, selectedType));
        StringBuilder lakeOptions = new StringBuilder("<option value=\"\">" + (fishing ? "No preference — discuss with me" : "Discuss an Athens-area meeting point") + "</option>");
        StringBuilder allLakeOptions = new StringBuilder(lakeOptions);
        for (var lake : catalog.lakes()) {
            if (fishing && lake.slug().equals("other-texas")) continue;
            String option = "<option value=\"" + escape(lake.slug()) + "\" data-types=\"" + escape(String.join(",", lake.types())) + "\""
                + (lake.slug().equals(selectedLake) ? " selected" : "") + ">"
                + escape(!fishing && lake.slug().equals("other-texas") ? "Other Athens-area meeting point" : lake.name()) + "</option>";
            allLakeOptions.append(option);
            if (!fishing || lake.types().contains(selectedType)) lakeOptions.append(option);
        }
        values.put("lakeOptions", lakeOptions.toString());
        values.put("allLakeOptions", allLakeOptions.toString());
        values.put("experienceNote", escape(catalog.text("experience." + selectedType + ".note")));
        values.put("experienceEquipment", escape(catalog.text("experience." + selectedType + ".equipment")));
        values.put("otherLakeHelp", Catalog.seasonal(selectedType) ? "<p class=\"field-help\">" + escape(selectedType.equals("crappie")
            ? "Crappie trips are offered only on Cedar Creek and Lake Athens." : "White Bass / Hybrids trips are offered only on Cedar Creek.") + "</p>"
            : "<p class=\"field-help\">For another bass destination, <a href=\"/lakes/other-texas\">send a lake recommendation</a> for me to review first.</p>");
        values.put("today", LocalDate.now().toString()); values.put("capacity", Integer.toString(selected.people()));
        for (String key : List.of("name", "email", "phone", "date", "partySize", "notes", "equipmentNotes"))
            values.put(key, escape(fields.getOrDefault(key, key.equals("partySize") ? Integer.toString(party) : "")));
        for (String key : List.of("name", "email", "phone", "date", "partySize", "lake", "notes", "equipment", "equipmentNotes"))
            values.put(key + "Error", errors.containsKey(key) ? " aria-invalid=\"true\" aria-describedby=\"error-" + key + "\"" : "");
        values.put("errors", errors(errors));
        values.put("providedSelected", fields.getOrDefault("equipment", "provided").equals("provided") ? " selected" : "");
        values.put("personalSelected", fields.getOrDefault("equipment", "provided").equals("personal") ? " selected" : "");
        for (String key : List.of("weather", "deposit", "license", "preparation", "electronics", "equipment", "extra")) values.put(key, escape(catalog.text("policy." + key)));
        if (fishing) fishingOptions(duration, selectedType, selectedLake, values);
        return template(fishing ? "booking" : "electronics", values);
    }

    private void fishingOptions(String duration, String selectedType, String selectedLake, Map<String, String> values) {
        String other = duration.equals("half-day") ? "full-day" : "half-day";
        values.put("otherDuration", "<a data-duration-link aria-label=\"Compare " + Catalog.durationLabel(other) + " Trip options\" href=\"/book-a-trip/" + other
            + "?type=" + (Catalog.typesFor(other).contains(selectedType) ? selectedType : "bass") + (selectedLake.isEmpty() ? "" : "&amp;lake=" + escape(selectedLake))
            + "\"" + (Catalog.typesFor(other).contains(selectedType) ? "" : " hidden") + ">" + Catalog.durationLabel(other) + "</a>");
        StringBuilder packages = new StringBuilder();
        StringBuilder options = new StringBuilder();
        for (String type : Catalog.typesFor(duration)) {
            var trip = catalog.tripPackage(duration, type).orElseThrow();
            var photo = catalog.picture(type.equals("white-bass-hybrids") ? "lake-open-water" : "lake-sunrise");
            packages.append("<article class=\"package-card").append(type.equals(selectedType) ? " is-selected" : "").append("\" data-package=\"").append(type)
                .append("\"><a class=\"package-choice\" data-package-choice=\"").append(type).append("\" href=\"/book-a-trip/").append(duration)
                .append("?type=").append(type).append(selectedLake.isEmpty() ? "" : "&amp;lake=" + escape(selectedLake))
                .append("#inquiry-title\" aria-label=\"Inquire about ").append(trip.label()).append("\"><span class=\"package-check\" aria-hidden=\"true\"></span>")
                .append("<h3>").append(escape(Catalog.experienceLabel(type))).append("</h3><p class=\"package-price\">$").append(trip.dollars())
                .append("<span>USD</span></p><p class=\"sample-rate\">BASE RATE · TWO ANGLERS INCLUDED</p><div class=\"package-meta\"><span>")
                .append(escape(Catalog.durationLabel(duration))).append(" on Texas waters</span><span>Up to 4 anglers with additional-person pricing</span></div>")
                .append("<p class=\"package-season\">").append(escape(catalog.text("experience." + type + ".note"))).append("</p>")
                .append("<span class=\"package-action\">Choose this experience ↗</span></a><details class=\"package-details\"><summary>Trip details</summary><p>")
                .append(escape(catalog.text("policy." + type))).append("</p><p>").append(escape(catalog.text("policy.extra"))).append("</p></details></article>");
            options.append("<option value=\"").append(type).append("\" data-price=\"").append(trip.dollars()).append("\" data-capacity=\"").append(trip.people())
                .append("\" data-note=\"").append(escape(catalog.text("experience." + type + ".note")))
                .append("\" data-equipment=\"").append(escape(catalog.text("experience." + type + ".equipment")))
                .append("\" data-durations=\"").append(type.equals("white-bass-hybrids") ? "half-day" : "half-day,full-day")
                .append("\" data-photo=\"").append(escape(photo.source())).append("\" data-photo-alt=\"").append(escape(photo.alt()))
                .append("\" data-photo-label=\"").append(type.equals("white-bass-hybrids") ? "Cedar Creek, Texas" : "Lake Athens, Texas")
                .append("\" data-photo-width=\"").append(photo.width()).append("\" data-photo-height=\"").append(photo.height())
                .append("\"").append(type.equals(selectedType) ? " selected" : "").append(">").append(trip.label()).append(" — ").append(trip.price()).append(" base</option>");
        }
        values.put("packages", packages.toString()); values.put("typeOptions", options.toString());
    }

    static String errors(Map<String, String> errors) {
        if (errors.isEmpty()) return "";
        StringBuilder result = new StringBuilder("<section role=\"alert\" id=\"inquiry-errors\" tabindex=\"-1\"><h3>Please check your inquiry</h3><ul>");
        errors.forEach((key, message) -> result.append("<li id=\"error-").append(escape(key)).append("\"><strong>")
            .append(escape(switch (key) { case "partySize" -> "Number of anglers"; case "type" -> "Experience"; default -> key; }))
            .append(":</strong> ").append(escape(message)).append("</li>"));
        return result.append("</ul><p>No inquiry has been accepted. Your details are preserved below.</p></section>").toString();
    }
}
