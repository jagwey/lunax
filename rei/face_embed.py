"""ArcFace ONNX (InsightFace buffalo_sc / w600k_mbf). CUDA when the wheel has it, else CPU.

The model file stays on disk. Callers pass an RGB image that is already 112x112.
"""
from __future__ import annotations

import base64
import io
from pathlib import Path

_SESSION = None
_TRIED = False

MODEL = Path(__file__).resolve().parents[1] / "devices" / "models" / "w600k_mbf.onnx"


def model_path() -> Path:
    return MODEL


def ready() -> bool:
    return MODEL.is_file()


def providers() -> list[str]:
    try:
        import onnxruntime as ort
    except ImportError:
        return []
    have = set(ort.get_available_providers())
    chosen = []
    if "CUDAExecutionProvider" in have:
        chosen.append("CUDAExecutionProvider")
    if "CPUExecutionProvider" in have:
        chosen.append("CPUExecutionProvider")
    return chosen


def _session():
    global _SESSION, _TRIED
    if _SESSION is not None or _TRIED:
        return _SESSION
    _TRIED = True
    chosen = providers()
    if not chosen or not MODEL.is_file():
        return None
    import onnxruntime as ort
    _SESSION = ort.InferenceSession(str(MODEL), providers=chosen)
    return _SESSION


def _to_nchw(image) -> list:
    import numpy as np
    arr = np.asarray(image).astype("float32")
    if arr.ndim == 2:
        arr = np.stack([arr, arr, arr], axis=-1)
    if arr.shape[0] != 112 or arr.shape[1] != 112:
        raise ValueError("face image must be 112x112")
    arr = (arr - 127.5) / 127.5
    arr = np.transpose(arr, (2, 0, 1))[None, ...]
    return arr


def embed_rgb(image) -> list[float] | None:
    session = _session()
    if session is None:
        return None
    blob = _to_nchw(image)
    name = session.get_inputs()[0].name
    out = session.run(None, {name: blob})[0][0]
    return [float(x) for x in out]


def embed_jpeg(b64: str) -> list[float] | None:
    if not b64 or _session() is None:
        return None
    from PIL import Image
    raw = base64.b64decode(b64)
    image = Image.open(io.BytesIO(raw)).convert("RGB").resize((112, 112))
    return embed_rgb(image)


def engine_status() -> dict:
    chosen = providers()
    return {
        "model": str(MODEL),
        "model_present": MODEL.is_file(),
        "onnx": bool(chosen),
        "providers": chosen,
        "cuda": "CUDAExecutionProvider" in chosen,
    }
