package com.jagwey.rei.companion;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.X509TrustManager;
import javax.net.ssl.TrustManager;
import java.security.MessageDigest;
import java.security.cert.X509Certificate;
import org.json.JSONObject;

final class Api {
    static final String BASE = "http://127.0.0.1:43901";
    static String base(Context context){return context.getSharedPreferences("rei",0).getString("server_url",BASE);}
    static void configure(Context context,String address,String fingerprint) throws Exception {
        if(address.isEmpty())address=BASE;
        URL url=new URL(address);
        boolean usb=address.equals(BASE);
        String pin=fingerprint.replace(":","").replace(" ","").toLowerCase(java.util.Locale.ROOT);
        if(!usb&&(!url.getProtocol().equals("https")||url.getUserInfo()!=null||!url.getPath().isEmpty()||url.getQuery()!=null||url.getRef()!=null||!pin.matches("[0-9a-f]{64}")))
            throw new Exception("HTTPS adresi ve 64 karakterlik sertifika özeti gerekli.");
        SharedPreferences pref=context.getSharedPreferences("rei",0);
        SharedPreferences.Editor edit=pref.edit().putString("server_url",address).putString("server_pin",usb?"":pin);
        if(!base(context).equals(address))edit.remove("token").remove("iv").remove("active_job").remove("server_session");
        edit.apply();
    }
    static void pin(Context context,HttpsURLConnection connection) throws Exception {
        final String expected=context.getSharedPreferences("rei",0).getString("server_pin","");
        if(!expected.matches("[0-9a-f]{64}"))throw new Exception("Sertifika özeti gerekli.");
        X509TrustManager manager=new X509TrustManager(){
            public X509Certificate[] getAcceptedIssuers(){return new X509Certificate[0];}
            public void checkClientTrusted(X509Certificate[] chain,String auth) throws java.security.cert.CertificateException {throw new java.security.cert.CertificateException("Not a client verifier");}
            public void checkServerTrusted(X509Certificate[] chain,String auth) throws java.security.cert.CertificateException {
                try {if(chain==null||chain.length==0)throw new Exception();chain[0].checkValidity();
                    byte[] digest=MessageDigest.getInstance("SHA-256").digest(chain[0].getEncoded());StringBuilder hex=new StringBuilder();
                    for(byte b:digest)hex.append(String.format(java.util.Locale.ROOT,"%02x",b&255));
                    if(!MessageDigest.isEqual(expected.getBytes(StandardCharsets.US_ASCII),hex.toString().getBytes(StandardCharsets.US_ASCII)))throw new Exception();
                }catch(Exception e){throw new java.security.cert.CertificateException("REI sertifikası eşleşmiyor.");}
            }
        };
        SSLContext ssl=SSLContext.getInstance("TLS");ssl.init(null,new TrustManager[]{manager},null);
        connection.setSSLSocketFactory(ssl.getSocketFactory());
        // Host identity is the exact per-install public key certificate pin above.
        connection.setHostnameVerifier((host,session)->true);
    }
    static class ApiError extends Exception {
        final int status;
        ApiError(int status,String message){super(message);this.status=status;}
    }
    static SecretKey key() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore"); store.load(null);
        if (!store.containsAlias("rei-pairing")) {
            KeyGenerator generator = KeyGenerator.getInstance("AES", "AndroidKeyStore");
            generator.init(new KeyGenParameterSpec.Builder("rei-pairing", KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
            generator.generateKey();
        }
        return (SecretKey) store.getKey("rei-pairing", null);
    }
    static void saveToken(Context context, String token) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding"); cipher.init(Cipher.ENCRYPT_MODE, key());
        context.getSharedPreferences("rei", 0).edit()
            .putString("token", Base64.encodeToString(cipher.doFinal(token.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP))
            .putString("iv", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP)).apply();
    }
    static String token(Context context) throws Exception {
        SharedPreferences pref = context.getSharedPreferences("rei", 0);
        String encrypted = pref.getString("token", ""); if (encrypted.isEmpty()) return "";
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(pref.getString("iv", ""), Base64.NO_WRAP)));
        return new String(cipher.doFinal(Base64.decode(encrypted, Base64.NO_WRAP)), StandardCharsets.UTF_8);
    }
    static void saveEncrypted(Context context,String name,String value) throws Exception {
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.ENCRYPT_MODE,key());
        context.getSharedPreferences("rei",0).edit()
            .putString(name,Base64.encodeToString(cipher.doFinal(value.getBytes(StandardCharsets.UTF_8)),Base64.NO_WRAP))
            .putString(name+"_iv",Base64.encodeToString(cipher.getIV(),Base64.NO_WRAP)).apply();
    }
    static String readEncrypted(Context context,String name) throws Exception {
        SharedPreferences pref=context.getSharedPreferences("rei",0);String encrypted=pref.getString(name,"");if(encrypted.isEmpty())return "";
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.DECRYPT_MODE,key(),new GCMParameterSpec(128,Base64.decode(pref.getString(name+"_iv",""),Base64.NO_WRAP)));
        return new String(cipher.doFinal(Base64.decode(encrypted,Base64.NO_WRAP)),StandardCharsets.UTF_8);
    }
    static JSONObject request(Context context, String path, JSONObject body, boolean pairing) throws Exception {
        String endpoint=base(context);
        if(!endpoint.equals(BASE)&&!endpoint.startsWith("https://"))throw new Exception("Güvensiz sunucu adresi.");
        HttpURLConnection connection = (HttpURLConnection) new URL(endpoint + path).openConnection();
        if(connection instanceof HttpsURLConnection)pin(context,(HttpsURLConnection)connection);
        connection.setConnectTimeout(3500); connection.setReadTimeout(9000); connection.setInstanceFollowRedirects(false);
        connection.setRequestProperty("Accept", "application/json");
        if (!pairing) {
            String token = token(context); if (token.isEmpty()) throw new ApiError(401,"Önce bilgisayardaki Rei ile eşleştir.");
            connection.setRequestProperty("Authorization", "Bearer " + token);
        }
        try {
            if (body != null) {
                connection.setRequestMethod("POST"); connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json");
                byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
                connection.setFixedLengthStreamingMode(bytes.length);
                try (java.io.OutputStream output = connection.getOutputStream()) { output.write(bytes); }
            }
            int status = connection.getResponseCode();
            InputStream input = status < 400 ? connection.getInputStream() : connection.getErrorStream();
            ByteArrayOutputStream output = new ByteArrayOutputStream();
            if (input != null) try (InputStream stream = input) {
                byte[] buffer = new byte[4096]; int count;
                while ((count = stream.read(buffer)) != -1) { output.write(buffer, 0, count); if (output.size() > 65536) throw new Exception("Yanıt çok büyük."); }
            }
            JSONObject value = new JSONObject(output.toString("UTF-8"));
            if (status >= 400) throw new ApiError(status,value.optString("error", "Bağlantı isteği tamamlanamadı."));
            return value;
        } finally { connection.disconnect(); }
    }
}
