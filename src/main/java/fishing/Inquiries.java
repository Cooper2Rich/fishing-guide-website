package fishing;

import java.time.*;
import java.util.*;

/** Validates against the catalog before accepting anything into the bounded, volatile inbox. */
public final class Inquiries {
    public sealed interface Request permits TripRequest, LakeRequest { String label(); }
    public record TripRequest(Catalog.Package tripPackage, LocalDate date, int partySize, String lake, String equipment, String equipmentNotes) implements Request {
        public String label() { return tripPackage.label(); }
        public int totalDollars() { return tripPackage.totalDollars(partySize); }
    }
    public record LakeRequest(String lake) implements Request {
        public String label() { return "East Texas lake recommendation"; }
    }
    public record Inquiry(String id, Instant created, Request request, String name, String email, String phone, String notes) {}
    public record Validation(Map<String, String> errors, Request request) {}
    private final Catalog catalog;
    private final LinkedHashMap<String, Inquiry> inbox = new LinkedHashMap<>();
    public Inquiries(Catalog catalog) { this.catalog = catalog; }

    public Validation validate(Map<String, String> fields) {
        Map<String, String> errors = new LinkedHashMap<>();
        boolean lakeRequest = fields.getOrDefault("kind", "trip").equals("lake-recommendation");
        if (!Set.of("trip", "lake-recommendation").contains(fields.getOrDefault("kind", "trip")))
            errors.put("kind", "Choose a trip inquiry or lake recommendation.");
        for (String key : lakeRequest ? List.of("name", "email", "water") : List.of("name", "email", "phone", "date", "duration", "type", "partySize")) {
            if (fields.getOrDefault(key, "").isBlank()) errors.put(key, "This field is required.");
        }
        String name = fields.getOrDefault("name", "");
        String email = fields.getOrDefault("email", "");
        if (name.length() > 100) errors.put("name", "Use 100 characters or fewer.");
        if (!email.isBlank() && (email.length() > 254 || !email.matches("[^\\s@<>]+@[^\\s@<>]+\\.[^\\s@<>]+")))
            errors.put("email", "Enter an email address such as guest@example.com.");
        if (fields.getOrDefault("notes", "").length() > 2000) errors.put("notes", "Use 2,000 characters or fewer.");
        String phone = fields.getOrDefault("phone", "");
        if (!phone.isBlank() && (phone.length() > 40 || !phone.matches("[+()0-9 .-]{7,40}") || phone.replaceAll("\\D", "").length() < 7))
            errors.put("phone", "Enter a phone number such as (903) 555-0123.");
        if (!lakeRequest && phone.isBlank()) errors.put("phone", "Enter a phone number so Tyson can call you about your trip.");
        if (lakeRequest) {
            String water = fields.getOrDefault("water", "");
            String otherWater = fields.getOrDefault("otherWater", "");
            if (!catalog.list("recommendation.lakes").contains(water) && !water.equals("other"))
                errors.put("water", "Choose an East Texas lake, or select Other East Texas lake.");
            if (water.equals("other") && (otherWater.isBlank() || otherWater.length() > 120))
                errors.put("otherWater", "Enter the lake name and nearby town in 120 characters or fewer.");
            Request request = errors.isEmpty() ? new LakeRequest(water.equals("other") ? otherWater : water) : null;
            return new Validation(Collections.unmodifiableMap(errors), request);
        }
        try {
            if (LocalDate.parse(fields.getOrDefault("date", "")).isBefore(LocalDate.now()))
                errors.put("date", "Choose today or a future date.");
        } catch (java.time.format.DateTimeParseException e) { errors.put("date", "Enter a valid preferred date."); }
        String duration = fields.getOrDefault("duration", "");
        String type = fields.getOrDefault("type", "");
        if (!Catalog.durations().contains(duration)) errors.put("duration", "Choose Half-Day, Full-Day, or Electronics Set-up.");
        if (!Catalog.typesFor(duration).contains(type)) errors.put("type", "Choose an experience offered for this service.");
        Catalog.Package trip = catalog.tripPackage(duration, type).orElse(null);
        int partySize = 0;
        try {
            partySize = Integer.parseInt(fields.getOrDefault("partySize", ""));
            if (partySize < 1 || (trip != null && partySize > trip.people()))
                errors.put("partySize", trip != null && !trip.fishing() ? "Request one electronics appointment. Discuss attendees with Tyson."
                    : "Choose 1 to 4 anglers. Two anglers are included; additional anglers change the total.");
        } catch (NumberFormatException e) { errors.put("partySize", "Enter a whole number within the package limit."); }
        String lake = fields.getOrDefault("lake", "");
        if (lake.isEmpty() && catalog.lakesFor(type).size() == 1) lake = catalog.lakesFor(type).getFirst().slug();
        if (!lake.isEmpty() && catalog.lake(lake).filter(l -> type.equals("electronics") || (!l.slug().equals("other-texas") && l.types().contains(type))).isEmpty())
            errors.put("lake", "Choose a lake offered for this experience: " + String.join(", ", catalog.lakesFor(type).stream().filter(l -> !l.slug().equals("other-texas")).map(Catalog.Lake::name).toList()) + ".");
        if (fields.containsKey("price") && (trip == null || errors.containsKey("partySize") || !fields.get("price").equals(Integer.toString(trip.totalDollars(partySize)))))
            errors.put("price", "The price must match the server's package and party size. Choose your trip again.");
        String equipment = fields.getOrDefault("equipment", "provided");
        if (trip != null && trip.fishing() && !Set.of("provided", "personal").contains(equipment))
            errors.put("equipment", "Choose provided gear or request to bring personal equipment.");
        if (fields.getOrDefault("equipmentNotes", "").length() > 500) errors.put("equipmentNotes", "Use 500 characters or fewer.");
        Request request = errors.isEmpty() ? new TripRequest(trip, LocalDate.parse(fields.get("date")), partySize, lake,
            trip.fishing() ? equipment : "not-applicable", equipment.equals("personal") ? fields.getOrDefault("equipmentNotes", "") : "") : null;
        return new Validation(Collections.unmodifiableMap(errors), request);
    }

    public synchronized Inquiry accept(Map<String, String> fields, Validation validation) {
        if (!validation.errors().isEmpty() || validation.request() == null) throw new IllegalArgumentException("Invalid inquiry");
        if (inbox.size() >= 500) throw new IllegalStateException("Demo inbox is full. Restart the server to clear inquiries.");
        String id = UUID.randomUUID().toString();
        Inquiry inquiry = new Inquiry(id, Instant.now(), validation.request(), fields.get("name"), fields.get("email"), fields.getOrDefault("phone", ""), fields.getOrDefault("notes", ""));
        inbox.put(id, inquiry);
        return inquiry;
    }
    public synchronized Optional<Inquiry> find(String id) { return Optional.ofNullable(inbox.get(id)); }
    public synchronized List<Inquiry> all() {
        var result = new ArrayList<>(inbox.values());
        Collections.reverse(result);
        return List.copyOf(result);
    }
}
