package fishing;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Map;

final class Html {
    private Html() {}
    static String escape(String value) {
        return value == null ? "" : value.replace("&", "&amp;").replace("<", "&lt;")
            .replace(">", "&gt;").replace("\"", "&quot;").replace("'", "&#39;");
    }
    /** Tokens are replaced in one pass so visitor text cannot become another token. */
    static String template(String name, Map<String, String> values) {
        try (InputStream stream = Html.class.getResourceAsStream("/templates/" + name + ".html")) {
            if (stream == null) throw new FileNotFoundException(name);
            String source = new String(stream.readAllBytes(), StandardCharsets.UTF_8);
            var matcher = java.util.regex.Pattern.compile("\\{\\{([A-Za-z]+)\\}\\}").matcher(source);
            StringBuilder result = new StringBuilder();
            while (matcher.find()) {
                if (!values.containsKey(matcher.group(1))) throw new IllegalArgumentException("Missing template value: " + matcher.group(1));
                matcher.appendReplacement(result, java.util.regex.Matcher.quoteReplacement(values.get(matcher.group(1))));
            }
            matcher.appendTail(result);
            return result.toString();
        } catch (IOException e) { throw new UncheckedIOException(e); }
    }
    static String link(String path, String label) { return "<a href=\"" + escape(path) + "\">" + escape(label) + "</a>"; }
}
