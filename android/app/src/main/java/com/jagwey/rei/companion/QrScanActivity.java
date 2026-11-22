package com.jagwey.rei.companion;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.util.Size;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.camera.core.CameraSelector;
import androidx.camera.core.ImageAnalysis;
import androidx.camera.core.ImageProxy;
import androidx.camera.core.Preview;
import androidx.camera.lifecycle.ProcessCameraProvider;
import androidx.camera.view.PreviewView;
import androidx.core.content.ContextCompat;
import com.google.common.util.concurrent.ListenableFuture;
import com.google.zxing.BarcodeFormat;
import com.google.zxing.BinaryBitmap;
import com.google.zxing.DecodeHintType;
import com.google.zxing.LuminanceSource;
import com.google.zxing.PlanarYUVLuminanceSource;
import com.google.zxing.Result;
import com.google.zxing.common.GlobalHistogramBinarizer;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.qrcode.QRCodeReader;
import java.nio.ByteBuffer;
import java.util.Collections;
import java.util.EnumMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/** Lunax cyan-reticle QR scanner supporting lunax:// and legacy rei:// multi-host pairing links. */
public class QrScanActivity extends AppCompatActivity {
    static final int CAMERA = 77;
    final AtomicBoolean done = new AtomicBoolean(false);
    final ExecutorService cameraExecutor = Executors.newSingleThreadExecutor();
    final QRCodeReader reader = new QRCodeReader();
    final Map<DecodeHintType, Object> hints = new EnumMap<>(DecodeHintType.class);
    TextView statusBanner;

    static boolean isPairingScheme(String text) {
        if (text == null) return false;
        String lower = text.trim().toLowerCase();
        return lower.startsWith("lunax://") || lower.startsWith("rei://");
    }

    private static final class ReticleView extends View {
        private final Paint maskPaint = new Paint();
        private final Paint cornerPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint scanPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private float beamY = 0f;

        ReticleView(Context context) {
            super(context);
            maskPaint.setColor(Color.argb(128, 4, 8, 18));
            cornerPaint.setColor(Color.rgb(0, 229, 255));
            cornerPaint.setStyle(Paint.Style.STROKE);
            cornerPaint.setStrokeWidth(7f);
            cornerPaint.setStrokeCap(Paint.Cap.SQUARE);
            scanPaint.setColor(Color.argb(180, 0, 229, 255));
            scanPaint.setStrokeWidth(3f);
        }

        @Override protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            float w = getWidth();
            float h = getHeight();
            if (w <= 0 || h <= 0) return;
            float box = Math.min(w, h) * 0.64f;
            float left = (w - box) * 0.5f;
            float top = (h - box) * 0.5f;
            float right = left + box;
            float bottom = top + box;
            float len = box * 0.14f;

            canvas.drawRect(0, 0, w, top, maskPaint);
            canvas.drawRect(0, bottom, w, h, maskPaint);
            canvas.drawRect(0, top, left, bottom, maskPaint);
            canvas.drawRect(right, top, w, bottom, maskPaint);

            canvas.drawLine(left, top, left + len, top, cornerPaint);
            canvas.drawLine(left, top, left, top + len, cornerPaint);
            canvas.drawLine(right - len, top, right, top, cornerPaint);
            canvas.drawLine(right, top, right, top + len, cornerPaint);
            canvas.drawLine(left, bottom - len, left, bottom, cornerPaint);
            canvas.drawLine(left, bottom, left + len, bottom, cornerPaint);
            canvas.drawLine(right, bottom - len, right, bottom, cornerPaint);
            canvas.drawLine(right - len, bottom, right, bottom, cornerPaint);

            beamY = (beamY + 4.5f);
            if (beamY > box) beamY = 0f;
            float y = top + beamY;
            canvas.drawLine(left + 12f, y, right - 12f, y, scanPaint);
            postInvalidateDelayed(24L);
        }
    }

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        hints.put(DecodeHintType.TRY_HARDER, Boolean.TRUE);
        hints.put(DecodeHintType.POSSIBLE_FORMATS, Collections.singletonList(BarcodeFormat.QR_CODE));
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.CAMERA}, CAMERA);
            return;
        }
        start();
    }

    @Override public void onRequestPermissionsResult(int code, @NonNull String[] permissions, @NonNull int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code == CAMERA && results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) start();
        else { Toast.makeText(this, "QR taramak için kamera izni gerekli.", Toast.LENGTH_LONG).show(); finish(); }
    }

    void start() {
        ListenableFuture<ProcessCameraProvider> future = ProcessCameraProvider.getInstance(this);
        future.addListener(() -> {
            try {
                ProcessCameraProvider provider = future.get();
                FrameLayout root = new FrameLayout(this);
                PreviewView view = new PreviewView(this);
                root.addView(view, new FrameLayout.LayoutParams(-1, -1));
                root.addView(new ReticleView(this), new FrameLayout.LayoutParams(-1, -1));

                TextView topBanner = new TextView(this);
                topBanner.setText("LUNAX // OPTİK QR EŞLEŞTİRME");
                topBanner.setTextColor(Color.rgb(0, 229, 255));
                topBanner.setTextSize(13f);
                topBanner.setLetterSpacing(0.08f);
                GradientDrawable topBg = new GradientDrawable();
                topBg.setColor(Color.argb(218, 5, 10, 20));
                topBg.setCornerRadius(32f);
                topBg.setStroke(2, Color.argb(128, 0, 229, 255));
                topBanner.setBackground(topBg);
                topBanner.setPadding(42, 22, 42, 22);
                FrameLayout.LayoutParams topLp = new FrameLayout.LayoutParams(-2, -2, Gravity.TOP | Gravity.CENTER_HORIZONTAL);
                topLp.topMargin = 72;
                root.addView(topBanner, topLp);

                statusBanner = new TextView(this);
                statusBanner.setText("Bilgisayardaki Lunax QR kodunu çerçeveye hizala");
                statusBanner.setTextColor(Color.rgb(228, 244, 255));
                statusBanner.setTextSize(13f);
                statusBanner.setBackground(topBg);
                statusBanner.setPadding(40, 20, 40, 20);
                FrameLayout.LayoutParams botLp = new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
                botLp.bottomMargin = 88;
                root.addView(statusBanner, botLp);

                setContentView(root);
                Preview preview = new Preview.Builder().build();
                preview.setSurfaceProvider(view.getSurfaceProvider());
                ImageAnalysis analysis = new ImageAnalysis.Builder()
                    .setTargetResolution(new Size(1280, 720))
                    .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                    .build();
                analysis.setAnalyzer(cameraExecutor, this::analyze);
                provider.unbindAll();
                provider.bindToLifecycle(this, CameraSelector.DEFAULT_BACK_CAMERA, preview, analysis);
            } catch (Exception e) {
                Toast.makeText(this, "Kamera başlatılamadı.", Toast.LENGTH_LONG).show();
                finish();
            }
        }, ContextCompat.getMainExecutor(this));
    }

    private byte[] extractTightY(ImageProxy image) {
        ImageProxy.PlaneProxy plane = image.getPlanes()[0];
        ByteBuffer buffer = plane.getBuffer();
        buffer.rewind();
        int width = image.getWidth();
        int height = image.getHeight();
        int rowStride = plane.getRowStride();
        int pixelStride = plane.getPixelStride();
        byte[] raw = new byte[buffer.remaining()];
        buffer.get(raw);
        byte[] tight = new byte[width * height];
        for (int y = 0; y < height; y++) {
            int srcRow = y * rowStride;
            int dstRow = y * width;
            if (pixelStride == 1) {
                int copyLen = Math.min(width, raw.length - srcRow);
                if (copyLen > 0) System.arraycopy(raw, srcRow, tight, dstRow, copyLen);
            } else {
                for (int x = 0; x < width; x++) {
                    int idx = srcRow + x * pixelStride;
                    if (idx < raw.length) tight[dstRow + x] = raw[idx];
                }
            }
        }
        return tight;
    }

    private Result decodeSource(LuminanceSource source) {
        try {
            return reader.decode(new BinaryBitmap(new HybridBinarizer(source)), hints);
        } catch (Exception ignored) {
            reader.reset();
        }
        try {
            return reader.decode(new BinaryBitmap(new GlobalHistogramBinarizer(source)), hints);
        } catch (Exception ignored) {
            reader.reset();
        }
        return null;
    }

    void analyze(ImageProxy image) {
        if (done.get()) { image.close(); return; }
        try {
            int width = image.getWidth();
            int height = image.getHeight();
            byte[] yData = extractTightY(image);
            PlanarYUVLuminanceSource source = new PlanarYUVLuminanceSource(yData, width, height, 0, 0, width, height, false);
            Result result = decodeSource(source);
            if (result == null) result = decodeSource(source.invert());
            String text = result == null ? null : result.getText();
            if (isPairingScheme(text) && done.compareAndSet(false, true)) {
                runOnUiThread(() -> {
                    if (statusBanner != null) {
                        statusBanner.setText("QR okundu // PC adresleri ve USB doğrulanıyor…");
                        statusBanner.setTextColor(Color.rgb(255, 158, 44));
                    }
                });
                try {
                    Api.applyLink(this, text, null);
                    String reachable = Api.resolveReachableBase(this, Api.base(this));
                    runOnUiThread(() -> {
                        Intent res = new Intent();
                        res.putExtra("resolved_url", reachable == null ? Api.base(this) : reachable);
                        res.putExtra("reachable", reachable != null);
                        Toast.makeText(
                            this,
                            reachable != null
                                ? "Lunax ile eşleştirildi (" + reachable + ")"
                                : "QR kaydedildi; ağ testi bilgisayar yanıtı bekliyor.",
                            Toast.LENGTH_SHORT
                        ).show();
                        setResult(RESULT_OK, res);
                        finish();
                    });
                } catch (Exception e) {
                    runOnUiThread(() -> {
                        Toast.makeText(this, "Geçersiz Lunax QR kodu: " + e.getMessage(), Toast.LENGTH_LONG).show();
                        if (statusBanner != null) {
                            statusBanner.setText("Bilgisayardaki Lunax QR kodunu çerçeveye hizala");
                            statusBanner.setTextColor(Color.rgb(228, 244, 255));
                        }
                        done.set(false);
                    });
                }
            }
        } catch (Exception ignored) {
            reader.reset();
        } finally {
            image.close();
        }
    }

    @Override protected void onDestroy() {
        cameraExecutor.shutdown();
        super.onDestroy();
    }
}
