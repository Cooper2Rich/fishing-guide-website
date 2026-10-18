package fishing;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.regex.Pattern;

/** Bounded native HTML upload parsing; binary photo bytes are never decoded as text. */
final class MultipartForm {
    static final int PHOTO_LIMIT = 8 * 1024 * 1024;
    static final int BODY_LIMIT = 24 * 1024 * 1024 + 64 * 1024;
    record Form(Map<String, String> fields, List<byte[]> photos) {}
    static Form read(String contentType, InputStream input) throws IOException {
        if (contentType == null || !contentType.toLowerCase(Locale.ROOT).startsWith("multipart/form-data;"))
            throw new IllegalArgumentException("Use the guide’s photo upload form.");
        var boundaryMatch = Pattern.compile("(?:^|;)\\s*boundary=(?:\"([^\"]+)\"|([^;\\s]+))", Pattern.CASE_INSENSITIVE).matcher(contentType);
        if (!boundaryMatch.find()) throw new IllegalArgumentException("The upload boundary is missing. Select your photo again.");
        String boundary = boundaryMatch.group(1) != null ? boundaryMatch.group(1) : boundaryMatch.group(2);
        if (!boundary.matches("[A-Za-z0-9'()+_,./:=?-]{1,70}")) throw new IllegalArgumentException("Invalid upload format.");
        byte[] body = input.readNBytes(BODY_LIMIT + 1);
        if (body.length > BODY_LIMIT) throw new IllegalArgumentException("Keep the upload within 24 MB total, with each photo 8 MB or less.");
        byte[] marker = ("--" + boundary).getBytes(StandardCharsets.US_ASCII);
        byte[] delimiter = ("\r\n--" + boundary).getBytes(StandardCharsets.US_ASCII);
        byte[] headerEnd = "\r\n\r\n".getBytes(StandardCharsets.US_ASCII);
        int position = 0;
        Map<String, String> fields = new LinkedHashMap<>();
        List<byte[]> photos = new ArrayList<>();
        List<String> remove = new ArrayList<>();
        int count = 0;
        while (true) {
            if (!at(body, position, marker)) throw new IllegalArgumentException("Incomplete photo upload. Select the photo again.");
            position += marker.length;
            if (at(body, position, new byte[]{'-', '-'})) break;
            if (!at(body, position, new byte[]{13, 10}) || ++count > 32) throw new IllegalArgumentException("Invalid upload fields.");
            position += 2;
            int headersEnd = indexOf(body, headerEnd, position);
            if (headersEnd < 0 || headersEnd - position > 4096) throw new IllegalArgumentException("Invalid upload headers.");
            String headers = new String(body, position, headersEnd - position, StandardCharsets.ISO_8859_1);
            var disposition = Pattern.compile("(?im)^Content-Disposition:\\s*form-data;[^\\r\\n]*").matcher(headers);
            if (!disposition.find()) throw new IllegalArgumentException("Invalid upload field.");
            var nameMatch = Pattern.compile("(?:^|;)\\s*name=\"([A-Za-z]+)\"").matcher(disposition.group());
            if (!nameMatch.find()) throw new IllegalArgumentException("Missing upload field name.");
            String name = nameMatch.group(1);
            int valueStart = headersEnd + headerEnd.length;
            int valueEnd = indexOf(body, delimiter, valueStart);
            if (valueEnd < 0) throw new IllegalArgumentException("Incomplete photo upload. Select the photo again.");
            if (name.equals("photos") || name.equals("photo")) {
                int length = valueEnd - valueStart;
                if (length > PHOTO_LIMIT) throw new IllegalArgumentException("Choose a photo of 8 MB or less.");
                if (length > 0) photos.add(Arrays.copyOfRange(body, valueStart, valueEnd));
                if (photos.size() > 6) throw new IllegalArgumentException("Choose up to six photos per item.");
            } else if (name.equals("remove")) {
                if (valueEnd - valueStart > 50 || remove.size() >= 6) throw new IllegalArgumentException("Invalid photo removal.");
                String value = new String(body, valueStart, valueEnd - valueStart, StandardCharsets.US_ASCII);
                if (!SiteData.imageName(value) || remove.contains(value)) throw new IllegalArgumentException("Invalid photo removal.");
                remove.add(value);
            } else {
                if (!Set.of("csrf", "id", "name", "description", "price", "published", "colors", "sizes", "title", "transcript", "placeholder").contains(name) || valueEnd - valueStart > 4096)
                    throw new IllegalArgumentException("Invalid merchandise field.");
                String value = new String(body, valueStart, valueEnd - valueStart, StandardCharsets.UTF_8).trim();
                if (fields.putIfAbsent(name, value) != null) throw new IllegalArgumentException("Repeated merchandise field.");
            }
            position = valueEnd + 2;
        }
        fields.put("remove", String.join(",", remove));
        return new Form(Map.copyOf(fields), List.copyOf(photos));
    }
    private static boolean at(byte[] body, int start, byte[] pattern) {
        if (start < 0 || start + pattern.length > body.length) return false;
        for (int i = 0; i < pattern.length; i++) if (body[start + i] != pattern[i]) return false;
        return true;
    }
    private static int indexOf(byte[] body, byte[] pattern, int start) {
        for (int i = start; i <= body.length - pattern.length; i++) if (at(body, i, pattern)) return i;
        return -1;
    }
}
