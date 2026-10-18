package fishing;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.*;

/** Bounded, volatile guide sessions for the loopback demo. */
final class GuideAccess {
    private static final String COOKIE = "guide_session";
    private static final int SESSION_SECONDS = 8 * 60 * 60;
    private final byte[] credentials;
    private final SecureRandom random = new SecureRandom();
    private final Map<String, Instant> sessions = new LinkedHashMap<>();

    GuideAccess(String password) {
        if (password == null || password.isBlank()) throw new IllegalArgumentException("Guide password must not be blank.");
        credentials = ("guide:" + password).getBytes(StandardCharsets.UTF_8);
    }

    synchronized boolean authorized(String cookies) {
        String token = token(cookies);
        Instant expires = sessions.get(token);
        if (expires == null) return false;
        if (expires.isAfter(Instant.now())) return true;
        sessions.remove(token);
        return false;
    }

    synchronized String signIn(String username, String password, String previousCookies) {
        byte[] supplied = (username + ":" + password).getBytes(StandardCharsets.UTF_8);
        if (!MessageDigest.isEqual(credentials, supplied) || !username.equals("guide")) return null;
        Instant now = Instant.now();
        sessions.values().removeIf(expires -> !expires.isAfter(now));
        sessions.remove(token(previousCookies));
        while (sessions.size() >= 128) sessions.remove(sessions.keySet().iterator().next());
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        sessions.put(token, now.plusSeconds(SESSION_SECONDS));
        return cookie(token, SESSION_SECONDS);
    }

    synchronized String signOut(String cookies) {
        sessions.remove(token(cookies));
        return cookie("", 0);
    }

    private static String token(String cookies) {
        if (cookies != null) for (String item : cookies.split(";")) {
            String[] pair = item.trim().split("=", 2);
            if (pair.length == 2 && pair[0].equals(COOKIE) && pair[1].matches("[A-Za-z0-9_-]{43}")) return pair[1];
        }
        return "";
    }

    private static String cookie(String token, int seconds) {
        return COOKIE + "=" + token + "; Path=/guide; HttpOnly; SameSite=Strict; Max-Age=" + seconds;
    }
}
