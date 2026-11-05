"""Explicitly started local camera worker. Frames are never saved or uploaded."""
import sys
import threading
import time
from pathlib import Path
from PySide6.QtCore import QThread, Signal
from PySide6.QtGui import QImage
from rei.hands import HandController
from core.hand_performance import HandPerformance
from core.mouse_input import create_mouse_input

_LIVE_CAMERAS = set()


class HandCamera(QThread):
    frame_ready = Signal(object)
    status = Signal(str)
    tracking = Signal(str)
    window_outline = Signal(object)

    def __init__(self, camera_index=0):
        super().__init__()
        self.camera_index = camera_index
        self.stop_event = threading.Event()
        self.control_enabled = False
        self.controller = HandController()
        self.performance = HandPerformance()
        self.mouse_held = False
        self.calibration_requested = threading.Event()
        self.calibration_until = 0
        self.calibration_points = []
        from core.config_manager import ConfigManager
        from rei.hand_calibration import validate_bounds
        bounds = validate_bounds(ConfigManager.get("hand_calibration_bounds", None))
        if bounds:
            self.controller.calibration = bounds

    def run(self):
        capture = None
        mouse = None
        window_drag = None
        try:
            import cv2
            import mediapipe as mp
            mouse = create_mouse_input()
            if sys.platform == 'win32':
                from rei.window_drag import WindowsWindowDrag
                window_drag = WindowsWindowDrag()
            for relative in ("modules/hand_landmark/hand_landmark_full.tflite", "modules/palm_detection/palm_detection_full.tflite"):
                if not (Path(mp.__file__).parent / relative).is_file():
                    raise RuntimeError("El takip modeli pakette eksik. REI kurulumunu yeniden indir; otomatik model indirilmedi.")
            capture = cv2.VideoCapture(self.camera_index, cv2.CAP_DSHOW if sys.platform == "win32" else cv2.CAP_ANY)
            capture.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
            capture.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)
            if not capture.isOpened():
                raise RuntimeError("Kamera açılamadı. Windows kamera iznini ve kamera seçimini kontrol et.")
            self.status.emit("Kamera açık • görüntü yalnızca bu bilgisayarda işleniyor")
            with mp.solutions.hands.Hands(max_num_hands=2, model_complexity=1,
                    min_detection_confidence=.65, min_tracking_confidence=.65) as hands:
                while not self.stop_event.is_set():
                    started = time.monotonic()
                    if sys.platform == "win32":
                        import ctypes
                        if ctypes.windll.user32.GetAsyncKeyState(0x77) & 0x8000:  # F8 emergency stop
                            self.status.emit("F8 ile kamera ve el kontrolü durduruldu")
                            break
                    capture_started = time.perf_counter_ns()
                    ok, frame = capture.read()
                    capture_ms = (time.perf_counter_ns() - capture_started) / 1_000_000
                    if not ok:
                        raise RuntimeError("Kameradan görüntü alınamadı")
                    frame = cv2.flip(frame, 1)
                    rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                    inference_started = time.perf_counter_ns()
                    result = hands.process(rgb)
                    inference_ms = (time.perf_counter_ns() - inference_started) / 1_000_000
                    landmarks = result.multi_hand_landmarks or []
                    for hand in landmarks:
                        mp.solutions.drawing_utils.draw_landmarks(frame, hand, mp.solutions.hands.HAND_CONNECTIONS)
                    # MediaPipe labels assume a mirrored selfie frame; after cv2.flip they name the physical hand.
                    tracked = {h.classification[0].label: [(p.x, p.y, p.z) for p in lm.landmark]
                               for lm, h in zip(landmarks, result.multi_handedness or [])}
                    now = time.monotonic()
                    if self.calibration_requested.is_set():
                        self.calibration_requested.clear()
                        self.calibration_until = now + 10
                        self.calibration_points = []
                    calibrating = self.calibration_until > 0
                    if calibrating:
                        if 'Right' in tracked:
                            self.calibration_points.append(tracked['Right'][8][:2])
                        if now >= self.calibration_until:
                            from rei.hand_calibration import sample_bounds
                            from core.config_manager import ConfigManager
                            bounds = sample_bounds(self.calibration_points)
                            if bounds:
                                self.controller.calibration = bounds
                                self.controller.pointer = None
                                ConfigManager.set_value('hand_calibration_bounds', list(bounds))
                            self.status.emit('Kalibrasyon kaydedildi. Hazır olduğunda el kontrolünü aç.' if bounds else 'Kalibrasyon kaydedilmedi: sağ işaret parmağını daha geniş alanda hareket ettir.')
                            self.calibration_until = 0
                        else:
                            self.status.emit(f'Kalibrasyon: sağ işaret parmağını rahatça eriştiğin dört köşeye götür. {max(1,int(self.calibration_until-now))} sn')
                    gesture_started = time.perf_counter_ns()
                    events = self.controller.update(tracked, now, enabled=self.control_enabled and not calibrating)
                    gesture_ms = (time.perf_counter_ns() - gesture_started) / 1_000_000
                    input_started = time.perf_counter_ns()
                    for event in events:
                        if event.kind == "move":
                            if window_drag:
                                import ctypes
                                ctypes.windll.user32.SetCursorPos(*window_drag.screen_point(event.value))
                            else:
                                width, height = mouse.size()
                                mouse.move_to(int(event.value[0] * (width - 1)), int(event.value[1] * (height - 1)))
                        elif event.kind == "click": mouse.click()
                        elif event.kind == "double_click": mouse.double_click()
                        elif event.kind == "right_click": mouse.click(button="right")
                        elif event.kind == "down":
                            mouse.mouse_down()
                            self.mouse_held = True
                        elif event.kind == "up":
                            mouse.mouse_up()
                            self.mouse_held = False
                        elif event.kind == "scroll": mouse.scroll(event.value)
                        elif event.kind == "window_begin" and window_drag:
                            rect = window_drag.begin(event.value)
                            self.window_outline.emit(rect)
                            if rect is None:
                                self.status.emit('İmlecin altında taşınabilir pencere bulunamadı.')
                        elif event.kind == "window_move" and window_drag:
                            self.window_outline.emit(window_drag.move(event.value))
                        elif event.kind == "window_end" and window_drag:
                            window_drag.finish(event.value)
                            self.window_outline.emit(None)
                        elif event.kind == "paused":
                            self.tracking.emit("El kontrolü duraklatıldı • iki elini 1 sn yumruk yaparak devam et" if event.value else "El kontrolü etkin")
                    input_ms = (time.perf_counter_ns() - input_started) / 1_000_000
                    tracking_started = time.perf_counter_ns()
                    self.tracking.emit(("Duraklatıldı" if self.controller.paused else "Pencere taşınıyor" if window_drag and window_drag.hwnd else "El algılandı") if landmarks else "El bekleniyor")
                    display = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                    h, w, _ = display.shape
                    self.frame_ready.emit(QImage(display.data, w, h, display.strides[0], QImage.Format_RGB888).copy())
                    ui_ms = (time.perf_counter_ns() - tracking_started) / 1_000_000
                    total_ms = (time.monotonic() - started) * 1000
                    self.performance.record(
                        capture_ms=capture_ms,
                        inference_ms=inference_ms,
                        gesture_ms=gesture_ms,
                        input_ms=input_ms,
                        ui_ms=ui_ms,
                        total_ms=total_ms,
                    )
                    if self.performance.snapshot().frames % 60 == 0:
                        snapshot = self.performance.snapshot()
                        self.status.emit(
                            "El hattı: %.1f FPS • %.1f ms toplam "
                            "(kamera %.1f / model %.1f / giriş %.1f)"
                            % (snapshot.fps, snapshot.total_ms, snapshot.capture_ms,
                               snapshot.inference_ms, snapshot.input_ms)
                        )
                    self.stop_event.wait(max(0, 1 / 30 - (time.monotonic() - started)))
        except Exception as error:
            self.status.emit(str(error) or "Kamera/el kontrolü başlatılamadı")
        finally:
            if window_drag:
                window_drag.finish()
                self.window_outline.emit(None)
            if mouse is not None and self.mouse_held:
                try:
                    mouse.mouse_up()
                except Exception:
                    pass
            if capture is not None:
                capture.release()

    def begin(self):
        _LIVE_CAMERAS.add(self)
        self.finished.connect(lambda: _LIVE_CAMERAS.discard(self))
        self.start()

    def stop(self):
        self.control_enabled = False
        self.stop_event.set()
        self.wait(2500)
