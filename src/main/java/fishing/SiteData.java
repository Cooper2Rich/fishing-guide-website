package fishing;

import java.io.*;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;

/** Persistent guide-managed content. Publish state only after the atomic disk write succeeds. */
final class SiteData {
    record PriceField(String key, String label, String description, int minimum) {}
    static final List<PriceField> PRICE_FIELDS = List.of(
        new PriceField("package.half-day.price", "Half-day fishing", "Bass and crappie · 2 anglers included", 1),
        new PriceField("package.full-day.price", "Full-day fishing", "Bass and crappie · 2 anglers included", 1),
        new PriceField("package.half-day.white-bass-hybrids.price", "White Bass / Hybrids", "Half-day · 2 anglers included", 1),
        new PriceField("package.electronics-setup.price", "Electronics set-up", "Personal appointment on the customer’s boat", 1),
        new PriceField("party.extra-one", "One additional angler", "Added to the fishing trip’s base price", 0),
        new PriceField("party.extra-two", "Two additional anglers", "Total added for both extra anglers", 0));
    record Product(String id, String name, String description, int cents, List<String> images,
                   List<String> colors, List<String> sizes, boolean published, boolean archived) {
        Product { images = List.copyOf(images); colors = List.copyOf(colors); sizes = List.copyOf(sizes); }
        String image() { return images.getFirst(); }
        boolean available() { return published && !archived; }
        String price() { return "$" + BigDecimal.valueOf(cents, 2).toPlainString() + " USD"; }
    }
    record Photo(byte[] bytes, String extension) {}
    record State(Map<String, Integer> prices, List<Product> products) {
        State { prices = Map.copyOf(prices); products = List.copyOf(products); }
    }
    private final Path directory;
    private volatile State state;

    private SiteData(Path directory, State state) { this.directory = directory; this.state = state; }
    Path directory() { return directory; }
    static SiteData memory() { return new SiteData(null, new State(Map.of(), List.of())); }
    static SiteData open(Path directory) throws IOException {
        Path root = directory.toAbsolutePath().normalize();
        Files.createDirectories(root.resolve("uploads"));
        Path file = root.resolve("site.properties");
        if (!Files.exists(file)) return new SiteData(root, new State(Map.of(), List.of()));
        Properties data = new Properties();
        try (var reader = Files.newBufferedReader(file, StandardCharsets.UTF_8)) { data.load(reader); }
        try {
            Map<String, Integer> prices = new LinkedHashMap<>();
            for (var field : PRICE_FIELDS) if (data.containsKey(field.key())) {
                int value = Integer.parseInt(data.getProperty(field.key()));
                if (value < field.minimum() || value > 100_000) throw new IllegalArgumentException("Invalid stored trip price");
                prices.put(field.key(), value);
            }
            List<Product> products = new ArrayList<>();
            for (String id : data.getProperty("merch.ids", "").split(",")) {
                if (id.isEmpty()) continue;
                UUID.fromString(id);
                String prefix = "merch." + id + ".";
                String name = data.getProperty(prefix + "name", "");
                String description = data.getProperty(prefix + "description", "");
                int cents = Integer.parseInt(data.getProperty(prefix + "cents"));
                // Original one-photo records load without changing or discarding their uploads.
                List<String> images = list(data.getProperty(prefix + "images", data.getProperty(prefix + "image", "")));
                List<String> colors = options(data.getProperty(prefix + "colors", ""));
                List<String> sizes = options(data.getProperty(prefix + "sizes", ""));
                if (name.isBlank() || name.length() > 80 || description.length() > 500 || cents < 1 || cents > 10_000_000
                    || images.isEmpty() || images.size() > 6 || images.stream().anyMatch(image -> !imageName(image)))
                    throw new IllegalArgumentException("Invalid stored merchandise");
                for (String image : images) if (!Files.isRegularFile(root.resolve("uploads").resolve(image))) throw new IOException("Merchandise photo is missing: " + image);
                products.add(new Product(id, name, description, cents, images, colors, sizes,
                    Boolean.parseBoolean(data.getProperty(prefix + "published", "false")), Boolean.parseBoolean(data.getProperty(prefix + "archived", "false"))));
            }
            if (products.size() > 100) throw new IllegalArgumentException("Too many merchandise items");
            return new SiteData(root, new State(prices, products));
        } catch (IllegalArgumentException e) { throw new IOException("Unable to load saved guide settings. Existing data has been preserved.", e); }
    }
    Optional<Integer> price(String key) { return Optional.ofNullable(state.prices().get(key)); }
    List<Product> products() { return state.products(); }
    Optional<Product> product(String id) { return state.products().stream().filter(p -> p.id().equals(id)).findFirst(); }
    List<Product> published() { return state.products().stream().filter(Product::available).toList(); }
    static List<String> list(String value) { return value.isBlank() ? List.of() : Arrays.stream(value.split("[,\\r\\n]", -1)).map(String::trim).filter(s -> !s.isEmpty()).toList(); }
    static List<String> options(String value) {
        List<String> values = list(value);
        if (values.size() > 20 || values.stream().anyMatch(s -> s.length() > 40 || s.chars().anyMatch(Character::isISOControl))
            || values.stream().map(s -> s.toLowerCase(Locale.ROOT)).distinct().count() != values.size())
            throw new IllegalArgumentException("Use up to 20 different choices, each 40 characters or fewer, separated by commas.");
        return values;
    }
    static boolean imageName(String name) { return name != null && name.matches("[a-f0-9-]{36}\\.(jpg|png)"); }
    boolean publicImage(String name) { return published().stream().anyMatch(p -> p.images().contains(name)); }
    boolean knownImage(String name) { return products().stream().anyMatch(p -> p.images().contains(name)); }
    byte[] image(String name) throws IOException {
        if (directory == null || !imageName(name)) throw new FileNotFoundException("Photo not found");
        return Files.readAllBytes(directory.resolve("uploads").resolve(name));
    }
    synchronized void savePrices(Map<String, Integer> values) throws IOException {
        for (var field : PRICE_FIELDS) {
            Integer value = values.get(field.key());
            if (value == null || value < field.minimum() || value > 100_000) throw new IllegalArgumentException("Invalid price");
        }
        commit(new State(values, state.products()));
    }
    synchronized void saveProduct(String id, String name, String description, int cents, boolean published,
                                  List<String> colors, List<String> sizes, List<String> remove, List<Photo> photos) throws IOException {
        Product previous = id.isEmpty() ? null : product(id).orElseThrow(() -> new IllegalArgumentException("Item not found"));
        if (previous == null && state.products().size() >= 100) throw new IllegalArgumentException("This demo supports up to 100 merchandise items. Update an existing item to continue.");
        if (directory == null) throw new IOException("Photo storage requires the application’s local data directory.");
        String itemId = previous == null ? UUID.randomUUID().toString() : previous.id();
        List<String> images = new ArrayList<>(previous == null ? List.of() : previous.images());
        if (!images.containsAll(remove)) throw new IllegalArgumentException("Refresh this item before changing its photos.");
        images.removeAll(remove);
        if (images.size() + photos.size() < 1 || images.size() + photos.size() > 6) throw new IllegalArgumentException("Keep between one and six photos per item.");
        List<Path> created = new ArrayList<>();
        try {
            for (Photo photo : photos) {
                String image = UUID.randomUUID() + "." + photo.extension();
                if (!imageName(image)) throw new IllegalArgumentException("Choose JPEG or PNG photos.");
                Path file = directory.resolve("uploads").resolve(image);
                Files.write(file, photo.bytes(), StandardOpenOption.CREATE_NEW); created.add(file); images.add(image);
            }
            List<Product> products = new ArrayList<>(state.products());
            Product updated = new Product(itemId, name, description, cents, images, colors, sizes, published, previous != null && previous.archived());
            if (previous == null) products.add(updated); else products.set(products.indexOf(previous), updated);
            commit(new State(state.prices(), products));
        } catch (IOException | RuntimeException e) {
            for (Path file : created) try { Files.deleteIfExists(file); } catch (IOException cleanup) { e.addSuppressed(cleanup); }
            throw e;
        }
        // Previous photos remain on disk for recovery, but only current, published photos are public.
    }
    synchronized void changeProduct(String id, String action) throws IOException {
        Product p = product(id).orElseThrow(() -> new IllegalArgumentException("That merchandise item no longer exists."));
        List<Product> products = new ArrayList<>(state.products());
        if (action.equals("delete")) products.remove(p);
        else if (Set.of("archive", "restore").contains(action)) products.set(products.indexOf(p),
            new Product(p.id(), p.name(), p.description(), p.cents(), p.images(), p.colors(), p.sizes(),
                action.equals("restore") ? false : p.published(), action.equals("archive")));
        else throw new IllegalArgumentException("Unknown merchandise action.");
        commit(new State(state.prices(), products));
    }
    private void commit(State next) throws IOException {
        if (directory != null) {
            Properties data = new Properties();
            next.prices().forEach((key, value) -> data.setProperty(key, value.toString()));
            data.setProperty("merch.ids", String.join(",", next.products().stream().map(Product::id).toList()));
            for (Product p : next.products()) {
                String prefix = "merch." + p.id() + ".";
                data.setProperty(prefix + "name", p.name()); data.setProperty(prefix + "description", p.description());
                data.setProperty(prefix + "cents", Integer.toString(p.cents())); data.setProperty(prefix + "image", p.image());
                data.setProperty(prefix + "published", Boolean.toString(p.published()));
                data.setProperty(prefix + "images", String.join(",", p.images()));
                data.setProperty(prefix + "colors", String.join(",", p.colors())); data.setProperty(prefix + "sizes", String.join(",", p.sizes()));
                data.setProperty(prefix + "archived", Boolean.toString(p.archived()));
            }
            Path temporary = Files.createTempFile(directory, "site-", ".tmp");
            try {
                try (var writer = Files.newBufferedWriter(temporary, StandardCharsets.UTF_8)) { data.store(writer, "Tyson Rich Outdoors guide settings"); }
                try { Files.move(temporary, directory.resolve("site.properties"), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING); }
                catch (AtomicMoveNotSupportedException e) { throw new IOException("Settings storage must support atomic file replacement.", e); }
            } finally {
                try { Files.deleteIfExists(temporary); }
                catch (IOException e) { System.err.println("A temporary guide-settings file could not be cleaned up."); }
            }
        }
        state = next;
    }
}
