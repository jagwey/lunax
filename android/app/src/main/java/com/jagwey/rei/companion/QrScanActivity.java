package com.jagwey.rei.companion;

import android.Manifest;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Bundle;
import android.util.Size;
import android.view.Gravity;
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

/** Reads the dashboard pairing QR (rei://pair?host&port&token) with the camera. */
public class QrScanActivity extends AppCompatActivity {
    static final int CAMERA = 77;
    final AtomicBoolean done = new AtomicBoolean(false);
    final ExecutorService cameraExecutor = Executors.newSingleThreadExecutor();
    final QRCodeReader reader = new QRCodeReader();
    final Map<DecodeHintType, Object> hints = new EnumMap<>(DecodeHintType.class);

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
                TextView banner = new TextView(this);
                banner.setText("Bilgisayardaki Rei QR kodunu okut");
                banner.setTextColor(Color.WHITE);
                banner.setBackgroundColor(Color.argb(170, 0, 0, 0));
                banner.setPadding(32, 20, 32, 20);
                FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(-2, -2, Gravity.TOP | Gravity.CENTER_HORIZONTAL);
                lp.topMargin = 72;
                root.addView(banner, lp);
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
            if (text != null && text.startsWith("rei://") && done.compareAndSet(false, true)) {
                runOnUiThread(() -> {
                    try {
                        Api.applyLink(this, text, null);
                        Toast.makeText(this, "Rei ile eşleştirildi.", Toast.LENGTH_SHORT).show();
                        setResult(RESULT_OK);
                    } catch (Exception e) {
                        Toast.makeText(this, "Bu QR bir Rei eşleştirme kodu değil.", Toast.LENGTH_LONG).show();
                        done.set(false);
                    }
                    if (done.get()) finish();
                });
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
