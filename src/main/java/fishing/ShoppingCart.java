package fishing;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.time.Instant;
import java.util.*;

/** Separate customer sessions; only current server catalog prices and valid options enter an order. */
final class ShoppingCart {
    private static final int SECONDS = 24 * 60 * 60;
    record Choice(String productId, String color, String size) {}
    record Entry(String key, Choice choice, int quantity) {}
    record Item(Entry entry, SiteData.Product product, String problem) {
        boolean valid() { return problem.isEmpty(); }
        long total() { return valid() ? (long) product.cents() * entry.quantity() : 0; }
    }
    record Quote(List<Item> items, String fingerprint) {
        long total() { return items.stream().mapToLong(Item::total).sum(); }
        boolean ready() { return !items.isEmpty() && items.stream().allMatch(Item::valid); }
        int count() { return items.stream().mapToInt(i -> i.entry().quantity()).sum(); }
        List<MerchOrders.Line> lines() { return items.stream().map(i -> new MerchOrders.Line(i.product().id(), i.product().name(), i.product().cents(), i.entry().quantity(), i.entry().choice().color(), i.entry().choice().size())).toList(); }
    }
    static final class Session {
        final String token, csrf = randomToken();
        final Instant expires = Instant.now().plusSeconds(SECONDS);
        final Map<String, Entry> entries = new LinkedHashMap<>();
        final Map<String, String> completed = new LinkedHashMap<>();
        String checkoutKey = UUID.randomUUID().toString();
        Session(String token) { this.token = token; }
    }
    record Visit(Session session, String cookie) {}
    private final Map<String, Session> sessions = new LinkedHashMap<>();
    private final SiteData data;
    private final MerchOrders orders;
    ShoppingCart(SiteData data, MerchOrders orders) { this.data = data; this.orders = orders; }
    synchronized Visit visit(String cookies) {
        String token = "";
        if (cookies != null) for (String item : cookies.split(";")) {
            String[] pair = item.trim().split("=", 2);
            if (pair.length == 2 && pair[0].equals("merch_cart") && pair[1].matches("[A-Za-z0-9_-]{43}")) token = pair[1];
        }
        Instant now = Instant.now(); sessions.values().removeIf(s -> !s.expires.isAfter(now));
        Session existing = sessions.get(token);
        if (existing != null) return new Visit(existing, "");
        while (sessions.size() >= 512) sessions.remove(sessions.keySet().iterator().next());
        Session created = new Session(randomToken()); sessions.put(created.token, created);
        return new Visit(created, "merch_cart=" + created.token + "; Path=/; HttpOnly; SameSite=Strict; Max-Age=" + SECONDS);
    }
    static boolean validCsrf(Session s, String supplied) {
        return supplied != null && MessageDigest.isEqual(s.csrf.getBytes(StandardCharsets.US_ASCII), supplied.getBytes(StandardCharsets.UTF_8));
    }
    void add(Session s, Map<String, String> fields) {
        synchronized (s) {
            SiteData.Product p = data.product(fields.getOrDefault("id", "")).filter(SiteData.Product::available)
                .orElseThrow(() -> new IllegalArgumentException("That item is no longer available. Please choose another item."));
            String color = fields.getOrDefault("color", ""), size = fields.getOrDefault("size", "");
            if (!option(p.colors(), color) || !option(p.sizes(), size)) throw new IllegalArgumentException("Choose the available color and size for this item.");
            int count = quantity(fields.getOrDefault("quantity", "1"), false);
            Choice choice = new Choice(p.id(), color, size);
            Entry previous = s.entries.values().stream().filter(e -> e.choice().equals(choice)).findFirst().orElse(null);
            if (previous == null && s.entries.size() >= 20) throw new IllegalArgumentException("Your cart holds up to 20 different selections. Remove one to continue.");
            if (previous != null && previous.quantity() + count > 20) throw new IllegalArgumentException("Choose up to 20 of each selection.");
            String key = previous == null ? UUID.randomUUID().toString() : previous.key();
            s.entries.put(key, new Entry(key, choice, count + (previous == null ? 0 : previous.quantity())));
        }
    }
    void update(Session s, Map<String, String> fields) {
        synchronized (s) {
            String key = fields.getOrDefault("line", "");
            Entry previous = s.entries.get(key);
            if (previous == null) throw new IllegalArgumentException("That cart selection is no longer present.");
            int count = fields.getOrDefault("action", "").equals("remove") ? 0 : quantity(fields.getOrDefault("quantity", ""), true);
            if (count == 0) s.entries.remove(key); else s.entries.put(key, new Entry(key, previous.choice(), count));
        }
    }
    Quote quote(Session s) {
        synchronized (s) {
            Map<String, SiteData.Product> products = new HashMap<>(); data.products().forEach(p -> products.put(p.id(), p));
            List<Item> items = new ArrayList<>();
            for (Entry entry : s.entries.values()) {
                SiteData.Product p = products.get(entry.choice().productId());
                String problem = p == null || !p.available() ? "This item is no longer available. Remove it to continue."
                    : !option(p.colors(), entry.choice().color()) || !option(p.sizes(), entry.choice().size()) ? "These options have changed. Remove this selection and choose again." : "";
                items.add(new Item(entry, p, problem));
            }
            // Length-prefixed fields avoid ambiguous user-entered names/options in the fingerprint.
            try {
                var bytes = new ByteArrayOutputStream(); var output = new DataOutputStream(bytes);
                for (Item i : items) {
                    output.writeUTF(i.entry().key()); output.writeInt(i.entry().quantity()); output.writeUTF(i.problem());
                    if (i.product() != null) { output.writeUTF(i.product().id()); output.writeUTF(i.product().name()); output.writeInt(i.product().cents()); }
                    output.writeUTF(i.entry().choice().color()); output.writeUTF(i.entry().choice().size());
                }
                return new Quote(List.copyOf(items), HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes.toByteArray())));
            } catch (IOException | NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
        }
    }
    MerchOrders.Order checkout(Session s, Map<String, String> fields) throws IOException {
        synchronized (s) {
            String key = fields.getOrDefault("checkout", "");
            if (s.completed.containsKey(key)) return orders.find(s.completed.get(key)).orElseThrow();
            if (!key.equals(s.checkoutKey)) throw new IllegalArgumentException("Reopen checkout before sending your order.");
            Quote quote = quote(s);
            if (!quote.ready()) throw new IllegalArgumentException("Review your cart and remove unavailable items before checkout.");
            if (!quote.fingerprint().equals(fields.get("quote"))) throw new IllegalArgumentException("Your cart or an item’s price changed. Review the updated subtotal below and submit again to confirm it.");
            MerchOrders.Order order = orders.accept(key, fields, quote.lines());
            s.completed.put(key, order.id());
            while (s.completed.size() > 20) s.completed.remove(s.completed.keySet().iterator().next());
            s.entries.clear(); s.checkoutKey = UUID.randomUUID().toString();
            return order;
        }
    }
    Optional<MerchOrders.Order> receipt(Session s, String id) { synchronized (s) { return s.completed.containsValue(id) ? orders.find(id) : Optional.empty(); } }
    private static boolean option(List<String> choices, String value) { return choices.isEmpty() ? value.isEmpty() : choices.contains(value); }
    private static int quantity(String value, boolean zero) {
        if (!value.matches("[0-9]{1,2}")) throw new IllegalArgumentException("Enter a quantity from " + (zero ? "0" : "1") + " to 20.");
        int count = Integer.parseInt(value);
        if (count < (zero ? 0 : 1) || count > 20) throw new IllegalArgumentException("Choose up to 20 of each selection.");
        return count;
    }
    private static String randomToken() { byte[] bytes = new byte[32]; new SecureRandom().nextBytes(bytes); return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes); }
}
