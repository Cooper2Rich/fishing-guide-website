package fishing;

import java.math.BigDecimal;
import java.util.*;
import java.util.stream.Collectors;
import static fishing.Html.*;
import static fishing.MerchPages.hidden;

/** Merchandise editing and lifecycle controls, rendered only after guide authentication. */
final class GuideMerchPage {
    static String render(Catalog catalog, String csrf, Map<String, String> fields, Map<String, String> errors, boolean saved) {
        SiteData.Product existing = catalog.data().product(fields.getOrDefault("id", "")).orElse(null);
        Map<String, String> values = new HashMap<>();
        if (existing != null) {
            values.put("id", existing.id()); values.put("name", existing.name()); values.put("description", existing.description());
            values.put("price", BigDecimal.valueOf(existing.cents(), 2).toPlainString()); values.put("colors", String.join(", ", existing.colors())); values.put("sizes", String.join(", ", existing.sizes()));
            if (existing.published()) values.put("published", "yes");
        }
        if (!errors.isEmpty()) values.remove("published");
        values.putAll(fields);
        List<String> removed = SiteData.list(fields.getOrDefault("remove", ""));
        String photos = existing == null ? "" : "<div class=\"guide-photo-grid\">" + existing.images().stream().map(image ->
            "<label class=\"guide-photo-option\"><img src=\"/guide/images/" + image + "\" alt=\"" + escape(existing.name()) + "\"><span><input type=\"checkbox\" name=\"remove\" value=\"" + image + "\""
                + (removed.contains(image) ? " checked" : "") + "> Remove photo</span></label>").collect(Collectors.joining()) + "</div>";
        String editor = "<section class=\"guide-editor-card\" id=\"merch-form\"><p class=\"eyebrow\">YOUR MERCHANDISE</p><h2>" + (existing == null ? "Add an item." : "Edit your item.")
            + "</h2><p>Set your price, add photos, and offer the colors and sizes your customers can choose.</p>" + GuidePages.errorSummary(errors)
            + (existing != null && existing.archived() ? "<p class=\"guide-save-notice\">This item is archived and hidden. Restore it to a draft before publishing again.</p>" : "")
            + "<form action=\"/guide/merch/save\" method=\"post\" enctype=\"multipart/form-data\">" + hidden("csrf", csrf) + hidden("id", values.getOrDefault("id", "")) + "<div class=\"form-grid\">"
            + "<div class=\"field\"><label for=\"merch-name\">Item name <span>Required</span></label><input id=\"merch-name\" name=\"name\" maxlength=\"80\" required value=\"" + escape(values.getOrDefault("name", "")) + "\"></div>"
            + "<div class=\"field\"><label for=\"merch-price\">Price <span>USD · Required</span></label><input type=\"number\" inputmode=\"decimal\" id=\"merch-price\" name=\"price\" min=\"0.01\" max=\"100000\" step=\"0.01\" required value=\"" + escape(values.getOrDefault("price", "")) + "\"></div>"
            + "<div class=\"field field-wide\"><label for=\"merch-description\">Description <span>Optional</span></label><textarea id=\"merch-description\" name=\"description\" rows=\"3\" maxlength=\"500\">" + escape(values.getOrDefault("description", "")) + "</textarea></div>"
            + optionField("colors", "Colors", "Black, White, Lime", values) + optionField("sizes", "Sizes", "S, M, L, XL, 2XL", values)
            + "<div class=\"field field-wide\"><label for=\"merch-photos\">" + (existing == null ? "Item photos <span>At least one required</span>" : "Add photos <span>Optional</span>") + "</label>" + photos
            + "<input type=\"file\" id=\"merch-photos\" name=\"photos\" accept=\"image/jpeg,image/png\" multiple" + (existing == null ? " required" : "")
            + "><p class=\"field-help\">Up to 6 photos per item. JPEG or PNG · 8 MB per photo · 24 MB per upload · 20 megapixels. The first kept photo is the cover. New photos are added after those you keep. Use photos you have permission to use."
            + (!errors.isEmpty() ? " Select any new files again before saving." : "") + "</p><p class=\"field-help\" data-upload-count aria-live=\"polite\"></p></div>"
            + "<div class=\"field field-wide guide-publish\"><label><input type=\"checkbox\" name=\"published\" value=\"yes\"" + (values.getOrDefault("published", "").equals("yes") ? " checked" : "")
            + "> Show this item on the public Merch page</label><p class=\"field-help\">Leave unchecked for a draft. Archived items stay hidden until restored.</p></div></div>"
            + "<div class=\"button-row\"><button class=\"button button-primary\" type=\"submit\">" + (existing == null ? "Save merchandise" : "Save item changes")
            + " ↗</button>" + (existing == null ? "" : "<a class=\"text-link\" href=\"/guide/merch#merch-form\">Add another item ↗</a>") + "</div></form></section>";
        List<SiteData.Product> products = catalog.data().products();
        String collection = collection("Your items.", products.stream().filter(p -> !p.archived()).toList(), csrf, false)
            + collection("Archived items.", products.stream().filter(SiteData.Product::archived).toList(), csrf, true);
        String content = existing != null || !errors.isEmpty() || products.isEmpty() ? editor + collection : collection + editor;
        return GuidePages.workspace("/guide/merch", "Merchandise.", "Manage your collection, options, and photos. Archive to hide an item, or delete it permanently.", content,
            saved ? "Merchandise updated." : "");
    }
    private static String optionField(String key, String label, String example, Map<String, String> values) {
        return "<div class=\"field\"><label for=\"merch-" + key + "\">" + label + " <span>Optional</span></label><input id=\"merch-" + key + "\" name=\"" + key + "\" maxlength=\"1200\" value=\"" + escape(values.getOrDefault(key, ""))
            + "\" placeholder=\"" + example + "\"><p class=\"field-help\">Separate choices with commas. Leave blank if this item has no " + (key.equals("colors") ? "color" : "size") + " options. One price applies to every option.</p></div>";
    }
    private static String collection(String title, List<SiteData.Product> products, String csrf, boolean archived) {
        String items = products.stream().map(p -> "<article class=\"guide-merch-item\"><img src=\"/guide/images/" + p.image() + "\" alt=\"" + escape(p.name()) + "\"><div><p class=\"pill\">"
            + (p.archived() ? "ARCHIVED · HIDDEN" : p.published() ? "ON YOUR WEBSITE" : "DRAFT · HIDDEN") + "</p><h3>" + escape(p.name()) + "</h3><p>" + p.price() + "</p><p class=\"field-help\">"
            + p.images().size() + " photo" + (p.images().size() == 1 ? "" : "s") + " · " + p.colors().size() + " colors · " + p.sizes().size() + " sizes</p><a class=\"text-link\" href=\"/guide/merch?id=" + p.id()
            + "#merch-form\">Edit item ↗</a><div class=\"guide-item-actions\"><form action=\"/guide/merch/action\" method=\"post\">" + hidden("csrf", csrf) + hidden("id", p.id()) + hidden("action", p.archived() ? "restore" : "archive")
            + "<button class=\"shop-inline-button\" type=\"submit\">" + (p.archived() ? "Restore as draft" : "Archive") + "</button></form><a class=\"danger-link\" href=\"/guide/merch/delete?id=" + p.id() + "\">Delete</a></div></div></article>").collect(Collectors.joining());
        return "<section class=\"guide-merch-collection\"><div class=\"section-heading\"><h2>" + title + "</h2>" + (archived ? "" : "<div class=\"button-row\"><a class=\"text-link\" href=\"/guide/merch#merch-form\">Add an item ↗</a><a class=\"text-link\" href=\"/merch\">View Merch page ↗</a></div>") + "</div>"
            + (items.isEmpty() ? "<div class=\"guide-empty\"><p>" + (archived ? "Archived items will appear here. You can restore them at any time." : "No active items yet. Add one above to get started.") + "</p></div>" : "<div class=\"guide-merch-list\">" + items + "</div>") + "</section>";
    }
    static String delete(SiteData.Product p, String csrf) {
        String body = "<section class=\"guide-editor-card\"><p class=\"eyebrow\">DELETE MERCHANDISE</p><h2>Delete “" + escape(p.name()) + "”?</h2><p>This removes the item from your collection and the public shop. It cannot be restored from the workspace. Existing order records keep their original item details.</p>"
            + "<p>To keep the item for later, use Archive instead.</p><form action=\"/guide/merch/action\" method=\"post\">" + hidden("csrf", csrf) + hidden("id", p.id()) + hidden("action", "delete")
            + "<label class=\"shop-acknowledge\"><input type=\"checkbox\" name=\"confirm\" value=\"yes\" required> Permanently delete this merchandise item.</label><div class=\"button-row\"><button class=\"button button-danger\" type=\"submit\">Delete item</button>"
            + "<a class=\"text-link\" href=\"/guide/merch\">Keep item</a></div></form></section>";
        return GuidePages.workspace("/guide/merch", "Delete item.", "Review the item before removing it.", body, "");
    }
}
