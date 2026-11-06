# REI vision engine: decision record and measurement limits

Research snapshot: **2026-11-05**. No dependency was installed or upgraded for this change. Research is not a claim that the newest packages have passed REI packaging or camera tests.

## Technology selection

**MediaPipe Hand Landmarker / Gesture Recognizer:** REI's build pins `mediapipe==0.10.14` and uses the legacy `mp.solutions.hands` API with the two bundled `.tflite` models. The current publisher release queried from [PyPI](https://pypi.org/project/mediapipe/) is **1.2.2**, uploaded November 3, 2026; its Windows x64 wheel exists. Current [Tasks Python setup](https://developers.google.com/edge/mediapipe/solutions/setup_python) documents Python 3.9–3.14 and Windows x64/ARM64. Those current compatibility claims do not establish compatibility of the old pinned binary with Python 3.13. The state-machine tests use Python 3.13 without loading MediaPipe; production packaging must keep its previously validated interpreter.

MediaPipe is [Apache-2.0](https://github.com/google-ai-edge/mediapipe/blob/master/LICENSE). The [HandLandmarker API](https://ai.google.dev/edge/api/mediapipe/python/mp/tasks/vision/HandLandmarker) offers asynchronous live-stream input with monotonic timestamps and may drop input while busy. [Gesture Recognizer](https://developers.google.com/edge/mediapipe/solutions/vision/gesture_recognizer) returns categories and 21 landmarks; its seven canned gestures do not replace REI's pinch duration, drag release, hysteresis or window safety rules. Tasks use a different model/API path, so migration needs explicit model packaging, offline startup and recognition regression testing. Retain legacy tracking in this patch; no claim of long-term upstream support for that legacy surface.

The current upstream [privacy notice](https://github.com/google-ai-edge/mediapipe#privacy-notice), modified June 5, 2026, distinguishes on-device input processing from performance/utilization metrics sent to Google by Tasks APIs. Before migrating, verify actual version-specific telemetry controls and preserve the application's privacy expectations. REI's current worker does not itself upload or save frames; this is not a network audit of every third-party binary.

**OpenCV:** REI pins `opencv-contrib-python==4.11.0.86` with NumPy 1.26.4. The current [publisher package](https://pypi.org/project/opencv-contrib-python/) is **5.0.0.93** (July 2, 2026), with Windows x64 `cp37-abi3` wheels. Wheels are CPU builds; installing them does not imply CUDA acceleration. Its publisher documents one `cv2` package per environment and warns against installing normal/contrib variants together. OpenCV is Apache-2.0, wheel build scripts MIT, with bundled FFmpeg and other notices requiring retention. Keep the current package to avoid untested NumPy/binary/packaging changes; headless or newer builds require a separate measured migration.

**One Euro:** independently implement the published speed-adaptive low-pass algorithm in `rei/hand_filters.py`; no extra runtime dependency. The [authors' page and CHI 2012 paper](https://gery.casiez.net/1euro/) explain minimum cutoff versus low-speed jitter and beta versus motion lag. It is an algorithm, not a pinned package version. The page lists language-specific reference implementations/licenses; none was copied into this repository. Tune REI's parameters with real users before calling them optimal.

**GestureOS-like candidate:** [GestureOS](https://github.com/akaKRISH/GestureOS) has an [MIT license](https://github.com/akaKRISH/GestureOS/blob/master/LICENSE) and a [v1.0.0 Windows portable release](https://github.com/akaKRISH/GestureOS/releases/tag/v1.0.0) published August 23, 2026. Its [requirements](https://github.com/akaKRISH/GestureOS/blob/master/requirements.txt) pin MediaPipe 0.10.35, OpenCV 4.13.0.92, PySide6 6.11.1 and both competing OpenCV packages. It provides a useful architecture reference, not a justified additional runtime: REI already owns a Qt GUI and safe event state machine. A release alone does not prove sustained maintenance, gesture accuracy or Windows device coverage. No upstream executable was downloaded or executed and no code copied.

## Implemented behavior

- Two hands, 21 landmarks, current cursor/scroll/click/window gestures, F8 and existing explicit enable/start controls remain.
- Timestamp-aware One Euro smoothing and dynamic deadzone replace frame-rate-dependent EMA; the existing smoothing slider remains effective.
- Gestures require both frame debounce and elapsed temporal confirmation; one-shot events have cooldowns. Pinch hysteresis is retained.
- Invalid/missing/low-handedness-confidence hands immediately cancel pending clicks and release held operations. Handedness scores are **not** landmark accuracy scores. Missing scores fail closed when confidence filtering is supplied.
- A frame interval over 0.5 seconds resets gesture state; combo-only dropout grace is 0.25 seconds. A blocked camera driver can delay F8 polling/worker completion; threads are not forcibly terminated.
- `set_profile(name, dominant_hand)` queues balanced/precision/responsive configuration on the camera thread; left dominant mode swaps pointer/action hands. Existing gesture toggles remain configurable; arbitrary learned custom classifiers were not added.
- Calibration keeps at most 600 samples and rejects malformed/nonfinite samples. Existing saved bounds remain compatible.
- GUI preview retains one latest frame and one pending notification. Repeated status text is suppressed, runtime metric history is bounded to 120 samples. Stop requests are nonblocking for GUI callers and cleanup releases input even when window cleanup fails.

## UI integration contract

`HandCamera.frame_ready(QImage)` remains compatible. It is delivered through a GUI-thread relay, not an accumulating worker image queue. `metrics(dict)` emits at most twice per second with `fps`, `processing_ms`, `processing_p95_ms`, `ui_frames_replaced`, `gesture`, `hands`, `paused`, `profile`, `handedness_scores`, `tracking_timeout_seconds`, `combo_dropout_grace_seconds`, `source`, and `latency_source`.

FPS is measured worker output cadence (including capture and frame pacing). Processing time measures capture-read start through frame publication, excluding sensor exposure/buffering and display presentation. It is not end-to-end input latency. Camera buffer-size=1 is requested but the backend may ignore it. No zero-drop or target-FPS promise is made. CPU/RAM/VRAM need separate whole-process measurements.

## Verification

`py -3.13 -m unittest tests.test_hands tests.test_hand_calibration tests.test_hand_engine`: **32 passed**. The existing PySide6 environment also ran `tests.test_hand_camera_relay`: **34 total passed**, including a background producer publishing 10,000 frames before GUI processing; exactly the latest frame was delivered. Neither test opens a camera or injects operating-system input.

Run `py -3.13 scripts/hand_benchmark.py --frames 10000 --output docs/benchmarks/hand-synthetic.json` to reproduce a deterministic CPU state-machine benchmark. Recorded sample: mean **0.263 ms**, P95 **0.465 ms**, P99 **0.604 ms**; traced peak **451,384 bytes**. `perf_counter_ns` and `tracemalloc` are enabled, so these figures include instrumentation overhead and are not camera inference FPS. The memory figure includes the benchmark timing list and is not process RSS. Host/Python details and all skipped categories are in the JSON artifact.

**Physical camera FPS, detection accuracy, sensor-to-display latency, DPI/multi-monitor window behavior and real injected input: SKIP / not measured.** The benchmark imports neither OpenCV nor MediaPipe, and loads no model. User-initiated device validation remains required.
