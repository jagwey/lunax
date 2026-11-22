package com.jagwey.rei.companion;

import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Environment;
import android.provider.Settings;
import android.widget.TextView;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import org.json.JSONArray;
import org.json.JSONObject;

final class Updates {
    private static final String RELEASES_API = "https://api.github.com/repos/jagwey/lunax/releases?per_page=30";
    private static final String DOWNLOAD_PREFIX = "https://github.com/jagwey/lunax/releases/download/android-v";

    static boolean newer(String candidate, String current) {
        try {
            String[] a = candidate.split("\\.");
            String[] b = current.split("\\.");
            for (int i = 0; i < 3; i++) {
                int x = i < a.length ? Integer.parseInt(a[i].replaceAll("[^0-9].*", "")) : 0;
                int y = i < b.length ? Integer.parseInt(b[i].replaceAll("[^0-9].*", "")) : 0;
                if (x != y) return x > y;
            }
        } catch (Exception ignored) { }
        return false;
    }

    static void check(ReiActivity activity, TextView status) {
        status.setText("GitHub’daki Lunax Android sürümleri kontrol ediliyor…");
        activity.worker.execute(() -> {
            try {
                HttpURLConnection connection = (HttpURLConnection) new URL(RELEASES_API).openConnection();
                connection.setConnectTimeout(8000);
                connection.setReadTimeout(12000);
                connection.setRequestProperty("User-Agent", "Lunax-Android/" + ReiActivity.VERSION);
                connection.setRequestProperty("Accept", "application/vnd.github+json");
                JSONArray releases;
                try (InputStream input = connection.getInputStream()) {
                    ByteArrayOutputStream output = new ByteArrayOutputStream();
                    byte[] buffer = new byte[8192];
                    int n;
                    while ((n = input.read(buffer)) != -1) {
                        output.write(buffer, 0, n);
                        if (output.size() > 2000000) throw new Exception("Release metadata too large");
                    }
                    releases = new JSONArray(output.toString("UTF-8"));
                } finally {
                    connection.disconnect();
                }

                JSONObject best = null;
                String version = ReiActivity.VERSION;
                for (int i = 0; i < releases.length(); i++) {
                    JSONObject release = releases.getJSONObject(i);
                    String tag = release.optString("tag_name");
                    if (release.optBoolean("draft") || release.optBoolean("prerelease") || !tag.startsWith("android-v")) {
                        continue;
                    }
                    String candidate = tag.substring(9);
                    if (!newer(candidate, version)) continue;
                    JSONArray assets = release.optJSONArray("assets");
                    if (assets == null) continue;
                    for (int j = 0; j < assets.length(); j++) {
                        JSONObject asset = assets.getJSONObject(j);
                        String name = asset.optString("name");
                        String url = asset.optString("browser_download_url");
                        long size = asset.optLong("size");
                        if (name.startsWith("Lunax-Android-")
                            && name.endsWith(".apk")
                            && url.startsWith(DOWNLOAD_PREFIX)
                            && size > 0
                            && size < 100000000) {
                            best = asset;
                            version = candidate;
                            break;
                        }
                    }
                }

                final JSONObject selected = best;
                final String selectedVersion = version;
                activity.runOnUiThread(() -> {
                    if (selected == null) {
                        status.setText("Güncelsin · Lunax Android " + ReiActivity.VERSION);
                        return;
                    }
                    status.setText("Yeni sürüm hazır: " + selectedVersion);
                    new AlertDialog.Builder(activity)
                        .setTitle("Lunax " + selectedVersion + " hazır")
                        .setMessage("GitHub’daki jagwey/lunax sürümünden indirilecek. Kurulum için Android senden ayrıca onay isteyecek.")
                        .setNegativeButton("Şimdi değil", null)
                        .setPositiveButton("İndir", (d, w) -> download(activity, status, selected, selectedVersion))
                        .show();
                });
            } catch (Exception e) {
                activity.runOnUiThread(() ->
                    status.setText("Güncelleme kontrol edilemedi. İnternet bağlantını kontrol edip tekrar dene.")
                );
            }
        });
    }

    static void download(ReiActivity activity, TextView status, JSONObject asset, String version) {
        String digest = asset.optString("digest");
        if (!digest.matches("sha256:[a-fA-F0-9]{64}")) {
            status.setText("Bu sürümün SHA-256 doğrulaması yok; otomatik indirme başlatılmadı.");
            return;
        }
        DownloadManager manager = activity.getSystemService(DownloadManager.class);
        DownloadManager.Request request = new DownloadManager.Request(Uri.parse(asset.optString("browser_download_url")));
        request.setTitle("Lunax Android " + version);
        request.setMimeType("application/vnd.android.package-archive");
        request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
        request.setDestinationInExternalFilesDir(
            activity,
            Environment.DIRECTORY_DOWNLOADS,
            "Lunax-Android-" + version + "-" + System.currentTimeMillis() + ".apk"
        );
        long id = manager.enqueue(request);
        activity.getSharedPreferences("rei", 0).edit()
            .putLong("update_download_id", id)
            .putString("update_sha256", digest.substring(7).toLowerCase())
            .apply();
        status.setText("Güncelleme indiriliyor. Bittiğinde ‘İndirilen APK’yı Kur’ düğmesini kullan.");
    }

    static void openDownloaded(ReiActivity activity, TextView status) {
        long id = activity.getSharedPreferences("rei", 0).getLong("update_download_id", -1);
        if (id < 0) {
            status.setText("Önce güncellemeyi kontrol edip indir.");
            return;
        }
        activity.worker.execute(() -> {
            try {
                DownloadManager manager = activity.getSystemService(DownloadManager.class);
                Cursor cursor = manager.query(new DownloadManager.Query().setFilterById(id));
                boolean ready;
                try {
                    ready = cursor.moveToFirst()
                        && cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)) == DownloadManager.STATUS_SUCCESSFUL;
                } finally {
                    cursor.close();
                }
                if (!ready) {
                    activity.runOnUiThread(() ->
                        status.setText("İndirme henüz tamamlanmadı veya başarısız oldu. Bildirimlerden kontrol et.")
                    );
                    return;
                }
                Uri uri = manager.getUriForDownloadedFile(id);
                MessageDigest hash = MessageDigest.getInstance("SHA-256");
                try (InputStream input = activity.getContentResolver().openInputStream(uri)) {
                    byte[] bytes = new byte[8192];
                    int n;
                    while ((n = input.read(bytes)) != -1) hash.update(bytes, 0, n);
                }
                StringBuilder hex = new StringBuilder();
                for (byte b : hash.digest()) hex.append(String.format("%02x", b & 255));
                String expected = activity.getSharedPreferences("rei", 0).getString("update_sha256", "").toLowerCase();
                if (!hex.toString().equals(expected)) throw new Exception("SHA-256 mismatch");
                activity.runOnUiThread(() -> {
                    if (!activity.getPackageManager().canRequestPackageInstalls()) {
                        status.setText("Android’in kurulum izni gerekiyor. İzni verdikten sonra bu düğmeye tekrar dokun.");
                        activity.startActivity(
                            new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + activity.getPackageName()))
                        );
                        return;
                    }
                    Intent install = new Intent(Intent.ACTION_VIEW);
                    install.setDataAndType(uri, "application/vnd.android.package-archive");
                    install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    activity.startActivity(install);
                });
            } catch (Exception e) {
                activity.runOnUiThread(() ->
                    status.setText("İndirilen APK doğrulanamadı. Yeniden indir; bu dosya kurulmadı.")
                );
            }
        });
    }
}
