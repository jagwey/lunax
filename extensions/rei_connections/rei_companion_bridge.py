"""Local USB bridge; optional pinned TLS LAN server lives in rei_wireless."""
from collections import deque
import hashlib
import hmac
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import inspect
import re
import secrets
import threading
import time
from urllib.parse import parse_qs, urlparse

import rei_connections_core as core

PORT = 43901
_server = None
_events = deque(maxlen=100)
_jobs = {}
_lock = threading.RLock()
_busy = threading.Lock()
_session = secrets.token_hex(8)
_sequence = 0
_attempts = deque(maxlen=10)
_runner = None
_resolver = None
_context = threading.local()
_approvals = {}
_previous_confirmation = None
_presence = {}


def get_runner():
    return _runner or (_resolver() if _resolver else None)


def model_info():
    from core.config_manager import ConfigManager
    return {"provider": str(ConfigManager.get("llm_provider", "") or ""),
            "model": str(ConfigManager.get("llm_model", "") or ""),
            "computer_access": core.computer_access.full_access_enabled(),
            "bridge_version": "1.0.0", "session": _session}


def route_confirmation(description):
    job_id = getattr(_context, "job_id", None)
    if job_id is None:
        return _previous_confirmation(description) is True if _previous_confirmation else False
    description = re.sub(r'(?i)("?(?:api_key|token|password|client_secret|authorization)"?\s*[:=]\s*)("[^"\n]*"|[^,\n]+)',
                         r'\1"[gizli]"', str(description))
    approval_id = secrets.token_hex(16)
    approval = {"id": approval_id, "job_id": job_id, "description": str(description)[:6000],
                "expires_at": time.time() + 90, "state": "pending", "event": threading.Event(), "approved": False}
    with _lock:
        _approvals[approval_id] = approval
        _jobs[job_id]["state"] = "approval_required"
        _jobs[job_id]["approval"] = {k: approval[k] for k in ("id", "description", "expires_at")}
    publish("approval_required", "REI bir işlem için onayını bekliyor. Telefonda ayrıntıyı incele.")
    approval["event"].wait(90)
    with _lock:
        accepted = (approval["approved"] is True and approval["state"] == "answered"
                    and core.computer_access.full_access_enabled())
        approval["state"] = "closed"
        _jobs[job_id]["state"] = "running"
        _jobs[job_id].pop("approval", None)
        _approvals.pop(approval_id, None)
    return accepted


def answer_approval(approval_id, approved):
    with _lock:
        value = _approvals.get(approval_id)
        if not value or value["state"] != "pending" or value["expires_at"] < time.time():
            return False
        value["approved"] = approved is True
        value["state"] = "answered"
        value["event"].set()
        return True


def publish(kind, text):
    global _sequence
    with _lock:
        _sequence += 1
        _events.append({"id": _sequence, "kind": kind, "text": str(text)[:160]})


def set_presence(info):
    """Latest face/body/focus reading from the desktop camera panel, served read-only at /presence."""
    global _presence
    with _lock:
        _presence = {"lines": list((info or {}).get("lines", []))[:4], "focus": (info or {}).get("focus"),
                     "active": bool(info), "updated_at": time.time()}
    if info and info.get("alert"):
        publish("focus_alert", info["alert"])


def create_pairing_code():
    code = str(secrets.randbelow(900000) + 100000)
    core.update_config({"companion_pair_hash": hashlib.sha256(code.encode()).hexdigest(),
                        "companion_pair_expires": time.time() + 300})
    return code


def pair(code):
    with _lock:
        now = time.time()
        while _attempts and _attempts[0] < now - 60:
            _attempts.popleft()
        if len(_attempts) >= 5:
            raise ValueError("Bir dakika sonra tekrar dene.")
        _attempts.append(now)
        config = core.load_config()
        digest = hashlib.sha256(str(code).encode()).hexdigest()
        if config.get("companion_pair_expires", 0) < now or not hmac.compare_digest(digest, config.get("companion_pair_hash", "")):
            raise ValueError("Eşleştirme kodu geçersiz veya süresi dolmuş.")
        token = secrets.token_urlsafe(48)
        # A new pairing replaces the previous device; raw token lives only on Android.
        core.update_config({"companion_token_hash": hashlib.sha256(token.encode()).hexdigest(),
                            "companion_pair_hash": "", "companion_pair_expires": 0})
        return token


def authorized(header):
    if not header.startswith("Bearer "):
        return False
    token = header[7:]
    expected = core.load_config().get("companion_token_hash", "")
    return bool(expected) and hmac.compare_digest(hashlib.sha256(token.encode()).hexdigest(), expected)


def _run_job(job_id, text, kind):
    _context.job_id = job_id
    try:
        if kind == "spotify":
            state = core.spotify_control({"action": "state"})
            if not state.get("device"):
                result = "Spotify hesabın bağlı. Açık bir oynatma cihazı görünmüyor. Spotify’ı telefonunda veya bilgisayarında açıp bir parça başlatabilirsin."
            else:
                result = ("Şu an " + ("çalıyor" if state.get("playing") else "duraklatılmış") + ": "
                          + str(state.get("track") or "Parça bilgisi yok") + "\n"
                          + ", ".join(state.get("artists", [])) + "\nCihaz: " + str(state["device"]))
        elif kind == "phone":
            state = core.AndroidPhone().perform({"action": "status"})
            result = "Telefonun bağlı. Android " + str(state.get("android", "")) + "\nEkran ve ortak dosya araçları hazır; kontrol işlemleri için onayın istenir."
        elif get_runner() is not None:
            runner = get_runner()
            def stream(delta):
                with _lock:
                    _jobs[job_id]["partial"] = (_jobs[job_id].get("partial", "") + str(delta))[-12000:]
            def tool_done(name, result):
                with _lock:
                    steps = _jobs[job_id].setdefault("steps", [])
                    names = {"list_drive_files": "Drive araması yanıtlandı", "read_emails": "E-posta araması yanıtlandı",
                             "get_calendar_events": "Takvim yanıtı alındı", "web_search": "Web araması yanıtlandı",
                             "read_file": "Dosya aracı yanıtladı", "connections_phone": "Telefon aracı yanıtladı"}
                    steps.append(names.get(str(name), "Bir işlem adımı yanıtlandı"))
                    _jobs[job_id]["steps"] = steps[-20:]
            parameters = inspect.signature(runner).parameters
            kwargs = {}
            if "stream_callback" in parameters:
                kwargs["stream_callback"] = stream
            if "tool_result_callback" in parameters:
                kwargs["tool_result_callback"] = tool_done
            result = str(runner(text, **kwargs))
        else:
            raise core.ConnectionError("Bilgisayardaki REI ana uygulamasını aç. Bağlantı servisi hazır, sohbet motoru henüz bağlı değil.")
        with _lock:
            _jobs[job_id].update(state="completed", reply=result[:12000])
        publish("completed", "Rei’nin görevin için yanıtı hazır.")
    except core.ConnectionError as exc:
        with _lock:
            _jobs[job_id].update(state="failed", reply=str(exc))
        publish("failed", "REI görevi tamamlanamadı. Ayrıntıyı uygulamadan incele.")
    except Exception:
        with _lock:
            _jobs[job_id].update(state="failed", reply="REI işlemi tamamlayamadı. Bilgisayardaki durumu kontrol et.")
        publish("failed", "REI görevinde hata oluştu.")
    finally:
        _context.job_id = None
        _busy.release()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def safe_origin(self):
        hosts = getattr(self.server, "allowed_hosts", {f"127.0.0.1:{PORT}", f"localhost:{PORT}"})
        return not self.headers.get("Origin") and self.headers.get("Host") in hosts

    def do_GET(self):
        try:
            if not self.safe_origin() or not authorized(self.headers.get("Authorization", "")):
                return self.reply(401, {"error": "Eşleştirme gerekli."})
            parsed = urlparse(self.path)
            if parsed.path == "/status":
                return self.reply(200, {"ok": True, "rei_chat_ready": get_runner() is not None,
                                        **core.status(), **model_info()})
            if parsed.path == "/presence":
                with _lock:
                    return self.reply(200, dict(_presence) or {"active": False, "lines": [], "focus": None})
            if parsed.path == "/phone/commands":
                import rei_device_queue
                return self.reply(200, {"commands": rei_device_queue.pending()})
            if parsed.path == "/jobs":
                with _lock:
                    summaries = [{"id": key, "state": value["state"],
                                  "prompt": value.get("prompt", "")[:160],
                                  "reply": value.get("reply", "")[:800],
                                  "created_at": value.get("created_at", 0)}
                                 for key, value in list(_jobs.items())[-20:]]
                    return self.reply(200, {"jobs": summaries[::-1]})
            if parsed.path == "/events":
                after = int(parse_qs(parsed.query).get("after", ["0"])[0])
                with _lock:
                    return self.reply(200, {"session": _session, "cursor": _sequence,
                                            "events": [e for e in _events if e["id"] > after]})
            if parsed.path.startswith("/jobs/"):
                with _lock:
                    job = _jobs.get(parsed.path[6:])
                return self.reply(200 if job else 404, job or {"error": "Görev bulunamadı."})
            self.reply(404, {"error": "Bulunamadı."})
        except Exception:
            self.reply(400, {"error": "İstek tamamlanamadı."})

    def do_POST(self):
        try:
            if not self.safe_origin():
                return self.reply(403, {"error": "İzin verilmeyen kaynak."})
            size = int(self.headers.get("Content-Length", "0"))
            limit = 65536 if self.path.startswith("/phone/results/") else 8192
            if not 0 < size <= limit:
                return self.reply(413, {"error": "İstek boyutu geçersiz."})
            body = json.loads(self.rfile.read(size))
            if not isinstance(body, dict):
                return self.reply(400, {"error": "Geçersiz istek."})
            if self.path == "/pair":
                return self.reply(200, {"token": pair(body.get("code", ""))})
            if not authorized(self.headers.get("Authorization", "")):
                return self.reply(401, {"error": "Eşleştirme gerekli."})
            if self.path.startswith("/phone/results/"):
                import rei_device_queue
                return self.reply(200, rei_device_queue.result(self.path[15:], body))
            if self.path.startswith("/approvals/"):
                accepted = answer_approval(self.path[11:], body.get("approved") is True)
                return self.reply(200 if accepted else 409, {"accepted": accepted})
            if self.path != "/chat":
                return self.reply(404, {"error": "Bulunamadı."})
            text = str(body.get("text", "")).strip()
            kind = str(body.get("kind", "chat"))
            if not text or len(text) > 2000 or kind not in {"chat", "spotify", "phone"}:
                return self.reply(400, {"error": "Geçerli bir mesaj gerekli."})
            if not _busy.acquire(blocking=False):
                return self.reply(409, {"error": "Önce mevcut görevin tamamlanmasını bekle."})
            job_id = secrets.token_hex(12)
            with _lock:
                # Bound retained replies; never write chat transcripts to disk.
                if len(_jobs) >= 30:
                    _jobs.pop(next(iter(_jobs)))
                _jobs[job_id] = {"state": "running", "reply": "REI çalışıyor…", "prompt": text,
                                 "created_at": time.time(), "partial": "", "steps": []}
            threading.Thread(target=_run_job, args=(job_id, text, kind), daemon=True).start()
            self.reply(202, {"job_id": job_id})
        except ValueError:
            self.reply(400, {"error": "Eşleştirme kodu veya istek geçersiz."})
        except Exception:
            self.reply(500, {"error": "Bağlantı işlemi tamamlanamadı."})


def start(runner=None, resolver=None):
    global _server, _runner, _resolver, _previous_confirmation
    _runner = runner
    _resolver = resolver
    if _server is not None:
        return _server
    _server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    _server.daemon_threads = True
    _previous_confirmation = core.computer_access._confirm
    core.computer_access.set_confirmation_handler(route_confirmation)
    threading.Thread(target=_server.serve_forever, name="REI-USB-Companion", daemon=True).start()
    return _server


def stop():
    global _server
    if _server is not None:
        with _lock:
            for value in _approvals.values():
                value["approved"] = False
                value["event"].set()
        if core.computer_access._confirm is route_confirmation:
            core.computer_access.set_confirmation_handler(_previous_confirmation or (lambda description: False))
        _server.shutdown()
        _server.server_close()
        _server = None
