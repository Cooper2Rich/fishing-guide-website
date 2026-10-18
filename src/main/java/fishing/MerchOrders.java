package fishing;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.time.Instant;
import java.util.*;

/** Unpaid order snapshots are private local records, independent of the volatile trip inbox. */
final class MerchOrders {
    static final List<String> STATUSES = List.of("New", "Contacted", "Completed", "Cancelled");
    record Line(String productId, String name, int cents, int quantity, String color, String size) {
        long total() { return (long) cents * quantity; }
        String options() { return String.join(" · ", java.util.stream.Stream.of(color, size).filter(s -> !s.isEmpty()).toList()); }
    }
    record Order(String id, String checkoutKey, Instant created, String name, String email, String phone,
                 String notes, List<Line> lines, String status) {
        Order { lines = List.copyOf(lines); }
        long total() { return lines.stream().mapToLong(Line::total).sum(); }
        String reference() { return id.substring(0, 8).toUpperCase(Locale.ROOT); }
    }
    private final Path directory;
    private volatile List<Order> orders;
    MerchOrders(Path directory) throws IOException {
        this.directory = directory;
        orders = load();
    }
    List<Order> all() { return orders.reversed(); }
    Optional<Order> find(String id) { return orders.stream().filter(o -> o.id().equals(id)).findFirst(); }
    synchronized Order accept(String key, Map<String, String> fields, List<Line> lines) throws IOException {
        var previous = orders.stream().filter(o -> o.checkoutKey().equals(key)).findFirst();
        if (previous.isPresent()) return previous.get();
        if (orders.size() >= 2000) throw new IllegalArgumentException("The order inbox is full. Please call me to order.");
        UUID.fromString(key);
        if (lines.isEmpty() || lines.size() > 20 || !contactErrors(fields).isEmpty()) throw new IllegalArgumentException("Check your order details.");
        Order order = new Order(UUID.randomUUID().toString(), key, Instant.now(), fields.get("name"), fields.get("email"), fields.get("phone"),
            fields.getOrDefault("notes", ""), lines, "New");
        List<Order> next = new ArrayList<>(orders); next.add(order); commit(next);
        return order;
    }
    synchronized void status(String id, String status) throws IOException {
        Order o = find(id).orElseThrow(() -> new IllegalArgumentException("Order not found."));
        if (!STATUSES.contains(status)) throw new IllegalArgumentException("Choose a valid order status.");
        List<Order> next = new ArrayList<>(orders);
        next.set(next.indexOf(o), new Order(o.id(), o.checkoutKey(), o.created(), o.name(), o.email(), o.phone(), o.notes(), o.lines(), status));
        commit(next);
    }
    static Map<String, String> contactErrors(Map<String, String> fields) {
        Map<String, String> errors = new LinkedHashMap<>();
        String name = fields.getOrDefault("name", ""), email = fields.getOrDefault("email", ""), phone = fields.getOrDefault("phone", "");
        if (name.isBlank() || name.length() > 100) errors.put("name", "Enter your name, up to 100 characters.");
        if (email.length() > 254 || !email.matches("[^\\s@]+@[^\\s@]+\\.[^\\s@]+")) errors.put("email", "Enter a valid email address.");
        long digits = phone.chars().filter(Character::isDigit).count();
        if (phone.length() > 40 || digits < 7 || !phone.matches("[+0-9(). xX-]+")) errors.put("phone", "Enter a phone number where I can reach you, including the area code.");
        if (fields.getOrDefault("notes", "").length() > 1000) errors.put("notes", "Keep your notes within 1,000 characters.");
        return Map.copyOf(errors);
    }
    private List<Order> load() throws IOException {
        if (directory == null || !Files.exists(directory.resolve("orders.properties"))) return List.of();
        Properties p = new Properties();
        try (var reader = Files.newBufferedReader(directory.resolve("orders.properties"), StandardCharsets.UTF_8)) { p.load(reader); }
        try {
            List<Order> loaded = new ArrayList<>();
            for (String id : SiteData.list(p.getProperty("order.ids", ""))) {
                UUID.fromString(id); String prefix = "order." + id + ".";
                String key = p.getProperty(prefix + "checkout"); UUID.fromString(key);
                Map<String, String> fields = new HashMap<>();
                for (String field : List.of("name", "email", "phone", "notes")) fields.put(field, p.getProperty(prefix + field, ""));
                String status = p.getProperty(prefix + "status");
                int count = Integer.parseInt(p.getProperty(prefix + "count"));
                if (count < 1 || count > 20 || !STATUSES.contains(status) || !contactErrors(fields).isEmpty()) throw new IllegalArgumentException("Invalid order");
                List<Line> lines = new ArrayList<>();
                for (int i = 0; i < count; i++) {
                    String f = prefix + "line." + i + ".";
                    String productId = p.getProperty(f + "id"); UUID.fromString(productId);
                    int cents = Integer.parseInt(p.getProperty(f + "cents")), quantity = Integer.parseInt(p.getProperty(f + "quantity"));
                    String name = p.getProperty(f + "name"), color = p.getProperty(f + "color", ""), size = p.getProperty(f + "size", "");
                    if (cents < 1 || cents > 10_000_000 || quantity < 1 || quantity > 20 || name == null || name.isBlank() || name.length() > 80
                        || color.length() > 40 || size.length() > 40) throw new IllegalArgumentException("Invalid order item");
                    lines.add(new Line(productId, name, cents, quantity, color, size));
                }
                loaded.add(new Order(id, key, Instant.parse(p.getProperty(prefix + "created")), fields.get("name"), fields.get("email"), fields.get("phone"), fields.get("notes"), lines, status));
            }
            if (loaded.size() > 2000) throw new IllegalArgumentException("Too many orders");
            return List.copyOf(loaded);
        } catch (RuntimeException e) { throw new IOException("Unable to load saved merchandise orders. Existing records have been preserved.", e); }
    }
    private void commit(List<Order> next) throws IOException {
        if (directory != null) {
            Properties p = new Properties();
            p.setProperty("order.ids", String.join(",", next.stream().map(Order::id).toList()));
            for (Order o : next) {
                String f = "order." + o.id() + ".";
                p.setProperty(f + "checkout", o.checkoutKey()); p.setProperty(f + "created", o.created().toString());
                p.setProperty(f + "name", o.name()); p.setProperty(f + "email", o.email()); p.setProperty(f + "phone", o.phone());
                p.setProperty(f + "notes", o.notes()); p.setProperty(f + "status", o.status()); p.setProperty(f + "count", Integer.toString(o.lines().size()));
                for (int i = 0; i < o.lines().size(); i++) {
                    Line line = o.lines().get(i); String l = f + "line." + i + ".";
                    p.setProperty(l + "id", line.productId()); p.setProperty(l + "name", line.name()); p.setProperty(l + "cents", Integer.toString(line.cents()));
                    p.setProperty(l + "quantity", Integer.toString(line.quantity())); p.setProperty(l + "color", line.color()); p.setProperty(l + "size", line.size());
                }
            }
            Path temporary = Files.createTempFile(directory, "orders-", ".tmp");
            try {
                try (var writer = Files.newBufferedWriter(temporary, StandardCharsets.UTF_8)) { p.store(writer, "Private unpaid merchandise orders"); }
                Files.move(temporary, directory.resolve("orders.properties"), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } finally {
                try { Files.deleteIfExists(temporary); }
                catch (IOException e) { System.err.println("A temporary merchandise-order file could not be cleaned up."); }
            }
        }
        orders = List.copyOf(next);
    }
}
