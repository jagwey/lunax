"""Encrypted owner embeddings in ~/.lunax/faces (auto-migrates legacy ~/.rei/faces)."""
from __future__ import annotations

import json
import os
import shutil
import time
from pathlib import Path

from rei.face_match import command_allowed, identify, liveness_ok, normalize

_PRESENCE = {
    "identity": "absent",
    "score": 0.0,
    "name": "",
    "greet": "",
    "x": None,
    "y": None,
    "seen_at": 0.0,
}


def faces_dir() -> Path:
    override = (
        os.environ.get("LUNAX_FACES_DIR", "").strip()
        or os.environ.get("REI_FACES_DIR", "").strip()
    )
    if override:
        path = Path(override)
        path.mkdir(parents=True, exist_ok=True)
        return path

    path = Path.home() / ".lunax" / "faces"
    path.mkdir(parents=True, exist_ok=True)
    legacy = Path.home() / ".rei" / "faces"
    if not (path / "owner.json").is_file() and (legacy / "owner.json").is_file():
        for fname in ("owner.json", "secret.key"):
            src = legacy / fname
            dst = path / fname
            if src.is_file() and not dst.exists():
                try:
                    shutil.copy2(src, dst)
                    os.chmod(dst, 0o600)
                except OSError:
                    pass
    return path


def _key_path() -> Path:
    return faces_dir() / "secret.key"


def _data_path() -> Path:
    return faces_dir() / "owner.json"


def _fernet():
    from cryptography.fernet import Fernet

    path = _key_path()
    if path.is_file():
        raw = path.read_bytes().strip()
    else:
        raw = Fernet.generate_key()
        path.write_bytes(raw)
        try:
            os.chmod(path, 0o600)
        except OSError:
            pass
    return Fernet(raw)


def _read() -> dict:
    path = _data_path()
    if not path.is_file():
        return {}
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def _write(data: dict) -> None:
    _data_path().write_text(json.dumps(data), encoding="utf-8")
    try:
        os.chmod(_data_path(), 0o600)
    except OSError:
        pass


def owner_name() -> str:
    try:
        cfg = json.loads((Path(__file__).resolve().parents[1] / "rei" / "config.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        cfg = {}
    return str(cfg.get("owner_name") or "Jagwey")


def owner_only() -> bool:
    try:
        cfg = json.loads((Path(__file__).resolve().parents[1] / "rei" / "config.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        cfg = {}
    return bool(cfg.get("owner_only_mode", True))


def threshold() -> float:
    try:
        cfg = json.loads((Path(__file__).resolve().parents[1] / "rei" / "config.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        cfg = {}
    return float(cfg.get("face_threshold") or 0.42)


def status() -> dict:
    data = _read()
    vectors = data.get("vectors") or []
    return {
        "enrolled": bool(vectors),
        "name": data.get("name") or owner_name(),
        "count": len(vectors),
        "owner_only": owner_only(),
        "threshold": threshold(),
        "presence": dict(_PRESENCE),
    }


def presence() -> dict:
    return dict(_PRESENCE)


def reset() -> dict:
    global _PRESENCE
    path = _data_path()
    if path.is_file():
        path.unlink()
    _PRESENCE = {
        "identity": "absent", "score": 0.0, "name": "", "greet": "",
        "x": None, "y": None, "seen_at": 0.0,
    }
    return status()


def enroll(embeddings: list[list[float]], samples: list[dict], name: str = "",
          keep_images: bool = False, images: list[bytes] | None = None) -> dict:
    live = liveness_ok(samples)
    if not live["ok"]:
        return {"ok": False, "error": live["reason"], "liveness": live}
    if len(embeddings) < 20:
        return {"ok": False, "error": "need about 20 embeddings", "count": len(embeddings)}
    crypt = _fernet()
    blobs = []
    for vector in embeddings[:20]:
        normed = normalize(vector)
        blobs.append(crypt.encrypt(json.dumps(normed).encode("utf-8")).decode("ascii"))
    if keep_images and images:
        opt = faces_dir() / "opt-in"
        opt.mkdir(parents=True, exist_ok=True)
        for index, blob in enumerate(images):
            (opt / f"frame-{index}.jpg").write_bytes(blob)
    _write({"name": name or owner_name(), "vectors": blobs, "created": time.time()})
    return {"ok": True, "count": len(blobs), "name": name or owner_name(), "kept_images": bool(keep_images and images)}


def gallery() -> list[list[float]]:
    data = _read()
    if not data.get("vectors"):
        return []
    crypt = _fernet()
    out = []
    for blob in data["vectors"]:
        try:
            raw = crypt.decrypt(blob.encode("ascii"))
            out.append(json.loads(raw.decode("utf-8")))
        except Exception:
            continue
    return out


def _log_unknown(score: float) -> None:
    try:
        path = faces_dir() / "events.log"
        line = json.dumps({"t": time.time(), "event": "unknown_person", "score": round(score, 4)})
        with path.open("a", encoding="utf-8") as handle:
            handle.write(line + "\n")
    except OSError:
        return


def observe(embedding: list[float] | None, x: float | None = None, y: float | None = None) -> dict:
    """Update who is in front of the camera. No image is retained."""
    global _PRESENCE
    previous = _PRESENCE.get("identity")
    if embedding is None:
        _PRESENCE = {
            "identity": "absent", "score": 0.0, "name": "", "greet": "",
            "x": None, "y": None, "seen_at": time.time(),
        }
        return presence()
    found = identify(embedding, gallery(), threshold())
    name = ""
    greet = ""
    if found["identity"] == "owner":
        name = (_read().get("name") or owner_name())
        if previous != "owner":
            greet = name
    elif found["identity"] == "unknown" and previous != "unknown":
        _log_unknown(found["score"])
    _PRESENCE = {
        "identity": found["identity"],
        "score": found["score"],
        "name": name,
        "greet": greet,
        "x": x if found["identity"] == "owner" else None,
        "y": y if found["identity"] == "owner" else None,
        "seen_at": time.time(),
    }
    return presence()


def gate(op: str) -> dict | None:
    st = status()
    if command_allowed(op, _PRESENCE.get("identity") or "absent", st["enrolled"], owner_only()):
        return None
    return {
        "ok": False,
        "error": "owner only",
        "identity": _PRESENCE.get("identity") or "absent",
    }
