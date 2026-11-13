package com.jagwey.rei;

import android.Manifest;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.view.View;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;

/**
 * Companion shell for the Rei dashboard on the LAN.
 * Pair by pasting the PC URL (it already carries the token) or a rei:// link.
 */
public class MainActivity extends Activity {
    private static final String PREF = "rei";
    private WebView web;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED
                || checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.CAMERA, Manifest.permission.RECORD_AUDIO}, 1);
        }
        String saved = getSharedPreferences(PREF, MODE_PRIVATE).getString("url", "");
        if (saved == null || saved.isEmpty()) {
            showPair();
        } else {
            open(saved);
        }
    }

    private void showPair() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(48, 48, 48, 48);
        EditText field = new EditText(this);
        field.setHint("http://192.168.1.10:7777/?rei_token=...");
        field.setSingleLine(false);
        Button go = new Button(this);
        go.setText("Baglan");
        Button forget = new Button(this);
        forget.setText("Kaydi sil");
        box.addView(field);
        box.addView(go);
        box.addView(forget);
        setContentView(box);
        go.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                String url = field.getText().toString().trim();
                if (url.startsWith("rei://")) {
                    url = "http://" + url.substring("rei://".length());
                }
                if (!url.startsWith("http://") && !url.startsWith("https://")) {
                    return;
                }
                getSharedPreferences(PREF, MODE_PRIVATE).edit().putString("url", url).apply();
                open(url);
            }
        });
        forget.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                getSharedPreferences(PREF, MODE_PRIVATE).edit().remove("url").apply();
                field.setText("");
            }
        });
    }

    private void open(String url) {
        web = new WebView(this);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        web.setWebViewClient(new WebViewClient());
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        request.grant(request.getResources());
                    }
                });
            }
        });
        setContentView(web);
        web.loadUrl(url);
    }
}
