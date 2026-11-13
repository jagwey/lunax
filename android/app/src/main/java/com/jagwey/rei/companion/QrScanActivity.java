package com.jagwey.rei.companion;

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Bundle;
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
import com.google.zxing.BinaryBitmap;
import com.google.zxing.PlanarYUVLuminanceSource;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.qrcode.QRCodeReader;
import java.nio.ByteBuffer;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/** Reads the dashboard pairing QR (rei://pair?host&port&token) with the camera. */
public class QrScanActivity extends AppCompatActivity {
    static final int CAMERA = 77;
    final AtomicBoolean done = new AtomicBoolean(false);
    final ExecutorService cameraExecutor = Executors.newSingleThreadExecutor();
    final QRCodeReader reader = new QRCodeReader();

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.CAMERA}, CAMERA);
            return;
        }
        start();
    }

    @Override public void onRequestPermissionsResult(int code, @NonNull String[] permissions, @NonNull int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code == CAMERA && results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) start();
        else { Toast.makeText(this, "Camera permission is required to scan the Rei QR.", Toast.LENGTH_LONG).show(); finish(); }
    }

    void start() {
        ListenableFuture<ProcessCameraProvider> future = ProcessCameraProvider.getInstance(this);
        future.addListener(() -> {
            try {
                ProcessCameraProvider provider = future.get();
                PreviewView view = new PreviewView(this);
                setContentView(view);
                Preview preview = new Preview.Builder().build();
                preview.setSurfaceProvider(view.getSurfaceProvider());
                ImageAnalysis analysis = new ImageAnalysis.Builder()
                    .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                    .build();
                analysis.setAnalyzer(cameraExecutor, this::analyze);
                provider.unbindAll();
                provider.bindToLifecycle(this, CameraSelector.DEFAULT_BACK_CAMERA, preview, analysis);
            } catch (Exception e) {
                Toast.makeText(this, "Camera did not start.", Toast.LENGTH_LONG).show();
                finish();
            }
        }, ContextCompat.getMainExecutor(this));
    }

    void analyze(ImageProxy image) {
        if (done.get()) { image.close(); return; }
        try {
            ImageProxy.PlaneProxy plane = image.getPlanes()[0];
            ByteBuffer buffer = plane.getBuffer();
            byte[] bytes = new byte[buffer.remaining()];
            buffer.get(bytes);
            int width = image.getWidth();
            int height = image.getHeight();
            int row = plane.getRowStride();
            PlanarYUVLuminanceSource source = new PlanarYUVLuminanceSource(bytes, row, height, 0, 0, width, height, false);
            com.google.zxing.Result result = reader.decode(new BinaryBitmap(new HybridBinarizer(source)));
            String text = result.getText();
            if (text != null && text.startsWith("rei://") && done.compareAndSet(false, true)) {
                runOnUiThread(() -> {
                    try {
                        Api.applyLink(this, text, null);
                        Toast.makeText(this, "Paired with Rei.", Toast.LENGTH_SHORT).show();
                        setResult(RESULT_OK);
                    } catch (Exception e) {
                        Toast.makeText(this, "That QR is not a Rei pairing code.", Toast.LENGTH_LONG).show();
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
