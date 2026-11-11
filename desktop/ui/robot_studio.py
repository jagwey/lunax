"""Robot Studio over the real protocol controller; simulation is clearly marked."""
import json
import math
import queue
import threading
import time

from PySide6.QtCore import QThread, QTimer, Signal, Qt, QRectF
from PySide6.QtGui import QColor, QPainter, QPen
from PySide6.QtWidgets import (QWidget, QVBoxLayout, QHBoxLayout, QLabel, QPushButton,
    QComboBox, QSpinBox, QCheckBox, QPlainTextEdit, QGridLayout, QApplication)

from rei.robot import FACE_STATES, RobotController

_LIVE_ROBOT_WORKERS = set()


class RobotWorker(QThread):
    updated = Signal(object)
    failed = Signal(str)

    def __init__(self, controller):
        super().__init__()
        self.controller = controller
        self.queue = queue.Queue(maxsize=12)
        self._stopping = threading.Event()
        self._emergency_running = threading.Lock()

    def post(self, operation, *args, **kwargs):
        if self._stopping.is_set():
            return False
        if operation not in {"connect_simulation", "connect_serial", "disconnect", "command", "discover"}:
            return False
        try:
            self.queue.put_nowait((operation, args, kwargs))
            return True
        except queue.Full:
            return False

    def run(self):
        try:
            while not self._stopping.is_set():
                try:
                    operation, args, kwargs = self.queue.get(timeout=.1)
                except queue.Empty:
                    continue
                try:
                    result = getattr(self.controller, operation)(*args, **kwargs)
                    self.updated.emit({"operation": operation, "result": result,
                                       "snapshot": self.controller.snapshot()})
                except Exception as error:
                    self.failed.emit(str(error)[:500])
                    self.updated.emit({"snapshot": self.controller.snapshot(), "failed": True})
                finally:
                    self.queue.task_done()
        finally:
            self.controller.close()

    def emergency_stop(self):
        # Clear commands waiting behind a slow ACK/approval. A separate bounded
        # stop thread can write ESTOP without waiting for the regular worker.
        while True:
            try:
                self.queue.get_nowait()
                self.queue.task_done()
            except queue.Empty:
                break
        if not self._emergency_running.acquire(blocking=False):
            return
        def stop():
            try:
                self.controller.emergency_stop()
            except Exception:
                self.failed.emit("Acil durdurma ACK alınamadı; fiziksel durdurmayı kullan.")
            finally:
                self.updated.emit({"snapshot": self.controller.snapshot()})
                self._emergency_running.release()
        threading.Thread(target=stop, daemon=True, name="REI-Robot-ESTOP").start()

    def shutdown(self):
        self._stopping.set()
        self.controller.cancel_pending()
        self.emergency_stop()


class RobotFace(QWidget):
    def __init__(self, parent=None):
        super().__init__(parent)
        self.state = "idle"
        self.setMinimumSize(260, 150)
        self._started = time.monotonic()
        self.timer = QTimer(self)
        self.timer.timeout.connect(self.update)
        self.timer.start(70)

    def paintEvent(self, event):
        painter = QPainter(self)
        painter.setRenderHint(QPainter.Antialiasing)
        color = QColor("#fca5a5" if self.state == "error" else "#f4f4f5")
        painter.setPen(QPen(color, 4))
        painter.setBrush(QColor("#0a0a0a"))
        w, h = self.width(), self.height()
        painter.drawRoundedRect(QRectF(8, 8, w-16, h-16), 20, 20)
        pulse = math.sin((time.monotonic()-self._started)*5)
        eye_height = 5 if self.state == "sleeping" else 24 + (pulse*4 if self.state == "listening" else 0)
        painter.setBrush(color)
        offset = pulse*8 if self.state == "thinking" else 0
        for x in (.32, .68):
            painter.drawRoundedRect(QRectF(w*x-15+offset, h*.38, 30, eye_height), 6, 6)
        mouth_height = 10 + (pulse+1)*8 if self.state == "speaking" else 4
        painter.drawRoundedRect(QRectF(w*.4, h*.7, w*.2, mouth_height), 3, 3)

    def hideEvent(self, event):
        self.timer.stop()
        super().hideEvent(event)

    def showEvent(self, event):
        self.timer.start(70)
        super().showEvent(event)

    def keyPressEvent(self, event):
        if event.key() == Qt.Key_Escape:
            self.close()
        else:
            super().keyPressEvent(event)


class RobotStudio(QWidget):
    def __init__(self, approve=None, parent=None):
        super().__init__(parent)
        self.controller = RobotController(approve=approve)
        self.worker = RobotWorker(self.controller)
        _LIVE_ROBOT_WORKERS.add(self.worker)
        self.worker.finished.connect(lambda worker=self.worker: _LIVE_ROBOT_WORKERS.discard(worker))
        self.worker.updated.connect(self._updated)
        self.worker.failed.connect(self._failed)
        self._closed = False
        self._poll_pending = False
        self._connected = False
        self._last_error = None
        self.face_display = None
        layout = QVBoxLayout(self)
        notice = QLabel("Robot bağlantısı başlangıçta kapalıdır. Simülasyon fiziksel donanım testi değildir.")
        notice.setWordWrap(True)
        layout.addWidget(notice)
        row = QHBoxLayout()
        self._button(row, "Simülasyonu bağla", lambda: self._post("connect_simulation"))
        self._button(row, "Portları bul", lambda: self._post("discover"))
        self.ports = QComboBox()
        self.ports.setMinimumWidth(160)
        row.addWidget(self.ports)
        self._button(row, "Seri bağlan", self._connect_serial)
        self._button(row, "Bağlantıyı kes", lambda: self._post("disconnect"))
        layout.addLayout(row)
        row = QHBoxLayout()
        self.screens = QComboBox()
        for index, screen in enumerate(QApplication.screens()):
            self.screens.addItem(f"Ekran {index + 1}: {screen.name()}", index)
        row.addWidget(self.screens)
        self._button(row, "Seçili ekranda robot yüzü", self._open_face_display)
        self._button(row, "Yüz ekranını kapat", self._close_face_display)
        layout.addLayout(row)
        self.safety = QCheckBox("Fiziksel durdurma devresi ve mekanik sınırlar cihazda doğrulandı")
        layout.addWidget(self.safety)
        self.status = QLabel("Bağlantı yok")
        layout.addWidget(self.status)
        row = QHBoxLayout()
        self.face = RobotFace()
        row.addWidget(self.face, 1)
        controls = QGridLayout()
        self.servo = self._spin(0, 180, 45)
        self.channel = self._spin(0, 3, 0)
        controls.addWidget(QLabel("Kanal"), 0, 0)
        controls.addWidget(self.channel, 0, 1)
        controls.addWidget(QLabel("Servo açısı"), 1, 0)
        controls.addWidget(self.servo, 1, 1)
        button = QPushButton("Servoyu uygula")
        button.clicked.connect(lambda: self._command("servo", channel=self.channel.value(), angle=self.servo.value()))
        controls.addWidget(button, 1, 2)
        self.motor = self._spin(-35, 35, 0)
        self.duration = self._spin(1, 1000, 250)
        controls.addWidget(QLabel("Motor % / ms"), 2, 0)
        controls.addWidget(self.motor, 2, 1)
        controls.addWidget(self.duration, 2, 2)
        button = QPushButton("Süreli motor komutu")
        button.clicked.connect(lambda: self._command("motor", channel=self.channel.value(), speed=self.motor.value(), duration_ms=self.duration.value()))
        controls.addWidget(button, 3, 1, 1, 2)
        self.led = QCheckBox("LED")
        self.led.clicked.connect(lambda value: self._command("led", value=value))
        controls.addWidget(self.led, 4, 0)
        self.rgb = [self._spin(0, 255, 0) for _ in range(3)]
        for index, spin in enumerate(self.rgb):
            controls.addWidget(spin, 5, index)
        button = QPushButton("RGB uygula")
        button.clicked.connect(lambda: self._command("rgb", **dict(zip(("r", "g", "b"), [s.value() for s in self.rgb]))))
        controls.addWidget(button, 6, 1, 1, 2)
        self.face_choice = QComboBox()
        self.face_choice.addItems(sorted(FACE_STATES))
        controls.addWidget(self.face_choice, 7, 0, 1, 2)
        button = QPushButton("Yüz durumu")
        button.clicked.connect(lambda: self._command("face", state=self.face_choice.currentText()))
        controls.addWidget(button, 7, 2)
        row.addLayout(controls, 2)
        layout.addLayout(row)
        row = QHBoxLayout()
        self._button(row, "ACİL DURDUR", self.emergency_stop)
        self._button(row, "Durdurmayı sıfırla", lambda: self._command("reset"))
        layout.addLayout(row)
        self.details = QPlainTextEdit()
        self.details.setReadOnly(True)
        self.details.setMaximumBlockCount(300)
        layout.addWidget(self.details, 1)
        self.worker.start()
        self.poll = QTimer(self)
        self.poll.setInterval(700)
        self.poll.timeout.connect(self._refresh)
        self.poll.start()

    @staticmethod
    def _spin(low, high, value):
        spin = QSpinBox()
        spin.setRange(low, high)
        spin.setValue(value)
        return spin

    @staticmethod
    def _button(layout, text, callback):
        button = QPushButton(text)
        button.clicked.connect(callback)
        layout.addWidget(button)
        return button

    def _post(self, operation, *args, **kwargs):
        if not self.worker.post(operation, *args, **kwargs):
            self.status.setText("Robot kuyruğu dolu veya kapatılıyor")
            return False
        return True

    def _command(self, action, **kwargs):
        return self._post("command", action, **kwargs)

    def _connect_serial(self):
        port = self.ports.currentData()
        if not port:
            self.status.setText("Önce portları bul ve bir port seç")
            return
        self._post("connect_serial", port, safety_confirmed=self.safety.isChecked())

    def _open_face_display(self):
        screens = QApplication.screens()
        index = self.screens.currentData()
        if index is None or index >= len(screens):
            self.status.setText("Ekran artık bağlı değil")
            return
        self._close_face_display()
        self.face_display = RobotFace()
        self.face_display.setWindowTitle("REI Robot Face — Esc ile kapat")
        self.face_display.state = self.face.state
        self.face_display.setGeometry(screens[index].geometry())
        self.face_display.showFullScreen()

    def _close_face_display(self):
        if self.face_display is not None:
            self.face_display.close()
            self.face_display.deleteLater()
            self.face_display = None

    def _refresh(self):
        if self._connected and not self._poll_pending and not self._closed:
            self._poll_pending = self._command("status")

    def _updated(self, value):
        if self._closed:
            return
        if value.get("operation") == "discover":
            self.ports.clear()
            for item in value["result"]["ports"]:
                self.ports.addItem(item["port"] + " · " + item["description"], item["port"])
            if not value["result"]["available"]:
                self.status.setText(value["result"]["message"])
        snapshot = value["snapshot"]
        self._connected = snapshot["connected"]
        self._poll_pending = False
        result = value.get("result")
        if isinstance(result, dict) and result.get("ack") is True:
            self._last_error = None
        mode = "SİMÜLASYON" if snapshot["simulated"] else "FİZİKSEL — " + str(snapshot["port"])
        if self._connected:
            self.status.setText(mode + (" · ACİL DURDURMA" if snapshot["estopped"] else " · Bağlı · ACK doğrulandı"))
            self.servo.setRange(0 if snapshot["simulated"] else 45, 180 if snapshot["simulated"] else 135)
        elif value.get("operation") != "discover":
            self.status.setText("Bağlantı yok")
        if self._last_error:
            self.status.setText(self._last_error)
        state = snapshot["state"]
        self.face.state = "error" if snapshot["estopped"] else state.get("face", "idle")
        if self.face_display is not None:
            self.face_display.state = self.face.state
        self.details.setPlainText(json.dumps(snapshot, indent=2, ensure_ascii=False)[-20000:])

    def _failed(self, message):
        if not self._closed:
            self._poll_pending = False
            self._last_error = message
            self.status.setText(message)

    def emergency_stop(self):
        self.worker.emergency_stop()
        self.status.setText("Acil durdurma istendi; donanımda fiziksel durdurmayı da kullan")

    def shutdown(self):
        if self._closed:
            return
        self._closed = True
        self.poll.stop()
        self.face.timer.stop()
        self._close_face_display()
        self.worker.shutdown()

    def closeEvent(self, event):
        self.shutdown()
        super().closeEvent(event)
