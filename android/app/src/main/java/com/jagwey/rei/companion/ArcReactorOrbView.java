package com.jagwey.rei.companion;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.view.View;
import android.view.animation.LinearInterpolator;

/** Hardware-accelerated 24-segment Arc Reactor core view synced to REI server state. */
final class ArcReactorOrbView extends View {
    private final Paint bgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint ringPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint segPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint innerPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint corePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF segRect = new RectF();
    private final RectF innerRect = new RectF();

    private ValueAnimator animator;
    private float phase = 0f;
    private String state = "idle";
    private int accentColor = Color.rgb(0, 229, 255);

    ArcReactorOrbView(Context context) {
        super(context);
        ringPaint.setStyle(Paint.Style.STROKE);
        segPaint.setStyle(Paint.Style.STROKE);
        segPaint.setStrokeCap(Paint.Cap.BUTT);
        innerPaint.setStyle(Paint.Style.STROKE);
        innerPaint.setStrokeCap(Paint.Cap.BUTT);
        corePaint.setStyle(Paint.Style.FILL);
    }

    void setState(String rawState) {
        String s = rawState == null ? "idle" : rawState.trim().toLowerCase();
        if (s.equals(state)) return;
        state = s;
        if (s.equals("estop") || s.equals("alert") || s.equals("error")) {
            accentColor = Color.rgb(255, 59, 78);
        } else if (s.equals("clutch") || s.equals("thinking") || s.equals("writing") || s.equals("pair")) {
            accentColor = Color.rgb(255, 158, 44);
        } else if (s.equals("speaking") || s.equals("talking")) {
            accentColor = Color.rgb(46, 230, 166);
        } else if (s.equals("offline")) {
            accentColor = Color.rgb(88, 114, 146);
        } else {
            accentColor = Color.rgb(0, 229, 255);
        }
        invalidate();
    }

    @Override protected void onAttachedToWindow() {
        super.onAttachedToWindow();
        if (animator == null) {
            animator = ValueAnimator.ofFloat(0f, 360f);
            animator.setDuration(14000L);
            animator.setRepeatCount(ValueAnimator.INFINITE);
            animator.setInterpolator(new LinearInterpolator());
            animator.addUpdateListener(a -> {
                float speed = (state.equals("thinking") || state.equals("speaking") || state.equals("listening")) ? 2.4f : 1.0f;
                phase = (((Float) a.getAnimatedValue()) * speed) % 360f;
                invalidate();
            });
            animator.start();
        }
    }

    @Override protected void onDetachedFromWindow() {
        if (animator != null) {
            animator.cancel();
            animator = null;
        }
        super.onDetachedFromWindow();
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        float w = getWidth();
        float h = getHeight();
        if (w <= 0 || h <= 0) return;
        float cx = w * 0.5f;
        float cy = h * 0.5f;
        float r = Math.min(w, h) * 0.44f;

        int rCol = Color.red(accentColor);
        int gCol = Color.green(accentColor);
        int bCol = Color.blue(accentColor);

        bgPaint.setShader(new RadialGradient(
            cx, cy, r,
            new int[]{Color.argb(66, rCol, gCol, bCol), Color.argb(235, 7, 15, 29), Color.TRANSPARENT},
            new float[]{0f, 0.72f, 1f},
            Shader.TileMode.CLAMP
        ));
        canvas.drawCircle(cx, cy, r, bgPaint);

        ringPaint.setStrokeWidth(Math.max(2f, r * 0.03f));
        ringPaint.setColor(Color.argb(145, rCol, gCol, bCol));
        canvas.drawCircle(cx, cy, r * 0.91f, ringPaint);

        // Outer 24 turbine segments
        float segR = r * 0.75f;
        segRect.set(cx - segR, cy - segR, cx + segR, cy + segR);
        segPaint.setStrokeWidth(Math.max(4f, r * 0.11f));
        segPaint.setColor(Color.argb(225, rCol, gCol, bCol));
        for (int i = 0; i < 24; i++) {
            float start = phase + i * 15f;
            canvas.drawArc(segRect, start, 8.5f, false, segPaint);
        }

        // Inner counter-rotating ring
        float inR = r * 0.48f;
        innerRect.set(cx - inR, cy - inR, cx + inR, cy + inR);
        innerPaint.setStrokeWidth(Math.max(2.5f, r * 0.045f));
        innerPaint.setColor(Color.argb(190, 214, 249, 255));
        for (int i = 0; i < 4; i++) {
            float start = -phase * 1.45f + i * 90f;
            canvas.drawArc(innerRect, start, 56f, false, innerPaint);
        }

        // Luminous nucleus
        float coreR = r * 0.28f;
        corePaint.setShader(new RadialGradient(
            cx, cy, coreR,
            new int[]{Color.argb(250, 238, 252, 255), Color.argb(175, rCol, gCol, bCol), Color.TRANSPARENT},
            new float[]{0f, 0.56f, 1f},
            Shader.TileMode.CLAMP
        ));
        canvas.drawCircle(cx, cy, coreR, corePaint);
    }
}
