package com.jagwey.rei.companion;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

/** Talks to the Rei 3 server on this PC: USB (adb reverse) or multi-host LAN, with the dashboard token. */
final class Api {
    static final String BASE = "http://127.0.0.1:7777";

    static String base(Context context) {
        return context.getSharedPreferences("rei", 0).getString("server_url", BASE);
    }

    static void setBase(Context context, String normalizedUrl) {
        if (normalizedUrl == null || normalizedUrl.trim().isEmpty()) return;
        context.getSharedPreferences("rei", 0).edit().putString("server_url", normalizedUrl.trim()).apply();
    }

    static String normalizeBaseUrl(String raw) throws Exception {
        String address = raw == null ? "" : raw.trim();
        if (address.isEmpty()) address = BASE;
        if (!address.contains("://")) address = "http://" + address;
        URL url = new URL(address);
        String protocol = url.getProtocol();
        if (!protocol.equals("http") && !protocol.equals("https")) throw new Exception("Sadece http veya https desteklenir.");
        if (url.getUserInfo() != null) throw new Exception("Adres içinde kullanıcı bilgisi olamaz.");
        String hostPart = url.getHost();
        if (hostPart == null || hostPart.isEmpty()) throw new Exception("Sunucu adresi geçersiz.");
        if (hostPart.contains(":")) hostPart = "[" + hostPart + "]";
        int portNum = url.getPort();
        int finalPort = portNum == -1 ? (protocol.equals("https") ? 443 : 7777) : portNum;
        return protocol + "://" + hostPart + ":" + finalPort;
    }

    static void configure(Context context, String address, String ignoredPin) throws Exception {
        applyLink(context, address, null);
    }

    static void applyLink(Context context, String address, String token) throws Exception {
        address = address == null ? "" : address.trim();
        token = token == null ? "" : token.trim();
        if (address.isEmpty()) address = BASE;
        LinkedHashSet<String> candidates = new LinkedHashSet<>();
        if (address.startsWith("rei://")) {
            Uri uri = Uri.parse(address);
            String host = uri.getQueryParameter("host");
            String port = uri.getQueryParameter("port");
            String hostsCsv = uri.getQueryParameter("hosts");
            if (token.isEmpty()) token = uri.getQueryParameter("token");
            if (token != null) token = token.trim();
            if (host == null || host.trim().isEmpty()) throw new Exception("QR içinde bilgisayar IP adresi yok.");
            String cleanPort = (port == null || port.trim().isEmpty()) ? "7777" : port.trim();
            String primary = normalizeBaseUrl("http://" + host.trim() + ":" + cleanPort);
            candidates.add(primary);
            if (hostsCsv != null && !hostsCsv.trim().isEmpty()) {
                for (String item : hostsCsv.split(",")) {
                    String h = item == null ? "" : item.trim();
                    if (!h.isEmpty()) {
                        try {
                            candidates.add(normalizeBaseUrl("http://" + h + ":" + cleanPort));
                        } catch (Exception ignored) { }
                    }
                }
            }
            candidates.add("http://127.0.0.1:" + cleanPort);
            address = primary;
        } else {
            address = normalizeBaseUrl(address);
            candidates.add(address);
        }
        SharedPreferences pref = context.getSharedPreferences("rei", 0);
        String existingCsv = pref.getString("candidate_urls", "");
        if (!existingCsv.isEmpty()) {
            for (String prev : existingCsv.split(",")) {
                if (prev != null && !prev.trim().isEmpty()) candidates.add(prev.trim());
            }
        }
        candidates.add(BASE);
        pref.edit()
            .putString("server_url", address)
            .putString("candidate_urls", joinCsv(candidates))
            .apply();
        if (token != null && !token.isEmpty()) saveToken(context, token);
    }

    private static String joinCsv(Iterable<String> items) {
        StringBuilder sb = new StringBuilder();
        int count = 0;
        for (String s : items) {
            if (s == null || s.trim().isEmpty()) continue;
            if (count > 0) sb.append(',');
            sb.append(s.trim());
            count++;
            if (count >= 8) break;
        }
        return sb.toString();
    }

    static List<String> hostCandidates(Context context, String preferred) {
        LinkedHashSet<String> list = new LinkedHashSet<>();
        if (preferred != null && !preferred.trim().isEmpty()) {
            try {
                list.add(normalizeBaseUrl(preferred));
            } catch (Exception ignored) { }
        }
        SharedPreferences pref = context.getSharedPreferences("rei", 0);
        String cur = pref.getString("server_url", "");
        if (!cur.trim().isEmpty()) list.add(cur.trim());
        String csv = pref.getString("candidate_urls", "");
        if (!csv.trim().isEmpty()) {
            for (String item : csv.split(",")) {
                if (item != null && !item.trim().isEmpty()) list.add(item.trim());
            }
        }
        list.add(BASE);
        return new ArrayList<>(list);
    }

    static boolean probeHealth(String baseUrl, int timeoutMs) {
        HttpURLConnection conn = null;
        try {
            String clean = baseUrl.trim().replaceAll("/+$", "");
            conn = (HttpURLConnection) new URL(clean + "/rei/health").openConnection();
            conn.setConnectTimeout(timeoutMs);
            conn.setReadTimeout(timeoutMs);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestProperty("Accept", "application/json");
            int code = conn.getResponseCode();
            return code >= 200 && code < 300;
        } catch (Exception ignored) {
            return false;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    static String resolveReachableBase(Context context, String preferred) {
        List<String> candidates = hostCandidates(context, preferred);
        for (String candidate : candidates) {
            if (probeHealth(candidate, 1100)) {
                setBase(context, candidate);
                return candidate;
            }
        }
        return null;
    }

    static class ApiError extends Exception {
        final int status;
        ApiError(int status, String message) { super(message); this.status = status; }
    }

    static SecretKey key() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (!store.containsAlias("rei-pairing")) {
            KeyGenerator generator = KeyGenerator.getInstance("AES", "AndroidKeyStore");
            generator.init(new KeyGenParameterSpec.Builder("rei-pairing", KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
            generator.generateKey();
        }
        return (SecretKey) store.getKey("rei-pairing", null);
    }

    static void saveToken(Context context, String token) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key());
        context.getSharedPreferences("rei", 0).edit()
            .putString("token", Base64.encodeToString(cipher.doFinal(token.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP))
            .putString("iv", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP)).apply();
    }

    static String token(Context context) throws Exception {
        SharedPreferences pref = context.getSharedPreferences("rei", 0);
        String encrypted = pref.getString("token", "");
        if (encrypted.isEmpty()) return "";
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(pref.getString("iv", ""), Base64.NO_WRAP)));
        return new String(cipher.doFinal(Base64.decode(encrypted, Base64.NO_WRAP)), StandardCharsets.UTF_8);
    }

    static void saveEncrypted(Context context, String name, String value) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key());
        context.getSharedPreferences("rei", 0).edit()
            .putString(name, Base64.encodeToString(cipher.doFinal(value.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP))
            .putString(name + "_iv", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP)).apply();
    }

    static String readEncrypted(Context context, String name) throws Exception {
        SharedPreferences pref = context.getSharedPreferences("rei", 0);
        String encrypted = pref.getString(name, "");
        if (encrypted.isEmpty()) return "";
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(pref.getString(name + "_iv", ""), Base64.NO_WRAP)));
        return new String(cipher.doFinal(Base64.decode(encrypted, Base64.NO_WRAP)), StandardCharsets.UTF_8);
    }

    static JSONObject request(Context context, String path, JSONObject body, boolean pairing) throws Exception {
        String endpoint = base(context).trim().replaceAll("/+$", "");
        if (!endpoint.startsWith("http://") && !endpoint.startsWith("https://")) throw new Exception("Unsafe server address.");
        HttpURLConnection connection = (HttpURLConnection) new URL(endpoint + path).openConnection();
        connection.setConnectTimeout(4500);
        connection.setReadTimeout(12000);
        connection.setInstanceFollowRedirects(false);
        connection.setRequestProperty("Accept", "application/json");
        if (!pairing) {
            String token = token(context);
            if (token.isEmpty()) throw new ApiError(401, "Panodaki QR ile veya 6 haneli PIN ile eslestir.");
            connection.setRequestProperty("Authorization", "Bearer " + token);
            connection.setRequestProperty("X-Rei-Token", token);
        }
        try {
            if (body != null) {
                connection.setRequestMethod("POST");
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json");
                byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
                connection.setFixedLengthStreamingMode(bytes.length);
                try (java.io.OutputStream output = connection.getOutputStream()) { output.write(bytes); }
            }
            int status = connection.getResponseCode();
            InputStream input = status < 400 ? connection.getInputStream() : connection.getErrorStream();
            ByteArrayOutputStream output = new ByteArrayOutputStream();
            if (input != null) try (InputStream stream = input) {
                byte[] buffer = new byte[4096];
                int count;
                while ((count = stream.read(buffer)) != -1) {
                    output.write(buffer, 0, count);
                    if (output.size() > 262144) throw new Exception("Response too large.");
                }
            }
            String text = output.toString("UTF-8");
            if (text.isEmpty()) text = "{}";
            JSONObject value = new JSONObject(text);
            if (status >= 400) throw new ApiError(status, value.optString("error", "Istek basarisiz."));
            return value;
        } catch (IOException io) {
            throw new IOException("Baglanti hatasi (" + endpoint + "): " + io.getMessage(), io);
        } finally {
            connection.disconnect();
        }
    }
}
