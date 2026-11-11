"""Explicitly started local camera worker. Frames are never saved or uploaded."""
import sys
import threading
import time
from pathlib import Path
from collections import deque
from rei.hand_filters import LatestFrame
from PySide6.QtCore import QThread, Signal, Slot
from PySide6.QtGui import QImage
from rei.hands import HandController

_LIVE_CAMERAS = set()


class HandCamera(QThread):
    frame_ready = Signal(object)
    metrics = Signal(object)
    _frame_available = Signal()
    status = Signal(str)
    tracking = Signal(str)
    window_outline = Signal(object)
    presence = Signal(object)

    def __init__(self, camera_index=0):
        super().__init__()
        self.camera_index = camera_index
        self.frames = LatestFrame()
        self._frame_available.connect(self._deliver_frame)
        self._profile_requests = LatestFrame()
        self._status_text = None
        self._tracking_text = None
        self.stop_event = threading.Event()
        self.control_enabled = False
        self.controller = HandController()
        self.mouse_held = False
        self.calibration_requested = threading.Event()
        self.calibration_until = 0
        self.calibration_points = deque(maxlen=600)
        # Face/eye and body (arms, torso) reading plus focus mode; each runs only while switched on.
        self.face_enabled = False
        self.body_enabled = False
        self.focus_enabled = False
        from rei.presence import FocusTracker
        self.focus = FocusTracker()
        from core.config_manager import ConfigManager
        from rei.hand_calibration import validate_bounds
        bounds = validate_bounds(ConfigManager.get("hand_calibration_bounds", None))
        if bounds:
            self.controller.calibration = bounds

    @Slot()
    def _deliver_frame(self):
        frame = self.frames.take()
        if frame is not None and not self.stop_event.is_set():
            self.frame_ready.emit(frame)

    def set_profile(self, name, dominant_hand="Right"):
        if name not in ("balanced", "precision", "responsive") or dominant_hand not in ("Right", "Left"):
            raise ValueError("Invalid hand profile")
        self._profile_requests.publish((name, dominant_hand))

    def _publish_status(self, text):
        if text != self._status_text:
            self._status_text = text
            self.status.emit(text)

    def _publish_tracking(self, text):
        if text != self._tracking_text:
            self._tracking_text = text
            self.tracking.emit(text)

    def run(self):
        capture = None
        mouse = None
        window_drag = None
        try:
            import cv2
            import mediapipe as mp
            import pyautogui
            mouse = pyautogui
            mouse.FAILSAFE = True
            mouse.PAUSE = 0
            if sys.platform == 'win32':
                from rei.window_drag import WindowsWindowDrag
                window_drag = WindowsWindowDrag()
            for relative in ("modules/hand_landmark/hand_landmark_full.tflite", "modules/palm_detection/palm_detection_full.tflite"):
                if not (Path(mp.__file__).parent / relative).is_file():
                    raise RuntimeError("El takip modeli pakette eksik. REI kurulumunu yeniden indir; otomatik model indirilmedi.")
            capture = cv2.VideoCapture(self.camera_index, cv2.CAP_DSHOW if sys.platform == "win32" else cv2.CAP_ANY)
            capture.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
            capture.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)
            capture.set(cv2.CAP_PROP_BUFFERSIZE, 1)  # backend may ignore; mailbox still bounds GUI backlog
            timings = deque(maxlen=120)
            timestamps = deque(maxlen=120)
            metrics_at = 0.0
            if not capture.isOpened():
                raise RuntimeError("Kamera açılamadı. Windows kamera iznini ve kamera seçimini kontrol et.")
            self._publish_status("Kamera açık • görüntü yalnızca bu bilgisayarda işleniyor")
            with mp.solutions.hands.Hands(max_num_hands=2, model_complexity=1,
                    min_detection_confidence=.65, min_tracking_confidence=.65) as hands:
                face_mesh = pose = None
                presence_at = 0.0
                presence_text = None
                while not self.stop_event.is_set():
                    started = time.monotonic()
                    if sys.platform == "win32":
                        import ctypes
                        if ctypes.windll.user32.GetAsyncKeyState(0x77) & 0x8000:  # F8 emergency stop
                            self._publish_status("F8 ile kamera ve el kontrolü durduruldu")
                            break
                    ok, frame = capture.read()
                    if not ok:
                        raise RuntimeError("Kameradan görüntü alınamadı")
                    frame = cv2.flip(frame, 1)
                    rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                    result = hands.process(rgb)
                    landmarks = result.multi_hand_landmarks or []
                    for hand in landmarks:
                        mp.solutions.drawing_utils.draw_landmarks(frame, hand, mp.solutions.hands.HAND_CONNECTIONS)
                    face_mesh, pose, presence_at, presence_text = self._read_presence(
                        mp, rgb, frame, face_mesh, pose, presence_at, presence_text)
                    # MediaPipe labels assume a mirrored selfie frame; after cv2.flip they name the physical hand.
                    tracked = {h.classification[0].label: [(p.x, p.y, p.z) for p in lm.landmark]
                               for lm, h in zip(landmarks, result.multi_handedness or [])}
                    confidence = {h.classification[0].label: h.classification[0].score
                                  for h in result.multi_handedness or []}
                    now = time.monotonic()
                    profile = self._profile_requests.take()
                    profile_events = []
                    if profile is not None:
                        profile_events = self.controller.set_profile(profile[0])
                        self.controller.dominant_hand = profile[1]
                    if self.calibration_requested.is_set():
                        self.calibration_requested.clear()
                        self.calibration_until = now + 10
                        self.calibration_points = deque(maxlen=600)
                    calibrating = self.calibration_until > 0
                    if calibrating:
                        if self.controller.dominant_hand in tracked:
                            self.calibration_points.append(tracked[self.controller.dominant_hand][8][:2])
                        if now >= self.calibration_until:
                            from rei.hand_calibration import sample_bounds
                            from core.config_manager import ConfigManager
                            bounds = sample_bounds(self.calibration_points)
                            if bounds:
                                self.controller.calibration = bounds
                                self.controller.pointer = None
                                ConfigManager.set_value('hand_calibration_bounds', list(bounds))
                            self._publish_status('Kalibrasyon kaydedildi. Hazır olduğunda el kontrolünü aç.' if bounds else 'Kalibrasyon kaydedilmedi: sağ işaret parmağını daha geniş alanda hareket ettir.')
                            self.calibration_until = 0
                        else:
                            self._publish_status(f'Kalibrasyon: sağ işaret parmağını rahatça eriştiğin dört köşeye götür. {max(1,int(self.calibration_until-now))} sn')
                    events = profile_events + self.controller.update(tracked, now, enabled=self.control_enabled and not calibrating, confidences=confidence)
                    for event in events:
                        if event.kind == "move":
                            if window_drag:
                                import ctypes
                                ctypes.windll.user32.SetCursorPos(*window_drag.screen_point(event.value))
                            else:
                                width, height = mouse.size()
                                mouse.moveTo(int(event.value[0] * (width - 1)), int(event.value[1] * (height - 1)))
                        elif event.kind == "click": mouse.click()
                        elif event.kind == "double_click": mouse.doubleClick()
                        elif event.kind == "right_click": mouse.click(button="right")
                        elif event.kind == "down":
                            mouse.mouseDown()
                            self.mouse_held = True
                        elif event.kind == "up":
                            mouse.mouseUp()
                            self.mouse_held = False
                        elif event.kind == "scroll": mouse.scroll(event.value)
                        elif event.kind == "window_begin" and window_drag:
                            rect = window_drag.begin(event.value)
                            self.window_outline.emit(rect)
                            if rect is None:
                                self._publish_status('İmlecin altında taşınabilir pencere bulunamadı.')
                        elif event.kind == "window_move" and window_drag:
                            self.window_outline.emit(window_drag.move(event.value))
                        elif event.kind == "window_end" and window_drag:
                            window_drag.finish(event.value)
                            self.window_outline.emit(None)
                        elif event.kind == "paused":
                            self._publish_tracking("El kontrolü duraklatıldı • iki elini 1 sn yumruk yaparak devam et" if event.value else "El kontrolü etkin")
                    self._publish_tracking(("Duraklatıldı" if self.controller.paused else "Pencere taşınıyor" if window_drag and window_drag.hwnd else "El algılandı") if landmarks else "El bekleniyor")
                    display = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                    h, w, _ = display.shape
                    image = QImage(display.data, w, h, display.strides[0], QImage.Format_RGB888).copy()
                    if self.frames.publish(image):
                        self._frame_available.emit()
                    finished = time.monotonic()
                    timings.append((finished - started) * 1000)
                    timestamps.append(finished)
                    if finished - metrics_at >= .5:
                        metrics_at = finished
                        ordered = sorted(timings)
                        fps = ((len(timestamps)-1)/(timestamps[-1]-timestamps[0])) if len(timestamps)>1 and timestamps[-1]>timestamps[0] else 0.
                        self.metrics.emit({"fps": fps, "processing_ms": timings[-1],
                            "processing_p95_ms": ordered[min(len(ordered)-1, int(.95*len(ordered)))],
                            "latency_source": "capture_read_to_frame_publish; excludes sensor/display latency",
                            "ui_frames_replaced": self.frames.replaced, "hands": len(tracked),
                            "gesture": self.controller.left, "paused": self.controller.paused,
                            "profile": self.controller.profile, "handedness_scores": confidence,
                            "source": "local_mediapipe_legacy", "tracking_timeout_seconds": .5,
                            "combo_dropout_grace_seconds": self.controller.lost_grace})
                    self.stop_event.wait(max(0, 1 / 30 - (time.monotonic() - started)))
        except Exception as error:
            self._publish_status(str(error) or "Kamera/el kontrolü başlatılamadı")
        finally:
            for model in (getattr(self, "_face_mesh", None), getattr(self, "_pose", None)):
                if model is not None:
                    try:
                        model.close()
                    except Exception:
                        pass
            self._face_mesh = self._pose = None
            if window_drag:
                try:
                    window_drag.finish()
                except Exception:
                    pass
                self.window_outline.emit(None)
            if mouse is not None and self.mouse_held:
                try:
                    mouse.FAILSAFE = False
                    mouse.mouseUp()
                except Exception:
                    pass
                finally:
                    mouse.FAILSAFE = True
            self.mouse_held = False
            self.controller.reset()
            self.frames.take()
            if capture is not None:
                try:
                    capture.release()
                except Exception:
                    pass

    _FACE_MODELS = ("modules/face_detection/face_detection_short_range.tflite",
                    "modules/face_landmark/face_landmark_with_attention.tflite")
    _POSE_MODELS = ("modules/pose_detection/pose_detection.tflite",
                    "modules/pose_landmark/pose_landmark_full.tflite")

    def _read_presence(self, mp, rgb, frame, face_mesh, pose, presence_at, presence_text):
        """Run face/pose models only while enabled; draw them and publish a throttled summary."""
        from rei.presence import read_face, read_body, describe, STATE_TEXT
        want_face = self.face_enabled or self.focus_enabled
        want_body = self.body_enabled or self.focus_enabled
        root = Path(mp.__file__).parent
        if want_face and face_mesh is None:
            if all((root / r).is_file() for r in self._FACE_MODELS):
                face_mesh = self._face_mesh = mp.solutions.face_mesh.FaceMesh(
                    max_num_faces=1, refine_landmarks=True, min_detection_confidence=.6, min_tracking_confidence=.6)
            else:
                self._publish_status("Yüz takip modeli pakette eksik; yüz/göz takibi açılamadı.")
                self.face_enabled = self.focus_enabled = False
        elif not want_face and face_mesh is not None:
            face_mesh.close(); face_mesh = self._face_mesh = None
        if want_body and pose is None:
            if all((root / r).is_file() for r in self._POSE_MODELS):
                pose = self._pose = mp.solutions.pose.Pose(model_complexity=1, min_detection_confidence=.6,
                                                           min_tracking_confidence=.6)
            else:
                self._publish_status("Vücut takip modeli pakette eksik; kol/gövde takibi açılamadı.")
                self.body_enabled = False
        elif not want_body and pose is not None:
            pose.close(); pose = self._pose = None
        face = body = None
        draw = mp.solutions.drawing_utils
        thin = draw.DrawingSpec(color=(220, 220, 220), thickness=1, circle_radius=1)
        if face_mesh is not None:
            found = face_mesh.process(rgb).multi_face_landmarks or []
            if found:
                points = [(p.x, p.y, p.z) for p in found[0].landmark]
                face = read_face(points)
                if self.face_enabled:
                    draw.draw_landmarks(frame, found[0], mp.solutions.face_mesh.FACEMESH_CONTOURS, None, thin)
                    draw.draw_landmarks(frame, found[0], mp.solutions.face_mesh.FACEMESH_IRISES, None, thin)
        if pose is not None:
            found = pose.process(rgb).pose_landmarks
            if found:
                body = read_body([(p.x, p.y, p.z) for p in found.landmark], [p.visibility for p in found.landmark])
                if self.body_enabled:
                    draw.draw_landmarks(frame, found, mp.solutions.pose.POSE_CONNECTIONS, thin, thin)
        now = time.monotonic()
        alert = None
        if self.focus_enabled:
            state, alert = self.focus.update(face, body, now)
        elif self.focus.started is not None:
            self.focus.reset()
        if not (want_face or want_body):
            if presence_text is not None:
                self.presence.emit(None)
            return face_mesh, pose, presence_at, None
        lines = describe(face if want_face else None, body)
        if not want_face:
            lines = lines[1:] or ["Gövde: görünmüyor"]
        elif want_body and body is None:
            lines.append("Gövde: görünmüyor")
        text = chr(10).join(lines)
        if alert or text != presence_text or now - presence_at >= 1:
            payload = {"lines": lines, "alert": alert}
            if self.focus_enabled:
                payload["focus"] = dict(self.focus.summary(), label=STATE_TEXT[self.focus.state])
            self.presence.emit(payload)
            presence_at = now
        return face_mesh, pose, presence_at, text

    def begin(self):
        _LIVE_CAMERAS.add(self)
        self.finished.connect(lambda: _LIVE_CAMERAS.discard(self))
        self.start()

    def request_stop(self):
        self.control_enabled = False
        self.stop_event.set()

    def stop(self):
        self.request_stop()
        # GUI callers should use request_stop and observe finished; never block rendering.
        if QThread.currentThread() is not self.thread():
            self.wait(2500)
