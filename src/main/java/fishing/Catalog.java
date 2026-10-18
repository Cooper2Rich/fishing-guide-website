package fishing;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** The single source for replaceable business content and package prices. */
public final class Catalog {
    public record Lake(String slug, String name, String overview, List<String> types, List<String> images) {}
    public record Picture(String source, String alt, String caption, String photographer, String sourcePage,
                          String license, String licenseUrl, String provenance, String creditTitle, int width, int height) {}
    public record Trip(String id, String client, String lake, String type, String image, String description, String quote) {}
    public record Package(String duration, String type, int dollars, int people, String hours, int extraOne, int extraTwo) {
        public boolean fishing() { return !duration.equals("electronics-setup"); }
        public int includedPeople() { return fishing() ? 2 : 1; }
        public int extraDollars(int partySize) {
            if (partySize < 1 || partySize > people) throw new IllegalArgumentException("Party size outside package limit");
            return fishing() ? switch (partySize) { case 3 -> extraOne; case 4 -> extraTwo; default -> 0; } : 0;
        }
        public int totalDollars(int partySize) { return dollars + extraDollars(partySize); }
        public String label() { return fishing() ? durationLabel(duration) + " " + experienceLabel(type) : "Electronics Set-up"; }
        public String price() { return "$" + dollars + " USD"; }
    }

    private final Properties content;
    private final List<Lake> lakes;
    private final SiteData data;

    public Catalog() throws IOException { this(load()); }

    Catalog(SiteData data) throws IOException { this(load(), data); }
    Catalog(Properties content) { this(content, SiteData.memory()); }
    private Catalog(Properties content, SiteData data) {
        this.content = content;
        this.data = data;
        lakes = list("lakes").stream().map(slug -> new Lake(slug,
            text("lake." + slug + ".name"), text("lake." + slug + ".overview"),
            list("lake." + slug + ".types"), list("lake." + slug + ".images"))).toList();
    }

    private static Properties load() throws IOException {
        Properties result = new Properties();
        try (InputStream stream = Catalog.class.getResourceAsStream("/content.properties")) {
            if (stream == null) throw new FileNotFoundException("content.properties");
            result.load(new InputStreamReader(stream, StandardCharsets.UTF_8));
        }
        return result;
    }

    SiteData data() { return data; }
    public String text(String key) {
        String value = data.price(key).map(Object::toString).orElseGet(() -> content.getProperty(key, "Awaiting client details"));
        if (!value.contains("@")) return value;
        return value.replace("@electronicsPrice@", text("package.electronics-setup.price"))
            .replace("@whiteBassPrice@", text("package.half-day.white-bass-hybrids.price"))
            .replace("@extraOne@", text("party.extra-one")).replace("@extraTwo@", text("party.extra-two"));
    }
    public List<String> list(String key) {
        String value = content.getProperty(key, "").trim();
        return value.isEmpty() ? List.of() : Arrays.stream(value.split(",")).map(String::trim).toList();
    }
    public List<Lake> lakes() { return lakes; }
    public Optional<Lake> lake(String slug) { return lakes.stream().filter(l -> l.slug().equals(slug)).findFirst(); }
    public List<Lake> lakesFor(String type) { return lakes.stream().filter(l -> l.types().contains(type)).toList(); }
    public Picture picture(String id) {
        String key = "image." + id + ".";
        return new Picture(text(key + "src"), text(key + "alt"), text(key + "caption"), content.getProperty(key + "photographer", ""),
            content.getProperty(key + "source", ""), content.getProperty(key + "license", ""), content.getProperty(key + "license-url", ""),
            content.getProperty(key + "provenance", ""), content.getProperty(key + "credit-title", text(key + "caption")),
            Integer.parseInt(content.getProperty(key + "width", "1200")),
            Integer.parseInt(content.getProperty(key + "height", "800")));
    }
    public List<Trip> trips() {
        return list("testimonials").stream().map(id -> {
            String key = "testimonial." + id + ".";
            return new Trip(id, text(key + "client"), text(key + "lake"), text(key + "type"),
                text(key + "image"), text(key + "description"), text(key + "quote"));
        }).toList();
    }
    public Optional<Package> tripPackage(String duration, String type) {
        if (!durations().contains(duration) || !typesFor(duration).contains(type)) return Optional.empty();
        String key = "package." + duration + ".";
        boolean fishing = !duration.equals("electronics-setup");
        String priceKey = content.containsKey(key + type + ".price") || data.price(key + type + ".price").isPresent() ? key + type + ".price" : key + "price";
        return Optional.of(new Package(duration, type, Integer.parseInt(text(priceKey)),
            fishing ? 4 : 1, text("duration." + duration + ".hours"),
            fishing ? Integer.parseInt(text("party.extra-one")) : 0,
            fishing ? Integer.parseInt(text("party.extra-two")) : 0));
    }
    public static List<String> durations() { return List.of("half-day", "full-day", "electronics-setup"); }
    public static List<String> typesFor(String duration) {
        return switch (duration) {
            case "electronics-setup" -> List.of("electronics");
            case "half-day" -> List.of("bass", "crappie", "white-bass-hybrids");
            default -> List.of("bass", "crappie");
        };
    }
    public static boolean seasonal(String type) { return Set.of("crappie", "white-bass-hybrids").contains(type); }
    public static String experienceLabel(String type) { return type.equals("white-bass-hybrids") ? typeLabel(type) : typeLabel(type) + " Fishing"; }
    public static String durationLabel(String id) {
        return switch (id) { case "full-day" -> "Full-Day"; case "electronics-setup" -> "Electronics Set-up"; default -> "Half-Day"; };
    }
    public static String typeLabel(String id) { return switch (id) { case "bass" -> "Bass"; case "electronics" -> "Electronics"; case "white-bass-hybrids" -> "White Bass / Hybrids"; default -> "Crappie"; }; }
}
