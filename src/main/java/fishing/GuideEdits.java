package fishing;

import java.io.*;
import java.math.BigDecimal;
import java.util.*;
import javax.imageio.ImageIO;

/** Validates guide input before touching the saved settings or upload directory. */
final class GuideEdits {
    private final SiteData data;
    GuideEdits(SiteData data) { this.data = data; }
    Map<String, String> prices(Map<String, String> fields) throws IOException {
        Map<String, String> errors = new LinkedHashMap<>();
        Map<String, Integer> prices = new LinkedHashMap<>();
        for (var field : SiteData.PRICE_FIELDS) {
            String value = fields.getOrDefault(field.key(), "");
            try {
                if (!value.matches("[0-9]{1,6}")) throw new NumberFormatException();
                int amount = Integer.parseInt(value);
                if (amount < field.minimum() || amount > 100_000) throw new NumberFormatException();
                prices.put(field.key(), amount);
            } catch (NumberFormatException e) { errors.put(field.key(), field.label() + ": enter a whole-dollar amount between " + field.minimum() + " and 100,000."); }
        }
        if (errors.isEmpty()) data.savePrices(prices);
        return Map.copyOf(errors);
    }
    Map<String, String> merchandise(Map<String, String> fields, List<byte[]> uploads) throws IOException {
        Map<String, String> errors = new LinkedHashMap<>();
        String id = fields.getOrDefault("id", "");
        String name = fields.getOrDefault("name", "");
        String description = fields.getOrDefault("description", "");
        if (!id.isEmpty() && data.product(id).isEmpty()) errors.put("id", "That item could not be found. Open Merchandise to add a new item.");
        if (id.isEmpty() && data.products().size() >= 100) errors.put("id", "This demo supports 100 items. Update an existing item to continue.");
        if (name.isBlank() || name.length() > 80) errors.put("name", "Enter an item name of 1 to 80 characters.");
        if (description.length() > 500) errors.put("description", "Keep the description within 500 characters.");
        int cents = 0;
        try {
            String value = fields.getOrDefault("price", "");
            if (!value.matches("[0-9]{1,6}(?:\\.[0-9]{1,2})?")) throw new NumberFormatException();
            cents = new BigDecimal(value).movePointRight(2).intValueExact();
            if (cents < 1 || cents > 10_000_000) throw new NumberFormatException();
        } catch (ArithmeticException | NumberFormatException e) { errors.put("price", "Enter a USD price from $0.01 to $100,000, using at most two decimal places."); }
        List<String> colors = List.of(), sizes = List.of(), remove = SiteData.list(fields.getOrDefault("remove", ""));
        try { colors = SiteData.options(fields.getOrDefault("colors", "")); } catch (IllegalArgumentException e) { errors.put("colors", "Colors: " + e.getMessage()); }
        try { sizes = SiteData.options(fields.getOrDefault("sizes", "")); } catch (IllegalArgumentException e) { errors.put("sizes", "Sizes: " + e.getMessage()); }
        SiteData.Product previous = data.product(id).orElse(null);
        List<String> existing = previous == null ? List.of() : previous.images();
        int imageCount = existing.size() - remove.size() + uploads.size();
        if (!existing.containsAll(remove)) errors.put("photo", "Refresh this item before changing its photos.");
        if (imageCount < 1 || imageCount > 6) errors.put("photo", "Keep between one and six photos. New uploads are added after the photos you keep.");
        List<SiteData.Photo> photos = new ArrayList<>();
        for (byte[] photo : uploads) {
            try { photos.add(new SiteData.Photo(photo, photoExtension(photo))); }
            catch (IOException | IllegalArgumentException e) { errors.put("photo", "Use valid JPEG or PNG photos, each up to 8 MB and 20 megapixels."); }
        }
        if (errors.isEmpty()) data.saveProduct(id, name, description, cents, fields.getOrDefault("published", "").equals("yes"), colors, sizes, remove, photos);
        return Map.copyOf(errors);
    }
    Map<String, String> testimonial(Map<String, String> fields, List<byte[]> uploads) throws IOException {
        Map<String, String> errors = new LinkedHashMap<>();
        String id = fields.getOrDefault("id", ""), title = fields.getOrDefault("title", ""), transcript = fields.getOrDefault("transcript", "");
        if (!id.isEmpty() && data.testimonial(id).isEmpty()) errors.put("id", "That testimonial no longer exists. Choose an entry from Testimonials.");
        if (id.isEmpty() && data.testimonials().size() >= 100) errors.put("id", "The demo supports 100 testimonials. Edit an existing entry to continue.");
        if (title.isBlank() || title.length() > 80) errors.put("title", "Enter a client name or story title, up to 80 characters.");
        if (transcript.isBlank() || transcript.length() > 500) errors.put("transcript", "Enter a short caption or transcript, up to 500 characters.");
        if (uploads.size() > 1 || (id.isEmpty() && uploads.isEmpty())) errors.put("photo", "Each testimonial needs exactly one photo. Choose one JPEG or PNG.");
        SiteData.Photo photo = null;
        if (uploads.size() == 1) try { photo = new SiteData.Photo(uploads.getFirst(), photoExtension(uploads.getFirst())); }
        catch (IOException | IllegalArgumentException e) { errors.put("photo", "Use a valid JPEG or PNG, up to 8 MB and 20 megapixels."); }
        if (errors.isEmpty()) data.saveTestimonial(id, title, transcript, fields.getOrDefault("published", "").equals("yes"), fields.getOrDefault("placeholder", "").equals("yes"), photo);
        return Map.copyOf(errors);
    }
    private static String photoExtension(byte[] bytes) throws IOException {
        if (bytes.length > MultipartForm.PHOTO_LIMIT) throw new IllegalArgumentException("Photo too large");
        try (var input = ImageIO.createImageInputStream(new ByteArrayInputStream(bytes))) {
            var readers = ImageIO.getImageReaders(input);
            if (!readers.hasNext()) throw new IOException("Unknown image format");
            var reader = readers.next();
            try {
                reader.setInput(input, true, true);
                String format = reader.getFormatName().toLowerCase(Locale.ROOT);
                if (!Set.of("jpeg", "png").contains(format)) throw new IOException("Unsupported image format");
                int width = reader.getWidth(0), height = reader.getHeight(0);
                if (width < 1 || height < 1 || width > 8000 || height > 8000 || (long) width * height > 20_000_000) throw new IOException("Image dimensions too large");
                var decoded = reader.read(0);
                if (decoded == null) throw new IOException("Unreadable image");
                decoded.flush();
                return format.equals("jpeg") ? "jpg" : "png";
            } finally { reader.dispose(); }
        }
    }
}
