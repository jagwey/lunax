"""Optional robot protocol and executable simulation. No serial import at startup.

Physical commands require a concrete host approval for every command. There is
no automatic movement on discovery, connect, reconnect, startup or timeout.
"""
from __future__ import annotations

from collections import deque
import copy
import json
import math
import queue
import re
import threading
import time
from uuid import uuid4

FACE_STATES = frozenset({"idle", "listening", "thinking", "speaking", "error", "sleeping"})
MAX_LINE = 4096


def _number(value, low, high):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise ValueError("Sonlu sayısal değer gerekli")
    if not low <= value <= high:
        raise ValueError(f"Değer {low}–{high} aralığında olmalı")
    return value


def validate_command(action, arguments, physical=False):
    expected = {"status": set(), "estop": set(), "reset": set(),
                "servo": {"channel", "angle"}, "motor": {"channel", "speed", "duration_ms"},
                "led": {"value"}, "rgb": {"r", "g", "b"}, "face": {"state"}}
    if action not in expected or set(arguments) != expected[action]:
        raise ValueError("Bilinmeyen komut veya argüman")
    result = dict(arguments)
    if action in {"servo", "motor"}:
        if type(result["channel"]) is not int or not 0 <= result["channel"] <= 3:
            raise ValueError("Kanal 0–3 olmalı")
    if action == "servo":
        _number(result["angle"], 45 if physical else 0, 135 if physical else 180)
    if action == "motor":
        _number(result["speed"], -35, 35)
        if type(result["duration_ms"]) is not int:
            raise ValueError("Motor süresi tam sayı olmalı")
        _number(result["duration_ms"], 1, 1000)
    if action == "led" and type(result["value"]) is not bool:
        raise ValueError("LED değeri true/false olmalı")
    if action == "rgb":
        for value in result.values():
            if type(value) is not int:
                raise ValueError("RGB kanalı tam sayı olmalı")
            _number(value, 0, 255)
    if action == "face" and result["state"] not in FACE_STATES:
        raise ValueError("Bilinmeyen yüz durumu")
    return result


class SimulationTransport:
    """The same command/ACK contract, with actual bounded simulation state."""
    simulated = True

    def __init__(self):
        self._lock = threading.RLock()
        self.closed = False
        self.events = deque(maxlen=100)
        self.state = {"estopped": False, "face": "idle", "led": False, "rgb": [0, 0, 0],
                      "servos": {str(i): 90 for i in range(4)}, "motors": {},
                      "sensors": {"simulated": True, "temperature_c": 22.0}}
        self._motor_until = {}

    def transact(self, message, timeout=2, prewrite=None):
        with self._lock:
            if prewrite is not None and not prewrite():
                raise ConnectionError("Robot komutu uygulanmadan iptal edildi")
            if self.closed:
                raise ConnectionError("Simülasyon kapalı")
            action, args = message["command"], message["arguments"]
            now = time.monotonic()
            for channel, deadline in list(self._motor_until.items()):
                if now >= deadline:
                    self.state["motors"][channel] = 0
                    del self._motor_until[channel]
            if self.state["estopped"] and action not in {"status", "estop", "reset"}:
                return {"id": message["id"], "ack": False, "error": "Acil durdurma etkin"}
            if action == "estop":
                self.state["estopped"] = True
                self.state["motors"] = {str(i): 0 for i in range(4)}
                self._motor_until.clear()
                self.state["face"] = "error"
            elif action == "reset":
                self.state["estopped"] = False
                self.state["face"] = "idle"
            elif action == "servo":
                self.state["servos"][str(args["channel"])] = args["angle"]
            elif action == "motor":
                channel = str(args["channel"])
                self.state["motors"][channel] = args["speed"]
                self._motor_until[channel] = now + args["duration_ms"] / 1000
            elif action == "led":
                self.state["led"] = args["value"]
            elif action == "rgb":
                self.state["rgb"] = [args[k] for k in ("r", "g", "b")]
            elif action == "face":
                self.state["face"] = args["state"]
            return {"id": message["id"], "ack": True, "state": copy.deepcopy(self.state)}

    def close(self):
        with self._lock:
            self.closed = True


class SerialTransport:
    """Line JSON, bounded receive buffers and independent emergency-stop writes."""
    simulated = False

    def __init__(self, port, serial_factory=None):
        if serial_factory is None:
            try:
                from serial import Serial
            except ImportError as error:
                raise RuntimeError("Fiziksel robot için isteğe bağlı pyserial 3.5 gerekli") from error
            serial_factory = Serial
        self._serial = serial_factory(port=port, baudrate=115200, timeout=.1, write_timeout=.3)
        self.closed = False
        self.events = deque(maxlen=100)
        self._pending = {}
        self._lock = threading.Lock()
        self._write_lock = threading.Lock()
        self._reader = threading.Thread(target=self._read, daemon=True, name="REI-Robot-Serial")
        self._reader.start()

    def _read(self):
        discarding = False
        try:
            while not self.closed:
                raw = self._serial.readline(MAX_LINE + 1)
                if not raw:
                    continue
                if discarding:
                    discarding = not raw.endswith(b"\n")
                    continue
                if len(raw) > MAX_LINE or not raw.endswith(b"\n"):
                    # A truncated/oversized frame cannot be interpreted as ACK.
                    discarding = not raw.endswith(b"\n")
                    continue
                try:
                    value = json.loads(raw)
                except (ValueError, UnicodeError):
                    continue
                if not isinstance(value, dict):
                    continue
                if "id" in value and type(value.get("ack")) is bool:
                    with self._lock:
                        pending = self._pending.get(value["id"]) if isinstance(value["id"], str) else None
                    if pending:
                        try:
                            pending.put_nowait(value)
                        except queue.Full:
                            pass
                elif value.get("event") == "sensor" and isinstance(value.get("values"), dict):
                    clean = {k: v for k, v in value["values"].items()
                             if isinstance(k, str) and re.fullmatch(r"[a-zA-Z0-9_]{1,40}", k)
                             and type(v) in (int, float, bool)
                             and (isinstance(v, bool) or abs(v) <= 1e15 and math.isfinite(v))}
                    self.events.append({"event": "sensor", "values": dict(list(clean.items())[:32])})
        except Exception:
            self.events.append({"event": "disconnected"})
        finally:
            self.closed = True
            with self._lock:
                for pending in self._pending.values():
                    try:
                        pending.put_nowait({"disconnected": True})
                    except queue.Full:
                        pass

    def transact(self, message, timeout=2, prewrite=None):
        if self.closed:
            raise ConnectionError("Seri bağlantı kapalı")
        pending = queue.Queue(maxsize=1)
        with self._lock:
            if len(self._pending) >= 8:
                raise RuntimeError("Robot komut kuyruğu dolu")
            self._pending[message["id"]] = pending
        try:
            encoded = (json.dumps(message, separators=(",", ":"), allow_nan=False) + "\n").encode()
            if len(encoded) > MAX_LINE:
                raise ValueError("Robot komutu çok büyük")
            with self._write_lock:
                if prewrite is not None and not prewrite():
                    raise ConnectionError("Robot komutu yazılmadan iptal edildi")
                written = self._serial.write(encoded)
                if written != len(encoded):
                    raise ConnectionError("Robot komutu tam yazılamadı")
            try:
                value = pending.get(timeout=max(.05, min(float(timeout), 3)))
            except queue.Empty as error:
                raise TimeoutError("Robot ACK zaman aşımı; komut tekrar edilmedi") from error
            if value.get("disconnected"):
                raise ConnectionError("Robot bağlantısı kesildi")
            return value
        finally:
            with self._lock:
                self._pending.pop(message["id"], None)

    def close(self):
        self.closed = True
        self._serial.close()
        if threading.current_thread() is not self._reader:
            self._reader.join(timeout=.4)


class RobotController:
    """Host-owned permissions. No external text or ACK grants authority."""

    def __init__(self, approve=None, serial_factory=None):
        self._approve = approve or (lambda description: False)
        self._serial_factory = serial_factory
        self._lock = threading.RLock()
        self._transport = None
        self._port = None
        self._safety_confirmed = False
        self._estopped = False
        self._safety_epoch = 0
        self._state = {}
        self._events = deque(maxlen=100)
        self._last_ack = None
        self._error = None
        self._closed = False

    @staticmethod
    def discover():
        try:
            from serial.tools.list_ports import comports
        except ImportError:
            return {"available": False, "ports": [], "message": "pyserial kurulu değil; simülasyon kullanılabilir"}
        return {"available": True, "ports": [{"port": p.device, "description": p.description[:160]}
                                                for p in list(comports())[:32]]}

    def connect_simulation(self):
        if self._closed:
            raise ConnectionError("Robot denetleyicisi kapatılıyor")
        self.disconnect()
        with self._lock:
            if self._closed:
                raise ConnectionError("Robot denetleyicisi kapatılıyor")
            self._transport = SimulationTransport()
            self._port = "simulation"
            self._estopped = False
            self._safety_epoch += 1
            self._state = {}
            self._error = None
        return self.command("status")

    def connect_serial(self, port, safety_confirmed=False):
        if self._closed:
            raise ConnectionError("Robot denetleyicisi kapatılıyor")
        if not isinstance(port, str) or not re.fullmatch(r"COM[1-9][0-9]{0,3}|/dev/(?:tty|cu)[A-Za-z0-9._-]{1,80}", port):
            raise ValueError("Geçerli seri port gerekli")
        if self._approve(f"Robot seri bağlantısı: {port}, 115200 baud. Bağlanma kartı sıfırlayabilir; hareket gönderilmez.") is not True:
            raise PermissionError("Robot bağlantısı onaylanmadı")
        if self._closed:
            raise ConnectionError("Robot bağlantısı onay beklerken iptal edildi")
        self.disconnect()
        transport = SerialTransport(port, self._serial_factory)
        with self._lock:
            if self._closed:
                transport.close()
                raise ConnectionError("Robot bağlantısı açılırken iptal edildi")
            self._transport, self._port = transport, port
            self._safety_confirmed = safety_confirmed is True
            self._estopped = False
            self._safety_epoch += 1
            self._state = {}
            self._error = None
        # This is observation only, never a reset/replay of a prior movement.
        try:
            return self.command("status")
        except Exception:
            self.disconnect()
            raise

    def command(self, action, *, cancelled=None, **arguments):
        with self._lock:
            if cancelled is not None and cancelled():
                raise ConnectionError("Robot görevi iptal edildi")
            transport, port = self._transport, self._port
            initial_epoch = self._safety_epoch
            if self._closed and action != "estop":
                raise ConnectionError("Robot denetleyicisi kapatılıyor")
            if transport is None or transport.closed:
                raise ConnectionError("Önce robot simülasyonuna veya seri cihaza bağlan")
            physical = not transport.simulated
            args = validate_command(action, arguments, physical)
            if self._estopped and action not in {"estop", "status", "reset"}:
                raise PermissionError("Acil durdurma etkin; önce açıkça sıfırla")
            if physical and action in {"servo", "motor"} and not self._safety_confirmed:
                raise PermissionError("Hareket için fiziksel acil durdurma ve mekanik sınırlar doğrulanmalı")
        if physical and action not in {"status", "estop"}:
            description = f"Robot {port}: {action}\n" + json.dumps(args, ensure_ascii=False, sort_keys=True)
            if self._approve(description) is not True:
                raise PermissionError("Hedefe özel robot komutu onaylanmadı")
        with self._lock:
            if cancelled is not None and cancelled():
                raise ConnectionError("Robot görevi onay beklerken iptal edildi")
            if transport is not self._transport or transport.closed:
                raise ConnectionError("Robot bağlantısı değişti; komut gönderilmedi")
            if initial_epoch != self._safety_epoch or self._closed and action != "estop":
                raise ConnectionError("Robot komutu beklerken iptal edildi")
            if self._estopped and action not in {"estop", "status", "reset"}:
                raise PermissionError("Komut beklerken acil durdurma etkinleşti")
            if action == "estop":
                self._estopped = True
                self._safety_epoch += 1
            epoch = self._safety_epoch
            message = {"id": uuid4().hex, "command": action, "arguments": args}
        try:
            def still_authorized():
                with self._lock:
                    return (self._transport is transport and epoch == self._safety_epoch
                            and (not self._closed or action == "estop")
                            and (cancelled is None or not cancelled()))
            ack = transport.transact(message, timeout=.3 if action == "estop" else 2,
                                     prewrite=still_authorized)
            if ack.get("id") != message["id"] or ack.get("ack") is not True:
                raise RuntimeError("Robot komutu doğrulanmadı / ACK reddedildi")
            with self._lock:
                # Late ACK from a disconnected device must not overwrite a new device.
                if self._transport is not transport:
                    raise ConnectionError("Robot ACK gelmeden bağlantı değişti")
                if epoch != self._safety_epoch:
                    raise ConnectionError("Komut sürerken acil durdurma değişti; eski ACK uygulanmadı")
                self._last_ack = message["id"]
                state = ack.get("state")
                if isinstance(state, dict):
                    self._state = copy.deepcopy(state)
                    if state.get("estopped") is True:
                        self._estopped = True
                if action == "reset":
                    self._estopped = isinstance(state, dict) and state.get("estopped") is True
                self._error = None
                self._events.append({"id": message["id"], "command": action, "ack": True,
                                     "simulated": transport.simulated})
            return {"id": message["id"], "ack": True, "simulated": transport.simulated,
                    "state": copy.deepcopy(self._state)}
        except Exception as error:
            with self._lock:
                self._error = type(error).__name__
                self._events.append({"id": message["id"], "command": action, "ack": False,
                                     "error": type(error).__name__})
            raise

    def emergency_stop(self):
        self.latch_stop()
        with self._lock:
            transport = self._transport
        if transport is None:
            return {"ack": False, "connected": False, "estopped": True}
        return self.command("estop")

    def latch_stop(self):
        """Immediate local gate; no I/O, cancels approvals already in progress."""
        with self._lock:
            self._estopped = True
            self._safety_epoch += 1

    def snapshot(self):
        with self._lock:
            transport = self._transport
            events = list(transport.events) if transport else []
            sensors = {}
            for event in events:
                if event.get("event") == "sensor":
                    sensors.update(event["values"])
            state = copy.deepcopy(self._state)
            if sensors:
                state["sensors"] = sensors
            return {"connected": bool(transport and not transport.closed),
                    "simulated": bool(transport and transport.simulated), "port": self._port,
                    "estopped": self._estopped, "safety_confirmed": self._safety_confirmed,
                    "state": state, "last_ack": self._last_ack, "error": self._error,
                    "events": copy.deepcopy(list(self._events))}

    def events(self):
        return self.snapshot()["events"]

    def disconnect(self):
        with self._lock:
            self._safety_epoch += 1
            transport = self._transport
            self._transport = None
            self._port = None
            self._safety_confirmed = False
            self._state = {}
        if transport:
            try:
                transport.transact({"id": uuid4().hex, "command": "estop", "arguments": {}}, timeout=.3)
            except Exception:
                pass
            transport.close()

    def cancel_pending(self):
        """Nonblocking shutdown gate, including approvals already in flight."""
        with self._lock:
            self._closed = True
            self._safety_epoch += 1

    def close(self):
        self.cancel_pending()
        self.disconnect()


class RobotGraphAdapter:
    """Bounded graph execution against the exact controller used by Robot Studio.

    Payload: {"action": "servo", "arguments": {"channel": 0, "angle": 45}}.
    Explicit connect_simulation/disconnect are also supported; physical connect
    remains in Robot Studio. Graph approval never replaces controller approval.
    """
    retry_safe = False

    def __init__(self, controller):
        self.controller = controller
        self._lock = threading.RLock()
        self._pool = None
        self._jobs = {}
        self._closed = False
        self._stop_running = threading.Lock()

    def permission(self, payload):
        if payload.get("action") == "connect_simulation":
            return "MONITOR"
        return "MONITOR" if self.controller.snapshot()["simulated"] else "ASK"

    def start(self, payload, timeout):
        if not isinstance(payload, dict) or set(payload) - {"action", "arguments"}:
            raise ValueError("Robot graf girdisi geçersiz")
        action = payload.get("action")
        args = payload.get("arguments", {})
        if not isinstance(args, dict):
            raise ValueError("Robot argümanları nesne olmalı")
        if action in {"connect_simulation", "disconnect"}:
            if args:
                raise ValueError("Bağlantı işlemi argüman almaz")
        else:
            validate_command(action, args, physical=not self.controller.snapshot()["simulated"])
        if isinstance(timeout, bool) or not isinstance(timeout, (int, float)) or not math.isfinite(timeout) or not .05 <= timeout <= 3600:
            raise ValueError("Robot görev süresi geçersiz")
        from concurrent.futures import ThreadPoolExecutor
        with self._lock:
            if self._closed:
                raise ConnectionError("Robot graf adaptörü kapatıldı")
            if sum(not job["future"].done() for job in self._jobs.values()) >= 8:
                raise ValueError("Robot görev kuyruğu dolu")
            for key in [key for key, job in self._jobs.items() if job["future"].done()][:-40]:
                self._jobs.pop(key, None)
            if self._pool is None:
                self._pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="REI-RobotGraph")
            identity = uuid4().hex
            job = {"cancelled": False, "timed_out": False, "deadline": time.monotonic() + timeout}
            job["future"] = self._pool.submit(self._perform, action, copy.deepcopy(args), job)
            self._jobs[identity] = job
            timer = threading.Timer(timeout, self._expire, args=(identity,))
            timer.daemon = True
            job["timer"] = timer
            job["future"].add_done_callback(lambda _future: timer.cancel())
            timer.start()
            return identity

    def _perform(self, action, args, job):
        if job["cancelled"] or job["timed_out"] or time.monotonic() >= job["deadline"]:
            raise TimeoutError("Robot görevi başlamadan iptal edildi")
        if action == "connect_simulation":
            result = self.controller.connect_simulation()
        elif action == "disconnect":
            self.controller.disconnect()
            result = {"ack": False, "verified": not self.controller.snapshot()["connected"]}
        else:
            result = self.controller.command(action, cancelled=lambda: job["cancelled"] or job["timed_out"], **args)
        return {"result": result, "finished": time.monotonic()}

    def _expire(self, identity):
        with self._lock:
            job = self._jobs.get(identity)
            if not job or job["future"].done():
                return
            job["timed_out"] = True
            job["future"].cancel()
        self._request_stop()

    def _request_stop(self):
        self.controller.latch_stop()
        if not self._stop_running.acquire(blocking=False):
            return
        def stop():
            try:
                self.controller.emergency_stop()
            except Exception:
                pass  # A missing ACK never becomes a verified graph result.
            finally:
                self._stop_running.release()
        threading.Thread(target=stop, daemon=True, name="REI-RobotGraph-ESTOP").start()

    def status(self, identity):
        with self._lock:
            job = self._jobs[identity]
            future = job["future"]
            if job["cancelled"] or job["timed_out"] or future.cancelled():
                return {"state": "timed_out" if job["timed_out"] else "cancelled", "verified": False, "usage_tokens": 0}
            if not future.done():
                return {"state": "running", "verified": False}
            try:
                completed = future.result()
                if completed["finished"] > job["deadline"]:
                    job["timed_out"] = True
                    self._request_stop()
                    return {"state": "timed_out", "verified": False, "usage_tokens": 0}
                result = completed["result"]
                return {"state": "completed", "verified": result.get("ack") is True or result.get("verified") is True,
                        "usage_tokens": 0}
            except Exception as error:
                return {"state": "failed", "verified": False, "usage_tokens": 0, "error": type(error).__name__}

    def cancel(self, identity):
        with self._lock:
            job = self._jobs[identity]
            if job["future"].done():
                return False
            job["cancelled"] = True
            job["timer"].cancel()
            job["future"].cancel()
        self._request_stop()
        return True

    def close(self):
        with self._lock:
            self._closed = True
            for job in self._jobs.values():
                job["timer"].cancel()
                if not job["future"].done():
                    job["cancelled"] = True
                    job["future"].cancel()
            pool = self._pool
        self._request_stop()
        if pool:
            pool.shutdown(wait=False, cancel_futures=True)
