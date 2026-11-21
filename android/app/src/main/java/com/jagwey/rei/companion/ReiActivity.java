package com.jagwey.rei.companion;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.speech.RecognizerIntent;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.widget.Button;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import java.util.ArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

public class ReiActivity extends Activity {
    public static final String VERSION = "3.0.7";
    final int BG = Color.rgb(4, 8, 18),
        CARD = Color.rgb(10, 19, 36),
        RAISED = Color.rgb(16, 29, 53),
        BORDER = Color.argb(82, 0, 229, 255),
        INK = Color.rgb(232, 244, 255),
        MUTED = Color.rgb(122, 149, 181),
        ACCENT = Color.rgb(0, 229, 255),
        WARN = Color.rgb(255, 158, 44),
        CRIT = Color.rgb(255, 59, 78),
        GOOD = Color.rgb(46, 230, 166);

    final ExecutorService worker = Executors.newFixedThreadPool(3);
    final Handler main = new Handler();
    LinearLayout root, page, feed, connectionBox, nav, focusBox;
    ScrollView scroll;
    TextView pill, subtitle, connectionHint, taskState, currentReply, updatesStatus;
    TextView coreStateLabel, teleLink, teleReactor, teleCamera, teleTarget;
    ArcReactorOrbView coreOrb, focusOrb;
    EditText code, message;
    JSONArray history = new JSONArray();
    String screen = "chat", activeJob = "", approvalShown = "", lastSession = "", providerLabel = "Bilgisayar modeli";
    String liveState = "offline", reactorSummary = "Beklemede", cameraSummary = "Kapali";
    boolean online = false, checking = false, sending = false, destroyed = false, jobPolling = false;

    final Runnable heartbeat = new Runnable() {
        public void run() {
            if (!destroyed) {
                refresh(false);
                main.postDelayed(this, 6000);
            }
        }
    };
    final Runnable jobTick = () -> pollJob();
    final Runnable focusTick = new Runnable() {
        public void run() {
            if (!destroyed && screen.equals("focus")) {
                fetchPresence();
                main.postDelayed(this, 2500);
            }
        }
    };

    int dp(int n) { return (int) (n * getResources().getDisplayMetrics().density + .5f); }
    GradientDrawable shape(int color, int radius) { return shapeStroke(color, radius, BORDER); }
    GradientDrawable shapeStroke(int color, int radius, int strokeColor) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(color);
        d.setCornerRadius(dp(radius));
        d.setStroke(dp(1), strokeColor);
        return d;
    }

    TextView label(String value, int size, int color) {
        TextView t = new TextView(this);
        t.setText(value);
        t.setTextColor(color);
        t.setTextSize(size);
        t.setPadding(0, dp(2), 0, dp(4));
        return t;
    }

    LinearLayout column() {
        LinearLayout v = new LinearLayout(this);
        v.setOrientation(LinearLayout.VERTICAL);
        return v;
    }

    LinearLayout card(LinearLayout parent, String heading) {
        LinearLayout v = column();
        v.setPadding(dp(16), dp(14), dp(16), dp(14));
        v.setBackground(shape(CARD, 16));
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, -2);
        p.topMargin = dp(10);
        parent.addView(v, p);
        if (!heading.isEmpty()) {
            TextView t = label(heading, 15, ACCENT);
            t.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
            v.addView(t);
        }
        return v;
    }

    Button button(LinearLayout parent, String title, boolean primary, View.OnClickListener action) {
        return buttonTone(parent, title, primary ? ACCENT : RAISED, primary ? Color.rgb(4, 12, 22) : INK, BORDER, action);
    }

    Button buttonTone(LinearLayout parent, String title, int bgCol, int textCol, int borderCol, View.OnClickListener action) {
        Button b = new Button(this);
        b.setText(title);
        b.setTextSize(14);
        b.setAllCaps(false);
        b.setTextColor(textCol);
        b.setStateListAnimator(null);
        b.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        GradientDrawable bg = shapeStroke(bgCol, 22, borderCol);
        b.setBackground(bg);
        b.setOnClickListener(action);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, dp(46));
        p.topMargin = dp(7);
        parent.addView(b, p);
        return b;
    }

    EditText input(LinearLayout parent, String hint) {
        EditText e = new EditText(this);
        e.setBackground(shape(RAISED, 12));
        e.setTextColor(INK);
        e.setTextSize(15);
        e.setHintTextColor(MUTED);
        e.setHint(hint);
        e.setPadding(dp(14), dp(11), dp(14), dp(11));
        LinearLayout.LayoutParams ip = new LinearLayout.LayoutParams(-1, -2);
        ip.topMargin = dp(8);
        parent.addView(e, ip);
        return e;
    }

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        root = column();
        root.setBackgroundColor(BG);
        root.setPadding(dp(16), dp(18), dp(16), dp(12));
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 30) {
            root.setOnApplyWindowInsetsListener((v, i) -> {
                android.graphics.Insets s = i.getInsets(WindowInsets.Type.systemBars());
                root.setPadding(dp(16), s.top + dp(10), dp(16), s.bottom + dp(8));
                return i;
            });
        }

        LinearLayout header = new LinearLayout(this);
        header.setGravity(Gravity.CENTER_VERTICAL);
        root.addView(header, new LinearLayout.LayoutParams(-1, dp(64)));

        ImageView icon = new ImageView(this);
        icon.setImageResource(getResources().getIdentifier("rei_icon", "drawable", getPackageName()));
        header.addView(icon, new LinearLayout.LayoutParams(dp(40), dp(40)));

        LinearLayout heading = column();
        LinearLayout.LayoutParams hp = new LinearLayout.LayoutParams(0, -2, 1);
        hp.leftMargin = dp(10);
        header.addView(heading, hp);
        TextView brand = label("LUNAX // MOBIL", 20, ACCENT);
        brand.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
        brand.setLetterSpacing(.12f);
        heading.addView(brand);
        subtitle = label("J.A.R.V.I.S. Komuta Hatti", 11, MUTED);
        subtitle.setSingleLine(true);
        subtitle.setEllipsize(android.text.TextUtils.TruncateAt.END);
        heading.addView(subtitle);

        pill = label("BAGLANIYOR", 10, WARN);
        pill.setSingleLine(true);
        pill.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
        pill.setGravity(Gravity.CENTER);
        pill.setPadding(dp(8), dp(5), dp(8), dp(5));
        pill.setBackground(shape(CARD, 14));
        header.addView(pill, new LinearLayout.LayoutParams(-2, -2));

        page = column();
        root.addView(page, new LinearLayout.LayoutParams(-1, 0, 1));

        nav = new LinearLayout(this);
        nav.setPadding(dp(4), dp(4), dp(4), dp(4));
        nav.setBackground(shape(CARD, 24));
        LinearLayout.LayoutParams np = new LinearLayout.LayoutParams(-1, dp(50));
        np.topMargin = dp(6);
        root.addView(nav, np);
        String[] names = {"Komuta", "Telemetri", "Görevler", "Bağlantı"};
        String[] ids = {"chat", "focus", "tasks", "settings"};
        for (int i = 0; i < names.length; i++) {
            final String id = ids[i];
            TextView b = label(names[i], 12, MUTED);
            b.setTag(id);
            b.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
            b.setGravity(Gravity.CENTER);
            b.setPadding(0, 0, 0, 0);
            b.setOnClickListener(v -> showPage(id));
            nav.addView(b, new LinearLayout.LayoutParams(0, -1, 1));
        }

        try {
            String stored = Api.readEncrypted(this, "history");
            if (!stored.isEmpty()) history = new JSONArray(stored);
        } catch (Exception ignored) { }
        activeJob = getSharedPreferences("rei", 0).getString("active_job", "");
        lastSession = getSharedPreferences("rei", 0).getString("server_session", "");
        if (Build.VERSION.SDK_INT >= 23 && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO, Manifest.permission.CAMERA}, 303);
        }
        showPage("chat");
        main.post(heartbeat);
        handleBootstrap(getIntent());
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleBootstrap(intent);
    }

    void handleBootstrap(Intent intent) {
        String pin = intent.getStringExtra("pair_code");
        if (pin != null && pin.matches("[0-9]{6}")) {
            intent.removeExtra("pair_code");
            pair(pin);
        }
    }

    LinearLayout buildTelemetryDeck(LinearLayout parent) {
        LinearLayout deck = card(parent, "");
        LinearLayout top = new LinearLayout(this);
        top.setGravity(Gravity.CENTER_VERTICAL);
        deck.addView(top);

        coreOrb = new ArcReactorOrbView(this);
        coreOrb.setState(online ? liveState : "offline");
        top.addView(coreOrb, new LinearLayout.LayoutParams(dp(72), dp(72)));

        LinearLayout info = column();
        LinearLayout.LayoutParams ip = new LinearLayout.LayoutParams(0, -2, 1);
        ip.leftMargin = dp(12);
        top.addView(info, ip);
        coreStateLabel = label(online ? "SİSTEM HAZIR // " + stateLabelTr(liveState) : "BEKLEMEDE // BAĞLANTI YOK", 13, online ? ACCENT : WARN);
        coreStateLabel.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
        info.addView(coreStateLabel);
        info.addView(label(online ? providerLabel : "QR veya 6 haneli PIN ile bilgisayara bağlan", 12, MUTED));

        LinearLayout gridRow1 = new LinearLayout(this);
        gridRow1.setPadding(0, dp(8), 0, 0);
        deck.addView(gridRow1);
        teleLink = metricCell(gridRow1, "HAT", linkModeLabel(), online ? GOOD : WARN);
        teleReactor = metricCell(gridRow1, "REAKTÖR", reactorSummary, ACCENT);

        LinearLayout gridRow2 = new LinearLayout(this);
        gridRow2.setPadding(0, dp(6), 0, 0);
        deck.addView(gridRow2);
        teleCamera = metricCell(gridRow2, "OPTİK", cameraSummary, INK);
        teleTarget = metricCell(gridRow2, "HEDEF", "PC + ADB", MUTED);
        return deck;
    }

    TextView metricCell(LinearLayout row, String cap, String val, int col) {
        LinearLayout box = column();
        box.setPadding(dp(10), dp(7), dp(10), dp(7));
        box.setBackground(shapeStroke(RAISED, 10, Color.argb(46, 0, 229, 255)));
        TextView c = label(cap, 9, MUTED);
        c.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
        c.setPadding(0, 0, 0, dp(1));
        TextView v = label(val, 12, col);
        v.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        v.setSingleLine(true);
        v.setEllipsize(android.text.TextUtils.TruncateAt.END);
        v.setPadding(0, 0, 0, 0);
        box.addView(c);
        box.addView(v);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, -2, 1);
        lp.setMargins(dp(3), 0, dp(3), 0);
        row.addView(box, lp);
        return v;
    }

    String linkModeLabel() {
        String cur = Api.base(this);
        if (!online) return "Kapali";
        return cur.contains("127.0.0.1") ? "USB ADB" : "Wi-Fi LAN";
    }

    void showPage(String id) {
        String draft = message != null ? message.getText().toString() : getSharedPreferences("rei", 0).getString("draft", "");
        getSharedPreferences("rei", 0).edit().putString("draft", draft).apply();
        screen = id;
        page.removeAllViews();
        currentReply = null;
        taskState = null;
        message = null;
        connectionBox = null;
        focusBox = null;
        coreOrb = null;
        focusOrb = null;
        main.removeCallbacks(focusTick);

        for (int i = 0; i < nav.getChildCount(); i++) {
            TextView t = (TextView) nav.getChildAt(i);
            boolean on = id.equals(t.getTag());
            t.setTextColor(on ? Color.rgb(4, 12, 22) : MUTED);
            t.setBackground(on ? shapeStroke(ACCENT, 20, ACCENT) : null);
        }

        scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        LinearLayout content = column();
        scroll.addView(content);
        page.addView(scroll, new LinearLayout.LayoutParams(-1, 0, 1));

        if (id.equals("chat")) {
            buildTelemetryDeck(content);
            connectionBox = connectionCard(content);
            connectionBox.setVisibility(online ? View.GONE : View.VISIBLE);

            LinearLayout intro = card(content, history.length() == 0 ? "Lunax Aktif." : "Komut Akışı");
            intro.addView(label(history.length() == 0
                ? "Bilgisayarındaki model, optik sistem ve telefon köprüsü tek komutla hazır."
                : providerLabel, 12, MUTED));
            LinearLayout quick = new LinearLayout(this);
            intro.addView(quick);
            smallButton(quick, "Spotify", v -> send("Spotify’da şu an ne çalıyor?", "spotify"));
            smallButton(quick, "Ekran", v -> remote("screenshot"));
            smallButton(quick, "Telefon", v -> send("Telefon bağlantısını göster", "phone"));

            feed = column();
            content.addView(feed);
            renderHistory();
            if (!activeJob.isEmpty()) {
                taskState = label("Görev devam ediyor…", 12, ACCENT);
                content.addView(taskState);
                currentReply = bubble("Lunax", "Düşünüyorum…", false);
                pollJob();
            }

            LinearLayout composer = new LinearLayout(this);
            composer.setGravity(Gravity.CENTER_VERTICAL);
            composer.setPadding(dp(12), dp(4), dp(6), dp(4));
            composer.setBackground(shape(RAISED, 26));
            LinearLayout.LayoutParams cp = new LinearLayout.LayoutParams(-1, -2);
            cp.topMargin = dp(8);
            page.addView(composer, cp);

            message = new EditText(this);
            message.setBackground(null);
            message.setTextColor(INK);
            message.setHintTextColor(MUTED);
            message.setTextSize(15);
            message.setHint("Lunax’a komut ver veya sor…");
            message.setMaxLines(4);
            message.setText(draft);
            composer.addView(message, new LinearLayout.LayoutParams(0, -2, 1));
            composer.addView(roundButton("SES", false, false, v -> voice()));
            composer.addView(roundButton("↑", true, false, v -> send(message.getText().toString().trim(), "chat")));
            composer.addView(roundButton("DUR", false, true, v -> remote("estop")));
        } else if (id.equals("focus")) {
            LinearLayout orbCard = card(content, "Arc Reactor & Donanım Hattı");
            LinearLayout orbCenter = new LinearLayout(this);
            orbCenter.setGravity(Gravity.CENTER);
            orbCard.addView(orbCenter);
            focusOrb = new ArcReactorOrbView(this);
            focusOrb.setState(online ? liveState : "offline");
            orbCenter.addView(focusOrb, new LinearLayout.LayoutParams(dp(128), dp(128)));

            focusBox = card(content, "Canlı Durum");
            focusBox.addView(label("Telemetri okunuyor…", 14, MUTED));
            card(content, "Hızlı Uzaktan Kontroller").addView(label("Bilgisayar sesi, anlık ekran görüntüsü ve acil motor durdurma.", 13, MUTED));
            button(content, "Sesi Aç", false, v -> remote("volume_up"));
            button(content, "Sesi Kıs", false, v -> remote("volume_down"));
            button(content, "Ekran Görüntüsü Al", false, v -> remote("screenshot"));
            buttonTone(content, "ACİL DURDUR (E-STOP)", Color.argb(46, 255, 59, 78), Color.rgb(255, 194, 200), CRIT, v -> remote("estop"));
            main.post(focusTick);
        } else if (id.equals("tasks")) {
            card(content, "Görev Geçmişi").addView(label("Telefondan başlattığın görevler ve adım kayıtları.", 13, MUTED));
            feed = column();
            content.addView(feed);
            button(content, "Görevleri Yenile", true, v -> fetchTasks());
            fetchTasks();
        } else {
            connectionBox = connectionCard(content);
            LinearLayout model = card(content, "Model ve Güvenlik");
            model.addView(label(providerLabel, 14, INK));
            model.addView(label("API anahtarları bilgisayarında kalır. Bağlantı QR jetonu Android Keystore ile şifrelenir.", 13, MUTED));
            LinearLayout alerts = card(content, "Bildirim ve Arka Plan İzleme");
            alerts.addView(label("Görev sonuçları ve onay istekleri için USB veya aynı Wi-Fi ağı gerekir.", 13, MUTED));
            button(alerts, "Bildirim İzlemeyi Aç", false, v -> startMonitor());
            button(alerts, "İzlemeyi Durdur", false, v -> {
                getSharedPreferences("rei", 0).edit().putBoolean("notifications_enabled", false).apply();
                ReiWakeJob.cancel(this);
                stopService(new Intent(this, MonitorService.class));
                toast("Bildirim izleme durduruldu.");
            });
            LinearLayout updates = card(content, "Uygulama Sürümü");
            updatesStatus = label("Lunax Companion v" + VERSION, 13, ACCENT);
            updates.addView(updatesStatus);
            button(updates, "GitHub Güncellemelerini Denetle", true, v -> Updates.check(this, updatesStatus));
            button(updates, "İndirilen APK’yı Kur", false, v -> Updates.openDownloaded(this, updatesStatus));
            LinearLayout privacy = card(content, "Veri Yönetimi");
            privacy.addView(label("Sohbet geçmişi yalnızca cihazında şifreli tutulur.", 12, MUTED));
            button(privacy, "Telefon Sohbetini Temizle", false, v ->
                new AlertDialog.Builder(this).setTitle("Sohbeti temizle?")
                    .setMessage("Yalnızca bu telefondaki sohbet geçmişi silinir.")
                    .setNegativeButton("Vazgeç", null)
                    .setPositiveButton("Temizle", (d, w) -> {
                        history = new JSONArray();
                        saveHistory();
                        toast("Telefon sohbeti temizlendi.");
                    }).show()
            );
        }
    }

    TextView roundButton(String glyph, boolean primary, boolean danger, View.OnClickListener action) {
        TextView b = label(glyph, danger || glyph.length() > 1 ? 11 : 19, danger ? Color.WHITE : (primary ? Color.rgb(4, 12, 22) : INK));
        b.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        b.setGravity(Gravity.CENTER);
        b.setPadding(0, 0, 0, 0);
        GradientDrawable d = danger
            ? shapeStroke(Color.rgb(185, 28, 46), 21, CRIT)
            : shapeStroke(primary ? ACCENT : CARD, 21, primary ? ACCENT : BORDER);
        b.setBackground(d);
        b.setOnClickListener(action);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(dp(42), dp(42));
        p.leftMargin = dp(5);
        b.setLayoutParams(p);
        return b;
    }

    Button smallButton(LinearLayout row, String title, View.OnClickListener action) {
        Button b = new Button(this);
        b.setText(title);
        b.setAllCaps(false);
        b.setTextColor(INK);
        b.setTextSize(12);
        b.setStateListAnimator(null);
        b.setBackground(shape(BG, 18));
        b.setOnClickListener(action);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, dp(40), 1);
        p.setMargins(dp(2), dp(6), dp(2), 0);
        row.addView(b, p);
        return b;
    }

    LinearLayout connectionCard(LinearLayout parent) {
        LinearLayout box = card(parent, online ? "Bilgisayar Bağlantısı Aktif" : "Bilgisayara Bağlan (QR / PIN / USB)");
        connectionHint = label(online
            ? "Bağlantı hazır (" + Api.base(this) + ")."
            : "QR okut veya 6 haneli PIN kodu gir; sistem tüm Wi-Fi IP adreslerini ve USB hattını otomatik test eder.", 13, MUTED);
        box.addView(connectionHint);

        button(box, "QR Kodu Kamera ile Tara (Önerilen)", true, v -> startActivityForResult(new Intent(this, QrScanActivity.class), 404));

        code = input(box, "6 Haneli PIN Kodu (ör. 482910)");
        code.setInputType(InputType.TYPE_CLASS_NUMBER);
        button(box, "PIN Koduyla Otomatik Eşleştir", true, v -> pair(null, code.getText().toString().trim()));

        EditText server = new EditText(this);
        server.setTextColor(INK);
        server.setTextSize(14);
        server.setSingleLine(true);
        server.setBackground(shape(RAISED, 12));
        server.setPadding(dp(12), dp(10), dp(12), dp(10));
        server.setText(Api.base(this));
        server.setHint("http://192.168.1.38:7777");
        LinearLayout.LayoutParams sp = new LinearLayout.LayoutParams(-1, -2);
        sp.topMargin = dp(8);
        box.addView(server, sp);

        EditText tokenBox = new EditText(this);
        tokenBox.setTextColor(INK);
        tokenBox.setTextSize(14);
        tokenBox.setSingleLine(true);
        tokenBox.setHintTextColor(MUTED);
        tokenBox.setBackground(shape(RAISED, 12));
        tokenBox.setPadding(dp(12), dp(10), dp(12), dp(10));
        tokenBox.setHint("Pano jetonu veya rei://pair linki (isteğe bağlı)");
        LinearLayout.LayoutParams tp = new LinearLayout.LayoutParams(-1, -2);
        tp.topMargin = dp(6);
        box.addView(tokenBox, tp);

        button(box, "Manuel Adres / Jetonu Kaydet ve Test Et", false, v -> {
            try {
                String srv = server.getText().toString().trim();
                String tok = tokenBox.getText().toString().trim();
                if (tok.startsWith("rei://")) Api.applyLink(this, tok, null);
                else if (srv.startsWith("rei://")) Api.applyLink(this, srv, tok.isEmpty() ? null : tok);
                else Api.applyLink(this, srv, tok);
                server.setText(Api.base(this));
                online = false;
                toast("Kaydedildi: " + Api.base(this));
                refresh(true);
            } catch (Exception e) {
                toast("Adres veya jeton okunamadı: " + e.getMessage());
            }
        });
        button(box, "USB Kablosu ile Bağlan (127.0.0.1:7777)", false, v -> {
            try {
                Api.applyLink(this, Api.BASE, tokenBox.getText().toString().trim());
                server.setText(Api.BASE);
                online = false;
                refresh(true);
            } catch (Exception ignored) { }
        });
        button(box, "Bağlantıyı Yeniden Tara (Wi-Fi + USB)", false, v -> refresh(true));
        button(box, "Telefon Ajanı (Erişilebilirlik) İzinleri", false, v ->
            new AlertDialog.Builder(this).setTitle("Lunax Telefon Ajanı")
                .setMessage("Bilgisayardaki Lunax ekrandaki uygulama kontrollerini yönetebilir; şifre alanları asla okunmaz. Devam edilsin mi?")
                .setPositiveButton("Ayarları Aç", (d, w) -> {
                    getSharedPreferences("rei", 0).edit().putBoolean("phone_agent_enabled", true).apply();
                    startActivity(new Intent(android.provider.Settings.ACTION_ACCESSIBILITY_SETTINGS));
                })
                .setNegativeButton("Vazgeç", null).show()
        );
        button(box, "Telefon Ajanını Kapat", false, v -> {
            getSharedPreferences("rei", 0).edit().putBoolean("phone_agent_enabled", false).apply();
            toast("Telefon ajanı komutları kapatıldı.");
        });
        return box;
    }

    static String stateLabelTr(String mode) {
        String m = mode == null ? "idle" : mode.trim().toLowerCase();
        switch (m) {
            case "idle": return "HAZIR";
            case "listening":
            case "hearing": return "DİNLİYOR";
            case "thinking": return "DÜŞÜNÜYOR";
            case "writing": return "YAZIYOR";
            case "speaking":
            case "talking": return "KONUŞUYOR";
            case "gesture": return "EL KONTROLÜ";
            case "clutch": return "DEBRİYAJ";
            case "estop": return "ACİL DURUM";
            case "alert": return "UYARI";
            case "connecting":
            case "reconnecting": return "BAĞLANIYOR";
            case "waiting": return "BEKLİYOR";
            case "paused": return "DURAKLATILDI";
            case "error": return "HATA";
            case "offline": return "ÇEVRİMDIŞI";
            default: return m.toUpperCase();
        }
    }

    static String reactorColorTr(String color) {
        String c = color == null ? "" : color.trim().toLowerCase();
        if (c.isEmpty() || c.equals("cyan") || c.equals("#00e5ff")) return "Camgöbeği";
        if (c.equals("red") || c.equals("#ff2a2a") || c.equals("#ff3b4e") || c.equals("#ef4444")) return "Kırmızı";
        if (c.equals("amber") || c.equals("orange") || c.equals("#ff9e2c") || c.equals("#f59e0b")) return "Kehribar";
        if (c.equals("green") || c.equals("#2ee6a6") || c.equals("#10b981")) return "Yeşil";
        if (c.equals("blue") || c.equals("#3b82f6") || c.equals("#8ab4ff")) return "Mavi";
        if (c.equals("white") || c.equals("#ffffff")) return "Beyaz";
        if (c.startsWith("#")) return "Özel";
        return color;
    }

    static String reactorSummaryTr(String color, String mode) {
        String c = reactorColorTr(color);
        String m = stateLabelTr(mode);
        return (c + " · " + m).trim();
    }

    void updateDeckVisuals() {
        String st = online ? liveState : "offline";
        if (coreOrb != null) coreOrb.setState(st);
        if (focusOrb != null) focusOrb.setState(st);
        if (coreStateLabel != null) {
            coreStateLabel.setText(online ? "SİSTEM HAZIR // " + stateLabelTr(st) : "BEKLEMEDE // BAĞLANTI YOK");
            coreStateLabel.setTextColor(st.equals("estop") || st.equals("alert") ? CRIT : (online ? ACCENT : WARN));
        }
        if (teleLink != null) {
            teleLink.setText(linkModeLabel());
            teleLink.setTextColor(online ? GOOD : WARN);
        }
        if (teleReactor != null) teleReactor.setText(reactorSummary);
        if (teleCamera != null) teleCamera.setText(cameraSummary);
    }

    void setConnection(boolean connected, boolean needsPair, String detail) {
        if (destroyed) return;
        boolean changed = online != connected;
        online = connected;
        pill.setText(connected ? (Api.base(this).contains("127.0.0.1") ? "USB AKTİF" : "WIFI AKTİF") : (needsPair ? "EŞLEŞTİR" : "ÇEVRİMDIŞI"));
        pill.setTextColor(connected ? GOOD : WARN);
        updateDeckVisuals();
        if (connectionBox != null) {
            if (screen.equals("chat")) connectionBox.setVisibility(connected ? View.GONE : View.VISIBLE);
            if (connectionHint != null) connectionHint.setText(detail);
        }
        if (!connected) {
            subtitle.setText(needsPair ? "Eşleştirme (QR/PIN) bekleniyor" : "Bilgisayar yanıtı bekleniyor");
            if (changed) {
                if (screen.equals("tasks")) {
                    showPage("settings");
                    if (connectionHint != null) connectionHint.setText(detail);
                }
                if (scroll != null) scroll.post(() -> scroll.fullScroll(View.FOCUS_UP));
            }
        }
        if (connected && !activeJob.isEmpty()) pollJob();
        if (changed && connected && screen.equals("tasks")) fetchTasks();
    }

    void refresh(boolean manual) {
        if (checking || destroyed) return;
        checking = true;
        worker.execute(() -> {
            try {
                // First auto-discover any reachable PC host (Wi-Fi LAN or USB 127.0.0.1) if current fails
                String current = Api.base(this);
                if (!Api.probeHealth(current, 1100)) {
                    String found = Api.resolveReachableBase(this, current);
                    if (found == null) throw new java.io.IOException("Tum adresler zaman asimina ugradi.");
                }
                JSONObject health = Api.request(this, "/rei/health", null, true);
                // Verify companion token on authenticated endpoint!
                JSONObject stateObj = Api.request(this, "/rei/state", null, false);
                String session = health.optString("version", VERSION);
                boolean ready = health.optBoolean("ok");
                String st = stateObj.optString("state", "idle");
                JSONObject reactor = stateObj.optJSONObject("reactor");
                String rSum = reactor != null ? reactorSummaryTr(reactor.optString("color", "cyan"), reactor.optString("mode", st)) : "Aktif";
                String cSum = stateObj.optBoolean("camera_active", false) ? "Aktif" : "Kapalı";

                main.post(() -> {
                    checking = false;
                    liveState = st;
                    reactorSummary = rSum;
                    cameraSummary = cSum;
                    providerLabel = "Lunax " + session + " (" + (Api.base(this).contains("127.0.0.1") ? "USB" : "Wi-Fi") + ")";
                    subtitle.setText((ready ? "Çevrimiçi • " : "Bağlı • ") + Api.base(this).replace("http://", ""));
                    if (!lastSession.isEmpty() && !lastSession.equals(session) && !activeJob.isEmpty()) {
                        activeJob = "";
                        getSharedPreferences("rei", 0).edit().remove("active_job").apply();
                        addHistory("Lunax", "Bilgisayar bağlantısı yeniden başladı. Önceki görevin sonucu doğrulanamadı.");
                        if (screen.equals("chat")) showPage("chat");
                    }
                    lastSession = session;
                    getSharedPreferences("rei", 0).edit().putString("server_session", session).apply();
                    setConnection(true, false, "Bilgisayar ve Lunax hazır (" + Api.base(this) + ").");
                    if (manual) toast("Bağlantı doğrulandı: " + Api.base(this));
                });
            } catch (Exception e) {
                main.post(() -> {
                    checking = false;
                    boolean auth = e instanceof Api.ApiError && ((Api.ApiError) e).status == 401;
                    String msg = auth
                        ? "Eşleştirme gerekli (" + Api.base(this) + "). QR okut veya 6 haneli PIN gir."
                        : "Sunucuya ulaşılamadı (" + Api.base(this) + "). Bilgisayarda Lunax açık olmalı; Wi-Fi için Güvenlik Duvarı 7777 izni veya USB kablosuyla adb reverse gerekir.";
                    setConnection(false, auth, msg);
                    if (manual) toast(msg);
                });
            }
        });
    }

    void pair(String rawPin) { pair(null, rawPin); }
    void pair(String targetServer, String rawPin) {
        String pin = rawPin == null ? "" : rawPin.replaceAll("\\s+", "");
        if (!pin.matches("[0-9]{6}")) {
            toast("6 haneli eşleştirme kodunu gir.");
            return;
        }
        pill.setText("EŞLEŞİYOR");
        worker.execute(() -> {
            try {
                if (targetServer != null && !targetServer.trim().isEmpty()) {
                    Api.applyLink(this, targetServer.trim(), null);
                }
                // Try every candidate host (LAN + 127.0.0.1 USB reverse) before failing
                String reachable = Api.resolveReachableBase(this, targetServer);
                if (reachable != null) {
                    Api.setBase(this, reachable);
                }
                JSONObject body = new JSONObject();
                body.put("code", pin);
                JSONObject result = Api.request(this, "/pair", body, true);
                Api.saveToken(this, result.getString("token"));
                main.post(() -> {
                    if (code != null) code.setText("");
                    toast("Eşleştirme tamamlandı (" + Api.base(this) + ").");
                    refresh(true);
                    startMonitor();
                });
            } catch (Exception e) {
                main.post(() -> {
                    boolean badCode = e instanceof Api.ApiError && ((Api.ApiError) e).status == 401;
                    boolean denied = e instanceof Api.ApiError && ((Api.ApiError) e).status == 403;
                    String msg = badCode
                        ? "Eşleştirme kodu geçersiz veya süresi dolmuş (" + Api.base(this) + ")."
                        : denied
                            ? "Bilgisayar erişimi reddetti (yalnızca aynı yerel ağ / LAN)."
                            : "Bilgisayara ulaşılamadı. Bilgisayarda Lunax Ayarlar -> Telefon kısmından Port 7777 iznini aç veya USB kablosu kullan.";
                    setConnection(false, badCode, msg);
                    toast(msg);
                });
            }
        });
    }

    void addHistory(String role, String text) {
        try {
            JSONObject item = new JSONObject();
            item.put("role", role);
            item.put("text", text);
            history.put(item);
            while (history.length() > 30) history.remove(0);
            saveHistory();
        } catch (Exception ignored) { }
    }

    void saveHistory() {
        try { Api.saveEncrypted(this, "history", history.toString()); }
        catch (Exception ignored) { toast("Sohbet geçmişi kaydedilemedi."); }
    }

    void renderHistory() {
        for (int i = 0; i < history.length(); i++) {
            JSONObject item = history.optJSONObject(i);
            if (item != null) bubble(item.optString("role"), item.optString("text"), item.optString("role").equals("Sen"));
        }
    }

    TextView bubble(String role, String value, boolean user) {
        LinearLayout box = column();
        box.setPadding(dp(14), dp(10), dp(14), dp(10));
        if (user) {
            box.setBackground(shapeStroke(RAISED, 16, Color.argb(120, 0, 229, 255)));
        } else {
            box.setBackground(shapeStroke(CARD, 16, Color.argb(46, 0, 229, 255)));
        }
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, -2);
        p.topMargin = dp(8);
        p.leftMargin = user ? dp(40) : 0;
        p.rightMargin = user ? 0 : dp(16);
        feed.addView(box, p);
        TextView hdr = label(role.equals("Sen") ? "OPERATÖR" : "LUNAX", 10, user ? ACCENT : GOOD);
        hdr.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
        box.addView(hdr);
        TextView body = label(value, 15, INK);
        body.setTextIsSelectable(true);
        box.addView(body);
        if (scroll != null) scroll.post(() -> scroll.fullScroll(View.FOCUS_DOWN));
        return body;
    }

    void send(String value, String kind) {
        if (value.isEmpty()) return;
        if (!online) { showPage("settings"); toast("Önce bilgisayardaki Lunax’a bağlan."); return; }
        if (sending || !activeJob.isEmpty()) { toast("Önce mevcut görevin tamamlanmasını bekle."); return; }
        if (!screen.equals("chat")) showPage("chat");
        sending = true;
        addHistory("Sen", value);
        bubble("Sen", value, true);
        currentReply = bubble("Lunax", "Görevin iletiliyor…", false);
        taskState = label("İletiliyor…", 11, ACCENT);
        feed.addView(taskState);
        if (message != null) message.setText("");
        getSharedPreferences("rei", 0).edit().remove("draft").apply();
        worker.execute(() -> {
            try {
                JSONObject body = new JSONObject();
                body.put("text", value);
                body.put("kind", kind);
                JSONObject heard = Api.request(this, "/rei/assistant/hear", body, false);
                String answer = heard.optString("briefing");
                if (answer.isEmpty() && heard.optJSONObject("dev") != null) {
                    answer = heard.optJSONObject("dev").optString("text", heard.optJSONObject("dev").toString());
                }
                if (answer.isEmpty()) {
                    answer = heard.optBoolean("wake") ? "Dinliyorum." : heard.optBoolean("estop_phrase") ? "Motorlar durdu." : "İletildi: " + value;
                }
                final String said = answer;
                main.post(() -> {
                    sending = false;
                    activeJob = "";
                    if (currentReply != null) currentReply.setText(said);
                    addHistory("Lunax", said);
                    if (taskState != null) taskState.setText("Tamamlandı");
                });
            } catch (Exception e) {
                main.post(() -> {
                    sending = false;
                    String error = "Komut iletilemedi (" + e.getMessage() + "). Bağlantını kontrol et.";
                    if (currentReply != null) currentReply.setText(error);
                    addHistory("Lunax", error);
                    refresh(false);
                });
            }
        });
    }

    void pollJob() {
        if (jobPolling || activeJob.isEmpty() || destroyed) return;
        main.removeCallbacks(jobTick);
        jobPolling = true;
        String id = activeJob;
        worker.execute(() -> {
            try {
                JSONObject result = Api.request(this, "/jobs/" + id, null, false);
                main.post(() -> {
                    jobPolling = false;
                    if (!activeJob.equals(id)) return;
                    String state = result.optString("state");
                    if (state.equals("completed") || state.equals("failed")) {
                        String answer = result.optString("reply", "Görev tamamlandı.");
                        activeJob = "";
                        approvalShown = "";
                        getSharedPreferences("rei", 0).edit().remove("active_job").apply();
                        addHistory("Lunax", answer);
                        if (currentReply != null) currentReply.setText(answer);
                        if (taskState != null) taskState.setText(state.equals("failed") ? "Başarısız" : "Tamamlandı");
                        if (screen.equals("tasks")) fetchTasks();
                        return;
                    }
                    JSONArray steps = result.optJSONArray("steps");
                    if (taskState != null) {
                        taskState.setText(state.equals("approval_required") ? "Onayın gerekiyor"
                            : steps != null && steps.length() > 0 ? steps.optString(steps.length() - 1) : "Lunax çalışıyor…");
                    }
                    String partial = result.optString("partial");
                    if (currentReply != null && !partial.isEmpty()) currentReply.setText(partial);
                    JSONObject approval = result.optJSONObject("approval");
                    if (approval != null) showApproval(approval);
                    main.postDelayed(jobTick, 1500);
                });
            } catch (Exception e) {
                main.post(() -> {
                    jobPolling = false;
                    if (e instanceof Api.ApiError && ((Api.ApiError) e).status == 404) {
                        activeJob = "";
                        approvalShown = "";
                        getSharedPreferences("rei", 0).edit().remove("active_job").apply();
                        String notice = "Bu görev bilgisayarda bulunamıyor.";
                        addHistory("Lunax", notice);
                        if (currentReply != null) currentReply.setText(notice);
                        if (taskState != null) taskState.setText("Sonuç yok");
                        return;
                    }
                    setConnection(false, false, "Görev bağlantısı kesildi.");
                });
            }
        });
    }

    void showApproval(JSONObject value) {
        String id = value.optString("id");
        if (id.equals(approvalShown) || isFinishing()) return;
        approvalShown = id;
        new AlertDialog.Builder(this).setTitle("İşleme izin veriyor musun?")
            .setMessage(value.optString("description") + "\n\nYalnızca gösterilen işlem içindir.")
            .setCancelable(false)
            .setNegativeButton("Reddet", (d, w) -> answerApproval(id, false))
            .setPositiveButton("Onayla", (d, w) -> answerApproval(id, true)).show();
    }

    void answerApproval(String id, boolean yes) {
        worker.execute(() -> {
            try {
                JSONObject body = new JSONObject();
                body.put("approved", yes);
                Api.request(this, "/approvals/" + id, body, false);
                main.post(() -> toast(yes ? "Onaylandı." : "Reddedildi."));
            } catch (Exception e) {
                main.post(() -> {
                    approvalShown = "";
                    toast("Onay iletilemedi.");
                });
            }
        });
    }

    void fetchTasks() {
        if (!screen.equals("tasks")) return;
        worker.execute(() -> {
            try {
                JSONArray jobs = Api.request(this, "/jobs", null, false).optJSONArray("jobs");
                main.post(() -> {
                    if (!screen.equals("tasks")) return;
                    feed.removeAllViews();
                    if (jobs == null || jobs.length() == 0) {
                        feed.addView(label("Henüz görev yok.", 15, MUTED));
                        return;
                    }
                    for (int i = 0; i < jobs.length(); i++) {
                        JSONObject j = jobs.optJSONObject(i);
                        if (j == null) continue;
                        LinearLayout c = card(feed, j.optString("prompt"));
                        String state = j.optString("state");
                        c.addView(label(state.equals("completed") ? "Tamamlandı" : state.equals("failed") ? "Tamamlanamadı" : "Çalışıyor", 12, ACCENT));
                        c.addView(label(j.optString("reply"), 13, MUTED));
                        final String id = j.optString("id");
                        if (state.equals("running") || state.equals("approval_required")) {
                            button(c, "Görevi Aç", false, v -> {
                                activeJob = id;
                                getSharedPreferences("rei", 0).edit().putString("active_job", id).apply();
                                showPage("chat");
                            });
                        }
                    }
                });
            } catch (Exception e) {
                main.post(() -> {
                    if (screen.equals("tasks")) {
                        feed.removeAllViews();
                        feed.addView(label("Görevler için bilgisayar bağlantısı gerekli.", 14, WARN));
                    }
                });
            }
        });
    }

    void fetchPresence() {
        worker.execute(() -> {
            try {
                JSONObject state = Api.request(this, "/rei/state", null, false);
                JSONObject devices = Api.request(this, "/rei/devices", null, false);
                state.put("devices", devices.opt("devices"));
                main.post(() -> showDevices(state));
            } catch (Exception e) {
                main.post(() -> {
                    if (focusBox != null) {
                        focusBox.removeAllViews();
                        focusBox.addView(label("Cihaz durumu için bilgisayar bağlantısı gerekli.", 14, WARN));
                    }
                });
            }
        });
    }

    void showDevices(JSONObject state) {
        if (focusBox == null) return;
        focusBox.removeAllViews();
        String mode = state.optString("state", "idle");
        liveState = mode;
        if (focusOrb != null) focusOrb.setState(mode);
        TextView big = label("MOD // " + stateLabelTr(mode), 20, mode.equals("alert") || mode.equals("estop") ? CRIT : ACCENT);
        big.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
        focusBox.addView(big);
        JSONObject reactor = state.optJSONObject("reactor");
        if (reactor != null) {
            focusBox.addView(label("Arc Reaktörü: " + reactorSummaryTr(reactor.optString("color", "cyan"), reactor.optString("mode", mode)), 14, INK));
        }
        JSONArray devices = state.optJSONArray("devices");
        if (devices != null) {
            for (int i = 0; i < devices.length(); i++) {
                JSONObject d = devices.optJSONObject(i);
                if (d != null) focusBox.addView(label(d.optString("id") + " · " + d.optString("status", d.optString("kind", "")), 13, MUTED));
            }
        }
        if (devices == null || devices.length() == 0) {
            focusBox.addView(label("Ek donanım bildirimi yok; masaüstü optik & ADB devrede.", 13, MUTED));
        }
    }

    void remote(String op) {
        if (!online) { toast("Önce Lunax’a bağlan."); return; }
        worker.execute(() -> {
            try {
                JSONObject body = new JSONObject();
                if (op.equals("estop")) Api.request(this, "/rei/estop", body, false);
                else { body.put("op", op); Api.request(this, "/rei/pc", body, false); }
                main.post(() -> toast(op.equals("estop") ? "ACİL DURDURMA (E-STOP) GÖNDERİLDİ." : "Komut iletildi: " + op));
            } catch (Exception e) {
                main.post(() -> toast("Komut iletilemedi: " + e.getMessage()));
            }
        });
    }

    void voice() {
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "tr-TR");
        intent.putExtra(RecognizerIntent.EXTRA_PROMPT, "Lunax Dinliyor…");
        try { startActivityForResult(intent, 202); }
        catch (Exception e) { toast("Bu telefonda sesle yazma hizmeti bulunamadı."); }
    }

    @Override protected void onActivityResult(int r, int result, Intent data) {
        super.onActivityResult(r, result, data);
        if (r == 404 && result == RESULT_OK) {
            toast("QR eşleştirildi, bağlanıyor…");
            refresh(true);
            return;
        }
        if (r == 202 && result == RESULT_OK && data != null) {
            ArrayList<String> words = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
            if (words != null && !words.isEmpty()) {
                if (!screen.equals("chat")) showPage("chat");
                if (message != null) message.setText(words.get(0));
                send(words.get(0), "voice");
            }
        }
    }

    void startMonitor() {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 101);
            return;
        }
        getSharedPreferences("rei", 0).edit().putBoolean("notifications_enabled", true).apply();
        boolean background = ReiWakeJob.schedule(this);
        try {
            startForegroundService(new Intent(this, MonitorService.class));
            if (!background) toast("Sürekli izleme açık.");
        } catch (Exception e) {
            toast(background ? "Arka plan kontrolü açık." : "Android bildirim izleme başlatılamadı.");
        }
    }

    @Override public void onRequestPermissionsResult(int r, String[] p, int[] g) {
        super.onRequestPermissionsResult(r, p, g);
        if (r == 101 && g.length > 0 && g[0] == PackageManager.PERMISSION_GRANTED) startMonitor();
    }

    void toast(String text) { Toast.makeText(this, text, Toast.LENGTH_LONG).show(); }
    @Override protected void onResume() { super.onResume(); if (page != null) refresh(false); }
    @Override protected void onPause() {
        if (message != null) getSharedPreferences("rei", 0).edit().putString("draft", message.getText().toString()).apply();
        super.onPause();
    }
    @Override protected void onDestroy() {
        destroyed = true;
        main.removeCallbacksAndMessages(null);
        worker.shutdown();
        super.onDestroy();
    }
}
