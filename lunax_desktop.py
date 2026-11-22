"""Lunax Native Desktop Application (PySide6 + QWebEngineView + Kaedehara Kazuha Overlay).

Launches Lunax directly as a standalone Windows desktop window without opening Chrome/Edge,
auto-starts the local Lunax backend server when needed, manages system tray controls,
renders the floating Lunax Top HUD and Kaedehara Kazuha / Hologram Core desktop overlay
driven by dashboard/mascot/manifest.json and combined-56-frames.png.
"""

from __future__ import annotations

import argparse
import ctypes
import json
import logging
import math
import os
import random
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

from PySide6.QtCore import (
    QAbstractNativeEventFilter,
    QEasingCurve,
    QObject,
    QPoint,
    QPointF,
    QRect,
    QRectF,
    QSize,
    QTimer,
    QUrl,
    Qt,
    Signal,
)
from PySide6.QtGui import (
    QAction,
    QActionGroup,
    QColor,
    QDesktopServices,
    QFont,
    QGuiApplication,
    QIcon,
    QPainter,
    QPen,
    QPixmap,
    QRadialGradient,
    QTransform,
)
from PySide6.QtNetwork import QLocalServer, QLocalSocket
from PySide6.QtWebEngineCore import QWebEnginePage, QWebEngineProfile, QWebEngineScript, QWebEngineSettings
from PySide6.QtWebEngineWidgets import QWebEngineView
from PySide6.QtWidgets import (
    QApplication,
    QHBoxLayout,
    QLabel,
    QMainWindow,
    QMenu,
    QMessageBox,
    QPushButton,
    QSystemTrayIcon,
    QWidget,
)


logger = logging.getLogger("lunax.desktop")

APP_NAME = "Lunax"
APP_USER_MODEL_ID = "Jagwey.Lunax.Desktop.4"
IPC_SERVER_NAME = "Lunax_Desktop_SingleInstance_v4_Default"
DEFAULT_MASCOT_SIZE = 128
MIN_MASCOT_SIZE = 96
MAX_MASCOT_SIZE = 384

ANIMATION_LABELS_TR: dict[str, str] = {
    "idle": "Bekleme",
    "walk": "Yürüme",
    "run": "Koşma",
    "talk": "Konuşma",
    "think": "Düşünme",
    "sleep": "Uyuma",
    "wind_jump": "Chihayaburu (E Yeteneği)",
    "fall": "Serbest Düşme",
    "plunge": "Midare Ranzan Dalışı",
    "glide": "Planörle Süzülme",
    "climb": "Tırmanma",
    "burst": "Kazuha Slash (Q)",
    "leaf_flute": "Yaprakla Çalma",
}

SIZE_PRESETS: tuple[tuple[str, int], ...] = (
    ("Küçük (96 px)", 96),
    ("Varsayılan (128 px)", 128),
    ("Orta (192 px)", 192),
    ("Büyük (288 px)", 288),
    ("Çok Büyük (352 px)", 352),
)

_LOCALHOST_HOSTS: frozenset[str] = frozenset({"127.0.0.1", "localhost", "::1"})

_ALLOWED_LOCAL_WEB_FEATURES: frozenset[Any] = frozenset(
    feat
    for feat in (
        getattr(QWebEnginePage.Feature, "MediaAudioCapture", None),
        getattr(QWebEnginePage.Feature, "MediaVideoCapture", None),
        getattr(QWebEnginePage.Feature, "MediaAudioVideoCapture", None),
        getattr(QWebEnginePage.Feature, "Notifications", None),
    )
    if feat is not None
)


def resolve_app_root() -> Path:
    """Return the Lunax installation directory containing server/ and dashboard/."""
    if getattr(sys, "frozen", False):
        exe_dir = Path(sys.executable).resolve().parent
        env_home = (
            os.environ.get("LUNAX_HOME", "").strip()
            or os.environ.get("REI_HOME", "").strip()
        )
        if env_home:
            env_path = Path(env_home)
            if (env_path / "dashboard" / "mascot").is_dir():
                return env_path
        if (exe_dir / "dashboard" / "mascot").is_dir() and any(
            (
                (exe_dir / ".venv").is_dir(),
                (exe_dir / ".env").is_file(),
                (exe_dir / "brains").is_dir(),
            )
        ):
            return exe_dir
        lunax_home = Path.home() / "Lunax"
        if (lunax_home / "dashboard" / "mascot").is_dir() and (
            lunax_home / "server" / "main.py"
        ).is_file():
            return lunax_home
        for candidate in (
            exe_dir,
            exe_dir / "_internal",
            exe_dir.parent,
            exe_dir / "app",
            Path.home() / "Rei",
        ):
            if (candidate / "dashboard" / "mascot").is_dir():
                return candidate
        return exe_dir
    return Path(__file__).resolve().parent


def get_win32_desktop_name() -> str:
    """Return the current Win32 thread desktop name (e.g. 'Default' or 'exebox-...')."""
    if sys.platform != "win32":
        return "Default"
    try:
        from ctypes import wintypes

        user32 = ctypes.windll.user32
        kernel32 = ctypes.windll.kernel32
        kernel32.GetCurrentThreadId.restype = wintypes.DWORD
        user32.GetThreadDesktop.argtypes = [wintypes.DWORD]
        user32.GetThreadDesktop.restype = wintypes.HANDLE
        user32.GetUserObjectInformationW.argtypes = [
            wintypes.HANDLE,
            ctypes.c_int,
            wintypes.LPVOID,
            wintypes.DWORD,
            ctypes.POINTER(wintypes.DWORD),
        ]
        user32.GetUserObjectInformationW.restype = wintypes.BOOL

        hdesk = user32.GetThreadDesktop(kernel32.GetCurrentThreadId())
        if not hdesk:
            return ""
        buf = ctypes.create_unicode_buffer(256)
        needed = wintypes.DWORD(0)
        ok = user32.GetUserObjectInformationW(hdesk, 2, buf, ctypes.sizeof(buf), ctypes.byref(needed))
        return buf.value if ok else ""
    except Exception:
        return ""


def get_ipc_server_name() -> str:
    """Scope the single-instance pipe to the active Win32 desktop."""
    desk = re.sub(r"[^A-Za-z0-9_.-]", "_", get_win32_desktop_name() or "Default")
    return f"Lunax_Desktop_SingleInstance_v4_{desk}"


def _get_legacy_ipc_server_name() -> str:
    desk = re.sub(r"[^A-Za-z0-9_.-]", "_", get_win32_desktop_name() or "Default")
    return f"REI_Desktop_SingleInstance_v3_{desk}"


def find_asset(*parts: str) -> Path:
    """Locate a bundled asset in APP_ROOT first, falling back to PyInstaller _MEIPASS."""
    root = resolve_app_root()
    candidate = root.joinpath(*parts)
    if candidate.exists():
        return candidate
    meipass = getattr(sys, "_MEIPASS", None)
    if meipass:
        bundled = Path(meipass).joinpath(*parts)
        if bundled.exists():
            return bundled
    return candidate


def _safe_copy_tree(src: Path, dst: Path) -> None:
    """Best-effort recursive copy that tolerates locked browser cache files."""
    dst.mkdir(parents=True, exist_ok=True)
    for item in src.iterdir():
        target = dst / item.name
        try:
            if item.is_dir():
                _safe_copy_tree(item, target)
            elif item.is_file() and not target.exists():
                shutil.copy2(item, target)
        except OSError as exc:
            logger.debug("Skipping locked/unreadable migration file %s: %s", item, exc)


def _migrate_legacy_data_dir(target_dir: Path) -> None:
    """Safely copy desktop_mascot.json and webprofile/ once from legacy Rei data dirs."""
    marker = target_dir / ".migrated_from_rei"
    if marker.exists() or (target_dir / "desktop_mascot.json").exists():
        return

    local_root = Path(os.environ.get("LOCALAPPDATA") or (Path.home() / "AppData" / "Local"))
    candidates: list[Path] = [
        local_root / "Rei" / "data",
        resolve_app_root() / "data",
        Path.home() / "Rei" / "data",
    ]

    migrated_from: str | None = None
    for src in candidates:
        try:
            if src.resolve() == target_dir.resolve() or not src.is_dir():
                continue
        except OSError:
            continue
        has_cfg = (src / "desktop_mascot.json").is_file()
        has_prof = (src / "webprofile").is_dir()
        if not has_cfg and not has_prof:
            continue
        try:
            if has_cfg and not (target_dir / "desktop_mascot.json").exists():
                shutil.copy2(src / "desktop_mascot.json", target_dir / "desktop_mascot.json")
            if has_prof and not (target_dir / "webprofile").exists():
                _safe_copy_tree(src / "webprofile", target_dir / "webprofile")
            migrated_from = str(src)
            break
        except OSError as exc:
            logger.warning("Legacy data migration from %s failed: %s", src, exc)

    if migrated_from:
        try:
            marker.write_text(
                json.dumps(
                    {
                        "migrated_from": migrated_from,
                        "migrated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                    },
                    indent=2,
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )
            logger.info("Migrated Lunax desktop settings from %s to %s", migrated_from, target_dir)
        except OSError:
            pass


def resolve_data_dir() -> Path:
    """Return persistent desktop data dir (%LOCALAPPDATA%\\Lunax\\data) with one-time Rei migration."""
    override = os.environ.get("LUNAX_DATA_DIR", "").strip()
    if override:
        custom = Path(override)
        custom.mkdir(parents=True, exist_ok=True)
        return custom

    if sys.platform == "win32":
        local_base = Path(os.environ.get("LOCALAPPDATA") or (Path.home() / "AppData" / "Local"))
        target = local_base / "Lunax" / "data"
    else:
        xdg = os.environ.get("XDG_DATA_HOME", "").strip()
        base = Path(xdg) if xdg else (Path.home() / ".local" / "share")
        target = base / "Lunax" / "data"

    try:
        target.mkdir(parents=True, exist_ok=True)
        probe = target / ".write_probe"
        probe.write_text("ok", encoding="utf-8")
        probe.unlink(missing_ok=True)
        _migrate_legacy_data_dir(target)
        return target
    except OSError:
        fallback = resolve_app_root() / "data"
        fallback.mkdir(parents=True, exist_ok=True)
        return fallback


def clamp_mascot_size(val: Any) -> int:
    try:
        px = int(round(float(val)))
    except (TypeError, ValueError):
        return DEFAULT_MASCOT_SIZE
    return max(MIN_MASCOT_SIZE, min(MAX_MASCOT_SIZE, px))


def _foreground_window_title() -> str:
    """Return active non-Lunax desktop window title on Windows (empty elsewhere)."""
    if sys.platform != "win32":
        return ""
    try:
        user32 = ctypes.windll.user32
        hwnd = user32.GetForegroundWindow()
        if not hwnd:
            return ""
        length = user32.GetWindowTextLengthW(hwnd)
        if length <= 0:
            return ""
        buf = ctypes.create_unicode_buffer(min(length + 1, 140))
        user32.GetWindowTextW(hwnd, buf, len(buf))
        title = buf.value.strip()
        return "" if title in ("", "REI", "REI HUD", "Lunax", "Lunax HUD") else title[:34]
    except Exception:
        return ""


def load_desktop_config(cfg_path: Path) -> dict[str, Any]:
    defaults: dict[str, Any] = {
        "mascot_visible": True,
        "mascot_size": DEFAULT_MASCOT_SIZE,
        "mascot_style": "kazuha",
        "hud_visible": True,
        "autonomous": True,
        "always_on_top": True,
        "x": None,
        "y": None,
        "hud_x": None,
        "hud_y": None,
        "size_upgraded_v3": True,
    }
    if not cfg_path.exists():
        return defaults
    try:
        loaded = json.loads(cfg_path.read_text(encoding="utf-8"))
        if not isinstance(loaded, dict):
            return defaults
    except (OSError, json.JSONDecodeError):
        return defaults
    merged = {**defaults, **loaded}
    if not loaded.get("size_refined_v4") and merged.get("mascot_size") == 240:
        merged["mascot_size"] = DEFAULT_MASCOT_SIZE
    merged["size_refined_v4"] = True
    merged["mascot_size"] = clamp_mascot_size(merged.get("mascot_size"))
    style = str(merged.get("mascot_style") or "kazuha")
    merged["mascot_style"] = style if style in ("kazuha", "hologram") else "kazuha"
    merged["mascot_visible"] = bool(merged.get("mascot_visible", True))
    merged["hud_visible"] = bool(merged.get("hud_visible", True))
    merged["autonomous"] = bool(merged.get("autonomous", True))
    merged["always_on_top"] = bool(merged.get("always_on_top", True))
    merged["size_upgraded_v3"] = True
    return merged


def save_desktop_config(cfg_path: Path, cfg: dict[str, Any]) -> None:
    try:
        cfg_path.parent.mkdir(parents=True, exist_ok=True)
        cfg_path.write_text(json.dumps(cfg, indent=2, ensure_ascii=False), encoding="utf-8")
    except OSError as exc:
        logger.warning("Failed to save desktop config %s: %s", cfg_path, exc)


class KazuhaSpriteBank:
    """Loads all 13 Kaedehara Kazuha animations from manifest.json and combined-56-frames.png."""

    def __init__(self, mascot_dir: Path) -> None:
        self.mascot_dir = mascot_dir
        self.animations: dict[str, dict[str, Any]] = {}
        self.frames: dict[str, list[QPixmap]] = {}
        self._load()

    def _load(self) -> None:
        manifest_path = self.mascot_dir / "manifest.json"
        if not manifest_path.exists():
            raise FileNotFoundError(f"Mascot manifest not found: {manifest_path}")
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        atlas_meta = manifest.get("combined_atlas") or {}
        cols = int(atlas_meta.get("columns", 8))
        cell_px = int(atlas_meta.get("cell_px", 128))

        sheet_pixmap: QPixmap | None = None
        for rel in (
            atlas_meta.get("file", "combined-56-frames.png"),
            "combined-56-frames.png",
            "sheets/combined-56-frames.png",
        ):
            candidate = self.mascot_dir / rel
            if candidate.exists():
                px = QPixmap(str(candidate))
                if not px.isNull():
                    sheet_pixmap = px
                    break

        anims = manifest.get("animations") or {}
        for name, spec in anims.items():
            if not isinstance(spec, dict):
                continue
            files = list(spec.get("files") or [])
            durations = [max(30, int(d)) for d in (spec.get("duration_ms") or [])]
            if name == "wind_jump":
                durations = [100, 120, 90, 130, 100, 280, 300, 300]
            start_idx = spec.get("combined_start")
            pixmaps: list[QPixmap] = []

            # Prefer original resolution frames; the atlas is only a 128px export.
            native_files = [self.mascot_dir / str(f).replace(".png", "-native.png") for f in files]
            if native_files and all(f.exists() for f in native_files):
                pixmaps = [QPixmap(str(f)) for f in native_files]
                if any(p.isNull() for p in pixmaps):
                    pixmaps = []
            if not pixmaps and sheet_pixmap is not None and isinstance(start_idx, int):
                count = max(len(files), len(durations), 1)
                for offset in range(count):
                    idx = start_idx + offset
                    col = idx % cols
                    row = idx // cols
                    crop = sheet_pixmap.copy(col * cell_px, row * cell_px, cell_px, cell_px)
                    if not crop.isNull():
                        pixmaps.append(crop)

            if not pixmaps and files:
                for rel_file in files:
                    fpath = self.mascot_dir / rel_file
                    if fpath.exists():
                        crop = QPixmap(str(fpath))
                        if not crop.isNull():
                            pixmaps.append(crop)

            if not pixmaps:
                continue
            while len(durations) < len(pixmaps):
                durations.append(durations[-1] if durations else 160)
            self.animations[name] = {
                "label_tr": ANIMATION_LABELS_TR.get(name, spec.get("label_tr", name)),
                "duration_ms": durations[: len(pixmaps)],
                "loop": bool(spec.get("loop", True)),
                "next": str(spec.get("next") or "idle"),
            }
            self.frames[name] = pixmaps

    def get_frame(self, anim_name: str, index: int) -> QPixmap | None:
        pix_list = self.frames.get(anim_name) or self.frames.get("idle")
        if not pix_list:
            return None
        return pix_list[index % len(pix_list)]

    def total_frames(self) -> int:
        return sum(len(v) for v in self.frames.values())


class KazuhaDesktopOverlay(QWidget):
    """Frameless, transparent desktop Kazuha mascot with pixel-sharp scaling and physics."""

    open_window_requested = Signal()
    hide_requested = Signal()

    def __init__(self, bank: KazuhaSpriteBank, cfg: dict[str, Any], cfg_path: Path) -> None:
        super().__init__(None)
        self.bank = bank
        self.cfg = cfg
        self.cfg_path = cfg_path
        self._size_px = clamp_mascot_size(cfg.get("mascot_size", DEFAULT_MASCOT_SIZE))
        style = str(cfg.get("mascot_style") or "kazuha")
        self._mascot_style = style if style in ("kazuha", "hologram") else "kazuha"
        self._holo_angle = 0.0
        self._autonomous = bool(cfg.get("autonomous", True))
        self._always_on_top = bool(cfg.get("always_on_top", True))

        self.current_anim = "idle"
        self.frame_idx = 0
        self.frame_elapsed_ms = 0
        self.facing_left = False
        self.app_state = "idle"
        self.manual_lock_until = 0.0
        self.last_interaction = time.monotonic()

        # Physics / trajectory state
        self.phys_mode = "ground"  # ground | wind_jump | fall | glide | plunge | climb | walk | run
        self.phys_elapsed = 0.0
        self.vx = 0.0
        self.vy = 0.0
        self.jump_base_y = 0
        self.jump_height = 0
        self.climb_base_y = 0
        self.walk_stop_at = 0.0
        self.next_auto_at = time.monotonic() + random.uniform(10.0, 18.0)

        self._dragging = False
        self._drag_offset = QPoint()
        self._scaled_cache: dict[tuple[str, int, int, bool], QPixmap] = {}

        self.setAttribute(Qt.WidgetAttribute.WA_TranslucentBackground, True)
        self.setAttribute(Qt.WidgetAttribute.WA_NoSystemBackground, True)
        self.setMouseTracking(True)
        self._apply_window_flags(show_now=False)
        self.setFixedSize(self._size_px, self._size_px)
        self._restore_initial_position()

        self._tick_timer = QTimer(self)
        self._tick_timer.timeout.connect(self._on_tick)
        self._last_tick = time.monotonic()
        self._schedule_next_tick(force_fast=False)

    def _apply_window_flags(self, show_now: bool = True) -> None:
        flags = Qt.WindowType.FramelessWindowHint | Qt.WindowType.Tool
        if self._always_on_top:
            flags |= Qt.WindowType.WindowStaysOnTopHint
        was_visible = self.isVisible()
        self.setWindowFlags(flags)
        if show_now and was_visible:
            self.show()

    def _work_area_for(self, pt: QPoint | None = None) -> QRect:
        if pt is None:
            pt = self.geometry().center()
        screen = QGuiApplication.screenAt(pt) or QGuiApplication.primaryScreen()
        if screen is None:
            return QRect(0, 0, 1920, 1080)
        return screen.availableGeometry()

    def _restore_initial_position(self) -> None:
        x = self.cfg.get("x")
        y = self.cfg.get("y")
        if isinstance(x, int) and isinstance(y, int):
            target = QPoint(x, y)
            area = self._work_area_for(target + QPoint(self._size_px // 2, self._size_px // 2))
            clamped_x = max(area.left(), min(area.right() - self._size_px + 1, x))
            clamped_y = max(area.top(), min(area.bottom() - self._size_px + 1, y))
            self.move(clamped_x, clamped_y)
            if self.ground_y() - clamped_y > 8:
                self.phys_mode = "fall"
                self.set_animation("fall", reset=True)
            return
        area = self._work_area_for(QPoint(100, 100))
        start_x = area.right() - self._size_px - 36
        start_y = area.bottom() - self._size_px + 1
        self.move(max(area.left(), start_x), max(area.top(), start_y))

    def ground_y(self) -> int:
        area = self._work_area_for(QPoint(self.x() + self._size_px // 2, self.y() + self._size_px // 2))
        return area.bottom() - self._size_px + 1

    def set_size_px(self, px: int) -> None:
        new_size = clamp_mascot_size(px)
        if new_size == self._size_px:
            return
        was_grounded = abs(self.y() - self.ground_y()) <= 6
        old_bottom = self.y() + self._size_px
        self._size_px = new_size
        self._scaled_cache.clear()
        self.setFixedSize(new_size, new_size)
        if was_grounded:
            self.move(self.x(), self.ground_y())
        else:
            self.move(self.x(), old_bottom - new_size)
        self.cfg["mascot_size"] = new_size
        self._save_position()
        self.update()

    def _save_position(self) -> None:
        self.cfg["x"] = self.x()
        self.cfg["y"] = self.y()
        save_desktop_config(self.cfg_path, self.cfg)

    def set_animation(self, name: str, reset: bool = True) -> None:
        if name not in self.bank.animations:
            name = "idle"
        if reset or self.current_anim != name:
            self.current_anim = name
            self.frame_idx = 0
            self.frame_elapsed_ms = 0
            self.update()

    def _schedule_next_tick(self, force_fast: bool = False) -> None:
        if self._dragging or self.phys_mode != "ground" or force_fast:
            interval = 16
        else:
            spec = self.bank.animations.get(self.current_anim) or self.bank.animations["idle"]
            durations = spec["duration_ms"]
            dur = durations[self.frame_idx % len(durations)]
            interval = max(40, min(dur, 250))
        if self._tick_timer.interval() != interval or not self._tick_timer.isActive():
            self._tick_timer.start(interval)

    def play_action(self, anim_name: str, manual: bool = False) -> None:
        """Trigger any of the 13 animations with matching desktop physics."""
        if anim_name not in self.bank.animations:
            return
        self.last_interaction = time.monotonic()
        if manual:
            self.manual_lock_until = time.monotonic() + (5.5 if anim_name == "leaf_flute" else 3.2)

        area = self._work_area_for()
        floor_y = area.bottom() - self._size_px + 1

        if anim_name == "wind_jump":
            if self.y() > floor_y:
                self.move(self.x(), floor_y)
            self.jump_base_y = min(self.y(), floor_y)
            self.jump_height = max(72, int(round(self._size_px * 0.78)))
            self.phys_mode = "wind_jump"
            self.phys_elapsed = 0.0
            self.vx = 0.0
            self.vy = 0.0
            self.set_animation("wind_jump", reset=True)
            self._schedule_next_tick(force_fast=True)
            return

        if anim_name == "glide":
            if self.y() >= floor_y - 24:
                lift = max(90, int(round(self._size_px * 0.65)))
                self.move(self.x(), max(area.top(), floor_y - lift))
            self.phys_mode = "glide"
            self.phys_elapsed = 0.0
            self.vx = -65.0 if self.facing_left else 65.0
            self.vy = 58.0
            self.set_animation("glide", reset=True)
            self._schedule_next_tick(force_fast=True)
            return

        if anim_name == "plunge":
            if self.y() >= floor_y - 24:
                lift = max(96, int(round(self._size_px * 0.72)))
                self.move(self.x(), max(area.top(), floor_y - lift))
            self.phys_mode = "plunge"
            self.phys_elapsed = 0.0
            self.vx = 0.0
            self.vy = 0.0
            self.set_animation("plunge", reset=True)
            self._schedule_next_tick(force_fast=True)
            return

        if anim_name == "fall":
            if self.y() >= floor_y - 24:
                lift = max(90, int(round(self._size_px * 0.65)))
                self.move(self.x(), max(area.top(), floor_y - lift))
            self.phys_mode = "fall"
            self.phys_elapsed = 0.0
            self.vx = 0.0
            self.vy = 0.0
            self.set_animation("fall", reset=True)
            self._schedule_next_tick(force_fast=True)
            return

        if anim_name == "climb":
            self.climb_base_y = self.y()
            self.phys_mode = "climb"
            self.phys_elapsed = 0.0
            self.vx = 0.0
            self.vy = -72.0
            self.set_animation("climb", reset=True)
            self._schedule_next_tick(force_fast=True)
            return

        if anim_name in ("walk", "run"):
            speed = 110.0 if anim_name == "walk" else 220.0
            if self.x() <= area.left() + 40:
                self.facing_left = False
            elif self.x() >= area.right() - self._size_px - 40:
                self.facing_left = True
            self.vx = -speed if self.facing_left else speed
            self.vy = 0.0
            self.phys_mode = anim_name
            self.walk_stop_at = time.monotonic() + (3.2 if anim_name == "walk" else 2.2)
            self.set_animation(anim_name, reset=True)
            self._schedule_next_tick(force_fast=True)
            return

        self.phys_mode = "ground"
        self.vx = 0.0
        self.vy = 0.0
        self.set_animation(anim_name, reset=True)
        self._schedule_next_tick(force_fast=False)

    def sync_app_state(self, web_state: str) -> None:
        """Map live dashboard state (thinking, speaking/talking, hearing, idle) to Kazuha."""
        mapped = "idle"
        if web_state in ("thinking", "writing"):
            mapped = "think"
        elif web_state in ("speaking", "talking", "reading"):
            mapped = "talk"
        if mapped == self.app_state:
            return
        self.app_state = mapped
        if mapped != "idle":
            self.last_interaction = time.monotonic()
            if self.phys_mode == "ground" and time.monotonic() >= self.manual_lock_until:
                self.set_animation(mapped, reset=True)
                self._schedule_next_tick(force_fast=False)
        elif self.phys_mode == "ground" and time.monotonic() >= self.manual_lock_until:
            if self.current_anim in ("think", "talk", "sleep"):
                self.set_animation("idle", reset=True)
                self._schedule_next_tick(force_fast=False)

    def _wind_jump_dy(self, elapsed_ms: float) -> int:
        """5-phase Chihayaburu E skill vertical trajectory: prepare -> ascend -> apex -> descend -> land."""
        if elapsed_ms < 220.0:
            return 0
        if elapsed_ms < 410.0:
            t = (elapsed_ms - 220.0) / 190.0
            eased = 1.0 - (1.0 - t) * (1.0 - t)
            return -int(round(self.jump_height * eased))
        if elapsed_ms < 540.0:
            t = (elapsed_ms - 410.0) / 130.0
            bob = math.sin(t * math.pi) * 4.0
            return -int(round(self.jump_height + bob))
        if elapsed_ms < 1120.0:
            t = (elapsed_ms - 540.0) / 580.0
            eased = 1.0 - (t * t)
            return -int(round(self.jump_height * max(0.0, eased)))
        return 0

    def step_physics(self, dt_sec: float) -> None:
        if self._dragging:
            return
        now = time.monotonic()
        area = self._work_area_for()
        min_x = area.left()
        max_x = max(min_x, area.right() - self._size_px + 1)
        floor_y = area.bottom() - self._size_px + 1
        top_y = area.top()

        if self.phys_mode == "wind_jump":
            self.phys_elapsed += dt_sec * 1000.0
            dy = self._wind_jump_dy(self.phys_elapsed)
            target_y = max(top_y, min(floor_y, self.jump_base_y + dy))
            if self.y() != target_y:
                self.move(self.x(), target_y)
            if self.phys_elapsed >= 1420.0:
                self.phys_mode = "fall" if self.y() < floor_y else "ground"
                self.vy = 0.0
                self.set_animation("fall" if self.phys_mode == "fall" else "idle", reset=True)
                self._save_position()
                self._schedule_next_tick(force_fast=False)
            return

        if self.phys_mode == "fall":
            self.vy = min(300.0, self.vy + 650.0 * dt_sec)
            ny = int(round(self.y() + self.vy * dt_sec))
            if ny >= floor_y:
                self.move(self.x(), floor_y)
                self.phys_mode = "ground"
                self.vy = 0.0
                self.set_animation("idle", reset=True)
                self._save_position()
                self._schedule_next_tick(force_fast=False)
            else:
                self.move(self.x(), ny)
            return

        if self.phys_mode == "glide":
            self.phys_elapsed += dt_sec
            nx = int(round(self.x() + self.vx * dt_sec))
            if nx <= min_x:
                nx = min_x
                self.vx = abs(self.vx)
                self.facing_left = False
            elif nx >= max_x:
                nx = max_x
                self.vx = -abs(self.vx)
                self.facing_left = True
            ny = int(round(self.y() + self.vy * dt_sec))
            if ny >= floor_y:
                self.move(nx, floor_y)
                self.phys_mode = "ground"
                self.vx = 0.0
                self.vy = 0.0
                self.set_animation("idle", reset=True)
                self._save_position()
                self._schedule_next_tick(force_fast=False)
            else:
                self.move(nx, ny)
            return

        if self.phys_mode == "plunge":
            self.phys_elapsed += dt_sec
            if self.phys_elapsed > 0.12:
                self.vy = min(1950.0, self.vy + 3600.0 * dt_sec)
                ny = int(round(self.y() + self.vy * dt_sec))
                if ny >= floor_y:
                    self.move(self.x(), floor_y)
                    self.phys_mode = "ground"
                    self.vy = 0.0
                    self.set_animation("idle", reset=True)
                    self._save_position()
                    self._schedule_next_tick(force_fast=False)
                else:
                    self.move(self.x(), ny)
            return

        if self.phys_mode == "climb":
            self.phys_elapsed += dt_sec
            ny = max(top_y, int(round(self.y() + self.vy * dt_sec)))
            self.move(self.x(), ny)
            if self.phys_elapsed >= 0.8:
                self.phys_mode = "fall"
                self.vy = 0.0
                self.set_animation("fall", reset=True)
            return

        if self.phys_mode in ("walk", "run"):
            nx = int(round(self.x() + self.vx * dt_sec))
            if nx <= min_x:
                nx = min_x
                self.vx = abs(self.vx)
                self.facing_left = False
            elif nx >= max_x:
                nx = max_x
                self.vx = -abs(self.vx)
                self.facing_left = True
            self.move(nx, floor_y)
            if now >= self.walk_stop_at:
                self.phys_mode = "ground"
                self.vx = 0.0
                self.set_animation(self.app_state if self.app_state != "idle" else "idle", reset=True)
                self._save_position()
                self._schedule_next_tick(force_fast=False)
            return

        # Autonomous idle behaviors (leaf_flute, short stroll, Chihayaburu hop, sleep)
        if self.app_state != "idle" or now < self.manual_lock_until:
            return
        if self.current_anim == "leaf_flute" and now - self.last_interaction > 5.0 and now >= self.next_auto_at - 4.0:
            self.set_animation("idle", reset=True)
            self._schedule_next_tick(force_fast=False)
        if self._autonomous and now - self.last_interaction > 75.0 and self.current_anim != "sleep":
            self.set_animation("sleep", reset=True)
            self._schedule_next_tick(force_fast=False)
            return
        if self._autonomous and now >= self.next_auto_at and self.current_anim == "idle":
            self.next_auto_at = now + random.uniform(14.0, 26.0)
            choice = random.random()
            if choice < 0.35:
                self.play_action("walk", manual=False)
            elif choice < 0.62:
                self.set_animation("leaf_flute", reset=True)
                self.last_interaction = now
                self._schedule_next_tick(force_fast=False)
            elif choice < 0.82:
                self.play_action("wind_jump", manual=False)
            else:
                self.play_action("run", manual=False)

    def _on_tick(self) -> None:
        now = time.monotonic()
        elapsed_sec = max(0.0, min(0.5, now - self._last_tick))
        dt_sec = min(0.05, elapsed_sec)
        self._last_tick = now

        spec = self.bank.animations.get(self.current_anim) or self.bank.animations["idle"]
        durations = spec["duration_ms"]
        self.frame_elapsed_ms += elapsed_sec * 1000.0
        cur_dur = durations[self.frame_idx % len(durations)]
        if self.frame_elapsed_ms >= cur_dur:
            self.frame_elapsed_ms -= cur_dur
            nxt_idx = self.frame_idx + 1
            if nxt_idx >= len(durations):
                if spec["loop"]:
                    self.frame_idx = 0
                elif self.phys_mode == "ground":
                    nxt_anim = spec.get("next") or "idle"
                    if self.app_state != "idle":
                        nxt_anim = self.app_state
                    self.set_animation(nxt_anim, reset=True)
                else:
                    self.frame_idx = len(durations) - 1
            else:
                self.frame_idx = nxt_idx
            self.update()

        self.step_physics(dt_sec)
        if self._mascot_style == "hologram":
            speed = 88.0 if self.app_state in ("think", "talk") else 32.0
            self._holo_angle = (self._holo_angle + dt_sec * speed) % 360.0
            self.update()
        self._schedule_next_tick(force_fast=(self.phys_mode != "ground" or self._mascot_style == "hologram"))

    def _current_scaled_pixmap(self) -> QPixmap | None:
        key = (self.current_anim, self.frame_idx, self._size_px, self.facing_left)
        cached = self._scaled_cache.get(key)
        if cached is not None:
            return cached
        raw = self.bank.get_frame(self.current_anim, self.frame_idx)
        if raw is None:
            return None
        if self.facing_left:
            raw = raw.transformed(QTransform().scale(-1, 1), Qt.TransformationMode.FastTransformation)
        scaled = raw.scaled(
            self._size_px,
            self._size_px,
            Qt.AspectRatioMode.KeepAspectRatio,
            Qt.TransformationMode.FastTransformation,
        )
        self._scaled_cache[key] = scaled
        return scaled

    def set_mascot_style(self, style: str) -> None:
        clean = "hologram" if style == "hologram" else "kazuha"
        if clean == self._mascot_style:
            return
        self._mascot_style = clean
        self.cfg["mascot_style"] = clean
        save_desktop_config(self.cfg_path, self.cfg)
        self._schedule_next_tick(force_fast=(clean == "hologram"))
        self.update()

    def _draw_hologram_core(self, painter: QPainter) -> None:
        painter.setRenderHint(QPainter.RenderHint.Antialiasing, True)
        w = float(self.width())
        h = float(self.height())
        cx, cy = w * 0.5, h * 0.52
        rad = min(w, h) * 0.40

        if self.app_state == "think":
            accent = QColor("#ff9e2c")
        elif self.app_state == "talk":
            accent = QColor("#2ee6a6")
        else:
            accent = QColor("#00e5ff")

        grad = QRadialGradient(QPointF(cx, cy), rad)
        bg_inner = QColor(accent.red(), accent.green(), accent.blue(), 64)
        grad.setColorAt(0.0, bg_inner)
        grad.setColorAt(0.68, QColor(7, 16, 32, 228))
        grad.setColorAt(1.0, QColor(5, 10, 20, 0))
        painter.setBrush(grad)
        painter.setPen(Qt.PenStyle.NoPen)
        painter.drawEllipse(QPointF(cx, cy), rad, rad)

        pen_outer = QPen(QColor(accent.red(), accent.green(), accent.blue(), 175), 1.6)
        painter.setPen(pen_outer)
        painter.setBrush(Qt.BrushStyle.NoBrush)
        painter.drawEllipse(QPointF(cx, cy), rad * 0.90, rad * 0.90)

        arc_r = rad * 0.72
        arc_rect = QRectF(cx - arc_r, cy - arc_r, arc_r * 2, arc_r * 2)
        seg_pen = QPen(accent, max(2.0, rad * 0.09), Qt.PenStyle.SolidLine, Qt.PenCapStyle.FlatCap)
        painter.setPen(seg_pen)
        for i in range(12):
            ang = int(round((i * 30.0 + self._holo_angle) * 16.0))
            painter.drawArc(arc_rect, ang, 16 * 18)

        in_r = rad * 0.48
        in_rect = QRectF(cx - in_r, cy - in_r, in_r * 2, in_r * 2)
        in_pen = QPen(
            QColor(255, 158, 44, 185) if self.app_state == "think" else QColor(180, 246, 255, 205),
            1.5,
        )
        painter.setPen(in_pen)
        for i in range(4):
            ang = int(round((i * 90.0 - self._holo_angle * 1.4) * 16.0))
            painter.drawArc(in_rect, ang, 16 * 52)

        core_grad = QRadialGradient(QPointF(cx, cy), rad * 0.28)
        core_grad.setColorAt(0.0, QColor(240, 252, 255, 245))
        core_grad.setColorAt(0.55, QColor(accent.red(), accent.green(), accent.blue(), 185))
        core_grad.setColorAt(1.0, QColor(accent.red(), accent.green(), accent.blue(), 0))
        painter.setBrush(core_grad)
        painter.setPen(Qt.PenStyle.NoPen)
        painter.drawEllipse(QPointF(cx, cy), rad * 0.28, rad * 0.28)

        font = QFont("Consolas", max(7, int(rad * 0.16)), QFont.Weight.Bold)
        painter.setFont(font)
        painter.setPen(QColor(225, 246, 255, 230))
        painter.drawText(
            QRectF(cx - rad * 0.5, cy + rad * 0.50, rad, rad * 0.34),
            Qt.AlignmentFlag.AlignCenter,
            "LUNAX",
        )

    def paintEvent(self, _event: Any) -> None:
        if self._mascot_style == "hologram":
            painter = QPainter(self)
            self._draw_hologram_core(painter)
            return
        pix = self._current_scaled_pixmap()
        if pix is None:
            return
        painter = QPainter(self)
        painter.setRenderHint(QPainter.RenderHint.SmoothPixmapTransform, False)
        x = (self.width() - pix.width()) // 2
        y = self.height() - pix.height()
        painter.drawPixmap(x, y, pix)

    def mousePressEvent(self, event: Any) -> None:
        self.last_interaction = time.monotonic()
        if self.current_anim == "sleep":
            self.set_animation("idle", reset=True)
        if event.button() == Qt.MouseButton.LeftButton:
            self._dragging = True
            self._drag_offset = event.globalPosition().toPoint() - self.frameGeometry().topLeft()
            self.vx = 0.0
            self.vy = 0.0
            self.phys_mode = "ground"
            self._schedule_next_tick(force_fast=True)
            event.accept()

    def mouseMoveEvent(self, event: Any) -> None:
        if self._dragging and (event.buttons() & Qt.MouseButton.LeftButton):
            target = event.globalPosition().toPoint() - self._drag_offset
            if target.x() < self.x():
                self.facing_left = True
            elif target.x() > self.x():
                self.facing_left = False
            self.move(target)
            event.accept()

    def mouseReleaseEvent(self, event: Any) -> None:
        if event.button() == Qt.MouseButton.LeftButton and self._dragging:
            self._dragging = False
            self.last_interaction = time.monotonic()
            floor_y = self.ground_y()
            if self.y() < floor_y - 6:
                self.play_action("fall", manual=True)
            else:
                self.move(self.x(), floor_y)
                self._save_position()
                self._schedule_next_tick(force_fast=False)
            event.accept()

    def mouseDoubleClickEvent(self, event: Any) -> None:
        if event.button() == Qt.MouseButton.LeftButton:
            self.play_action("wind_jump", manual=True)
            self.open_window_requested.emit()
            event.accept()

    def contextMenuEvent(self, event: Any) -> None:
        menu = QMenu(self)
        act_open = menu.addAction("Lunax Penceresini Aç")
        act_open.triggered.connect(self.open_window_requested.emit)
        menu.addSeparator()

        anim_menu = menu.addMenu("Hareket Önizle (13 Animasyon)")
        for anim_key in self.bank.animations:
            label = ANIMATION_LABELS_TR.get(anim_key, anim_key)
            act = anim_menu.addAction(label)
            act.triggered.connect(lambda _=False, k=anim_key: self.play_action(k, manual=True))

        size_menu = menu.addMenu(f"Maskot Boyutu ({self._size_px} px)")
        grp = QActionGroup(size_menu)
        for label, px in SIZE_PRESETS:
            act = size_menu.addAction(label)
            act.setCheckable(True)
            if abs(self._size_px - px) <= 8:
                act.setChecked(True)
            grp.addAction(act)
            act.triggered.connect(lambda _=False, val=px: self.set_size_px(val))

        act_auto = menu.addAction("Otonom Dolaş ve Tepki Ver")
        act_auto.setCheckable(True)
        act_auto.setChecked(self._autonomous)
        act_auto.toggled.connect(self._toggle_autonomous)

        act_top = menu.addAction("Her Zaman Üstte Tut")
        act_top.setCheckable(True)
        act_top.setChecked(self._always_on_top)
        act_top.toggled.connect(self._toggle_always_on_top)

        act_holo = menu.addAction("Hologram Çekirdek Modu")
        act_holo.setCheckable(True)
        act_holo.setChecked(self._mascot_style == "hologram")
        act_holo.toggled.connect(lambda checked: self.set_mascot_style("hologram" if checked else "kazuha"))

        menu.addSeparator()
        act_hide = menu.addAction("Maskotu Gizle")
        act_hide.triggered.connect(self.hide_requested.emit)

        menu.exec(event.globalPos())

    def _toggle_autonomous(self, checked: bool) -> None:
        self._autonomous = bool(checked)
        self.cfg["autonomous"] = self._autonomous
        save_desktop_config(self.cfg_path, self.cfg)

    def _toggle_always_on_top(self, checked: bool) -> None:
        self._always_on_top = bool(checked)
        self.cfg["always_on_top"] = self._always_on_top
        save_desktop_config(self.cfg_path, self.cfg)
        self._apply_window_flags(show_now=True)


class _MiniArcGauge(QWidget):
    """Animated miniature Arc Reactor gauge for the floating Lunax Top HUD."""

    def __init__(self, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self.setFixedSize(26, 26)
        self._angle = 0.0
        self._state = "idle"
        self._timer = QTimer(self)
        self._timer.timeout.connect(self._step)
        self._timer.start(45)

    def set_state(self, state: str) -> None:
        self._state = state or "idle"
        self.update()

    def _step(self) -> None:
        step = (
            11.0
            if self._state in ("thinking", "writing", "speaking", "talking", "listening", "reconnecting", "connecting")
            else 3.5
        )
        self._angle = (self._angle + step) % 360.0
        if self.isVisible():
            self.update()

    def paintEvent(self, _event: Any) -> None:
        painter = QPainter(self)
        painter.setRenderHint(QPainter.RenderHint.Antialiasing, True)
        if self._state in ("estop", "alert", "error"):
            accent = QColor("#ff3b4e")
        elif self._state in ("clutch", "thinking", "writing", "reconnecting", "connecting", "waiting", "paused", "offline"):
            accent = QColor("#ff9e2c")
        elif self._state in ("speaking", "talking"):
            accent = QColor("#2ee6a6")
        else:
            accent = QColor("#00e5ff")
        cx, cy, r = 13.0, 13.0, 10.0
        painter.setPen(QPen(QColor(accent.red(), accent.green(), accent.blue(), 110), 1.2))
        painter.drawEllipse(QPointF(cx, cy), r, r)
        painter.setPen(QPen(accent, 2.1, Qt.PenStyle.SolidLine, Qt.PenCapStyle.FlatCap))
        rect = QRectF(cx - 7.5, cy - 7.5, 15.0, 15.0)
        for i in range(6):
            painter.drawArc(rect, int((i * 60 + self._angle) * 16), 16 * 34)
        painter.setBrush(QColor(232, 252, 255, 240))
        painter.setPen(Qt.PenStyle.NoPen)
        painter.drawEllipse(QPointF(cx, cy), 3.0, 3.0)


class LunaxTopHudOverlay(QWidget):
    """Always-on-top compact obsidian Lunax command bar pinned at screen top."""

    open_window_requested = Signal()
    wake_requested = Signal()
    estop_requested = Signal()
    hide_requested = Signal()

    _STATE_LABELS = {
        "idle": "HAZIR",
        "listening": "DİNLİYOR",
        "hearing": "DİNLİYOR",
        "thinking": "DÜŞÜNÜYOR",
        "writing": "YAZIYOR",
        "speaking": "KONUŞUYOR",
        "talking": "KONUŞUYOR",
        "gesture": "EL KONTROLÜ",
        "clutch": "DEBRİYAJ",
        "connecting": "BAĞLANIYOR",
        "reconnecting": "BAĞLANIYOR",
        "waiting": "BEKLİYOR",
        "paused": "DURAKLATILDI",
        "error": "HATA",
        "offline": "ÇEVRİMDIŞI",
        "estop": "ACİL DURUM",
        "alert": "UYARI",
    }

    def __init__(self, cfg: dict[str, Any], cfg_path: Path) -> None:
        super().__init__(None)
        self.cfg = cfg
        self.cfg_path = cfg_path
        self._state = "idle"
        self._fg_title = ""
        self._feedback_until = 0.0
        self._dragging = False
        self._drag_offset = QPoint()

        self.setAttribute(Qt.WidgetAttribute.WA_TranslucentBackground, True)
        self.setAttribute(Qt.WidgetAttribute.WA_NoSystemBackground, True)
        self.setWindowTitle("Lunax HUD")
        self.setWindowFlags(
            Qt.WindowType.FramelessWindowHint
            | Qt.WindowType.Tool
            | Qt.WindowType.WindowStaysOnTopHint
            | Qt.WindowType.WindowDoesNotAcceptFocus
        )
        self.setFixedSize(404, 42)

        layout = QHBoxLayout(self)
        layout.setContentsMargins(10, 5, 10, 5)
        layout.setSpacing(8)

        self.gauge = _MiniArcGauge(self)
        layout.addWidget(self.gauge)

        self.status_lbl = QLabel("Lunax // HAZIR", self)
        self.status_lbl.setStyleSheet(
            "color: #d9f7ff; font: 700 10.5px 'Consolas', 'Segoe UI', sans-serif;"
            "background: transparent; letter-spacing: 0.6px;"
        )
        self.status_lbl.setMinimumWidth(148)
        self.status_lbl.setToolTip("Lunax Komuta Çubuğu — Hazır")
        layout.addWidget(self.status_lbl, 1)

        btn_css = (
            "QPushButton { background: rgba(0,229,255,0.12); color: #9ff4ff;"
            " border: 1px solid rgba(0,229,255,0.34); border-radius: 6px;"
            " padding: 3px 8px; font: 600 10px 'Segoe UI', sans-serif; }"
            "QPushButton:hover { background: rgba(0,229,255,0.24); }"
        )
        self.btn_open = QPushButton("Panel", self)
        self.btn_open.setStyleSheet(btn_css)
        self.btn_open.clicked.connect(self.open_window_requested.emit)
        layout.addWidget(self.btn_open)

        self.btn_wake = QPushButton("Dinle", self)
        self.btn_wake.setStyleSheet(btn_css)
        self.btn_wake.clicked.connect(self.wake_requested.emit)
        layout.addWidget(self.btn_wake)

        self.btn_estop = QPushButton("DUR", self)
        self.btn_estop.setStyleSheet(
            "QPushButton { background: rgba(255,59,78,0.18); color: #ffb3bc;"
            " border: 1px solid rgba(255,59,78,0.48); border-radius: 6px;"
            " padding: 3px 8px; font: 700 10px 'Segoe UI', sans-serif; }"
            "QPushButton:hover { background: rgba(255,59,78,0.34); color: #fff; }"
        )
        self.btn_estop.clicked.connect(self.estop_requested.emit)
        layout.addWidget(self.btn_estop)

        self._restore_position()

    def _restore_position(self) -> None:
        screen = QGuiApplication.primaryScreen()
        area = screen.availableGeometry() if screen else QRect(0, 0, 1920, 1080)
        hx = self.cfg.get("hud_x")
        hy = self.cfg.get("hud_y")
        if isinstance(hx, int) and isinstance(hy, int):
            cx = max(area.left(), min(area.right() - self.width() + 1, hx))
            cy = max(area.top(), min(area.bottom() - self.height() + 1, hy))
            self.move(cx, cy)
            return
        self.move(area.left() + max(0, (area.width() - self.width()) // 2), area.top() + 8)

    def show_action_feedback(self, action_name: str, ok: bool, detail: str) -> None:
        """Surface action results or auth/network errors directly on the HUD tooltip and status."""
        self._feedback_until = time.monotonic() + (3.5 if not ok else 2.0)
        tip = detail or (f"{action_name}: başarılı" if ok else f"{action_name}: hata")
        self.setToolTip(tip)
        self.status_lbl.setToolTip(tip)
        if not ok:
            self._apply_visual_state("error", f"Lunax // HATA · {action_name}")
        elif action_name.lower() == "estop":
            self._apply_visual_state("estop", "Lunax // ACİL DURUM")
        elif action_name.lower() == "wake":
            self._apply_visual_state("listening", "Lunax // DİNLİYOR")

    def _apply_visual_state(self, st: str, txt: str) -> None:
        self._state = st
        self.gauge.set_state(st)
        self.status_lbl.setText(txt)
        if st in ("estop", "alert", "error"):
            self.status_lbl.setStyleSheet(
                "color: #ff9ba5; font: 700 10.5px 'Consolas', sans-serif; background: transparent;"
            )
        elif st in ("clutch", "thinking", "writing", "reconnecting", "connecting", "waiting", "paused", "offline"):
            self.status_lbl.setStyleSheet(
                "color: #ffd18a; font: 700 10.5px 'Consolas', sans-serif; background: transparent;"
            )
        else:
            self.status_lbl.setStyleSheet(
                "color: #d9f7ff; font: 700 10.5px 'Consolas', sans-serif; background: transparent;"
            )
        self.update()

    def update_telemetry(self, state: str, fg_title: str = "") -> None:
        if time.monotonic() < self._feedback_until:
            return
        st = (state or "idle").strip().lower()
        self._fg_title = (fg_title or "").strip()
        tag = self._STATE_LABELS.get(st, st.upper())
        txt = f"Lunax // {tag}" + (f" · {self._fg_title[:20]}" if self._fg_title else "")
        self._apply_visual_state(st, txt)

    def paintEvent(self, _event: Any) -> None:
        painter = QPainter(self)
        painter.setRenderHint(QPainter.RenderHint.Antialiasing, True)
        rect = QRectF(1.0, 1.0, self.width() - 2.0, self.height() - 2.0)
        painter.setBrush(QColor(5, 10, 20, 224))
        if self._state in ("estop", "alert", "error"):
            border = QColor(255, 59, 78, 170)
        elif self._state in ("clutch", "thinking", "writing", "reconnecting", "connecting", "waiting", "paused", "offline"):
            border = QColor(255, 158, 44, 155)
        else:
            border = QColor(0, 229, 255, 130)
        painter.setPen(QPen(border, 1.2))
        painter.drawRoundedRect(rect, 12.0, 12.0)

    def mousePressEvent(self, event: Any) -> None:
        if event.button() == Qt.MouseButton.LeftButton:
            self._dragging = True
            self._drag_offset = event.globalPosition().toPoint() - self.frameGeometry().topLeft()
            event.accept()

    def mouseMoveEvent(self, event: Any) -> None:
        if self._dragging and (event.buttons() & Qt.MouseButton.LeftButton):
            self.move(event.globalPosition().toPoint() - self._drag_offset)
            event.accept()

    def mouseReleaseEvent(self, event: Any) -> None:
        if self._dragging and event.button() == Qt.MouseButton.LeftButton:
            self._dragging = False
            self.cfg["hud_x"] = self.x()
            self.cfg["hud_y"] = self.y()
            save_desktop_config(self.cfg_path, self.cfg)
            event.accept()

    def mouseDoubleClickEvent(self, event: Any) -> None:
        if event.button() == Qt.MouseButton.LeftButton:
            self.open_window_requested.emit()
            event.accept()

    def contextMenuEvent(self, event: Any) -> None:
        menu = QMenu(self)
        act_open = menu.addAction("Lunax Penceresini Aç (Ctrl+Alt+Space)")
        act_open.triggered.connect(self.open_window_requested.emit)
        act_hide = menu.addAction("Üst HUD'u Gizle")
        act_hide.triggered.connect(self.hide_requested.emit)
        menu.exec(event.globalPos())


# Backwards-compatible class alias
JarvisTopHudOverlay = LunaxTopHudOverlay


class GlobalHotkeyFilter(QAbstractNativeEventFilter):
    """Captures Windows WM_HOTKEY (Ctrl+Alt+Space) to summon Lunax anywhere."""

    WM_HOTKEY = 0x0312
    HOTKEY_ID = 0x5245
    MOD_ALT = 0x0001
    MOD_CONTROL = 0x0002
    VK_SPACE = 0x20

    def __init__(self, on_trigger: Any) -> None:
        super().__init__()
        self._on_trigger = on_trigger
        self._registered = False
        if sys.platform == "win32":
            try:
                self._registered = bool(
                    ctypes.windll.user32.RegisterHotKey(
                        None,
                        self.HOTKEY_ID,
                        self.MOD_CONTROL | self.MOD_ALT,
                        self.VK_SPACE,
                    )
                )
            except Exception:
                self._registered = False

    def unregister(self) -> None:
        if self._registered and sys.platform == "win32":
            try:
                ctypes.windll.user32.UnregisterHotKey(None, self.HOTKEY_ID)
            except Exception:
                pass
            self._registered = False

    def nativeEventFilter(self, eventType: Any, message: Any) -> tuple[bool, int]:
        if self._registered and sys.platform == "win32":
            try:
                import ctypes.wintypes

                msg = ctypes.wintypes.MSG.from_address(int(message))
                if msg.message == self.WM_HOTKEY and msg.wParam == self.HOTKEY_ID:
                    self._on_trigger()
                    return True, 0
            except Exception:
                pass
        return False, 0


class LunaxWebPage(QWebEnginePage):
    """Hardened WebEnginePage allowing ONLY localhost audio/video capture & notifications."""

    def __init__(self, profile: QWebEngineProfile, base_url: str, parent: QWidget | None = None) -> None:
        super().__init__(profile, parent)
        self.base_url = base_url
        self.featurePermissionRequested.connect(self._on_feature_permission)

    @staticmethod
    def is_feature_allowed(origin: QUrl, feature: QWebEnginePage.Feature) -> bool:
        scheme = (origin.scheme() or "").lower()
        host = (origin.host() or "").lower()
        return (
            scheme in ("http", "https")
            and host in _LOCALHOST_HOSTS
            and feature in _ALLOWED_LOCAL_WEB_FEATURES
        )

    def _on_feature_permission(self, origin: QUrl, feature: QWebEnginePage.Feature) -> None:
        if self.is_feature_allowed(origin, feature):
            self.setFeaturePermission(
                origin,
                feature,
                QWebEnginePage.PermissionPolicy.PermissionGrantedByUser,
            )
        else:
            logger.info("Denied web feature %s for origin %s", feature, origin.toString())
            self.setFeaturePermission(
                origin,
                feature,
                QWebEnginePage.PermissionPolicy.PermissionDeniedByUser,
            )

    def javaScriptAlert(self, _security_origin: QUrl, msg: str) -> None:
        safe_msg = json.dumps(str(msg or ""))
        self.runJavaScript(
            f"""(() => {{
                const id = '__lunax_desktop_toast';
                let el = document.getElementById(id);
                if (!el) {{
                    el = document.createElement('div');
                    el.id = id;
                    el.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:2147483647;'
                        + 'max-width:380px;background:rgba(17,19,24,0.96);color:#f3f4f6;'
                        + 'border:1px solid rgba(255,255,255,0.16);border-radius:10px;'
                        + 'padding:10px 14px;font:13px/1.45 "Segoe UI",sans-serif;'
                        + 'box-shadow:0 10px 30px rgba(0,0,0,0.45);transition:opacity .25s ease;';
                    document.body && document.body.appendChild(el);
                }}
                el.textContent = {safe_msg};
                el.style.opacity = '1';
                clearTimeout(window.__lunaxToastTimer);
                window.__lunaxToastTimer = setTimeout(() => {{ if (el) el.style.opacity = '0'; }}, 4200);
            }})();"""
        )

    def createWindow(self, _win_type: QWebEnginePage.WebWindowType) -> QWebEnginePage:
        return LunaxExternalRedirectPage(self.profile(), self)


class LunaxExternalRedirectPage(QWebEnginePage):
    """Captures external target=_blank navigations and hands safe http(s) URLs to OS browser."""

    def acceptNavigationRequest(self, url: QUrl, _nav_type: Any, _is_main: bool) -> bool:
        if (url.scheme() or "").lower() in ("http", "https"):
            QDesktopServices.openUrl(url)
        self.deleteLater()
        return False


# Backwards-compatible page aliases
ReiWebPage = LunaxWebPage
ReiExternalRedirectPage = LunaxExternalRedirectPage


class _ServerWatchdogBridge(QObject):
    """Marshals background server health checks, restarts, and HUD feedback onto Qt UI thread."""

    health_checked = Signal(bool)
    recover_requested = Signal()
    action_feedback = Signal(str, bool, str)


class LunaxDesktopApp:
    """Coordinates backend server lifecycle, WebEngine window, system tray, HUD, and Kazuha mascot."""

    def __init__(self, app: QApplication, bank: KazuhaSpriteBank | None, headless_smoke: bool = False) -> None:
        self.app = app
        self.app_root = resolve_app_root()
        self.data_dir = resolve_data_dir()
        self.cfg_path = self.data_dir / "desktop_mascot.json"
        self.cfg = load_desktop_config(self.cfg_path)
        self.port = (
            os.environ.get("LUNAX_PORT") or os.environ.get("REI_PORT") or "7777"
        ).strip() or "7777"
        self.base_url = f"http://127.0.0.1:{self.port}"
        self.server_proc: subprocess.Popen[Any] | None = None
        self.headless_smoke = headless_smoke
        self._quitting = False
        self._loaded_url = False
        self._load_retries = 0
        self._reverse_attempted = False
        self._recovering = False
        self._watchdog_misses = 0
        self._watchdog_inflight = False

        self.icon = self._load_app_icon()
        self.app.setWindowIcon(self.icon)

        self.window = QMainWindow()
        self.window.setWindowTitle("Lunax")
        self.window.setWindowIcon(self.icon)
        self.window.resize(1280, 840)
        self.window.setMinimumSize(820, 560)
        self.window.setStyleSheet("background-color: #050a14;")

        # Keep HTTP cache separate from persistent cookies/IndexedDB and never call
        # clearHttpCache() synchronously before load(), which stalls Qt6WebEngine at 0%.
        profile_path = str(self.data_dir / "webprofile")
        cache_path = str(self.data_dir / "webcache")
        self.profile = QWebEngineProfile("Lunax", self.window)
        self.profile.setPersistentStoragePath(profile_path)
        self.profile.setCachePath(cache_path)
        self.profile.setHttpCacheType(QWebEngineProfile.HttpCacheType.DiskHttpCache)

        self.view = QWebEngineView(self.window)
        self.view.setStyleSheet("background-color: #050a14;")
        self.page = LunaxWebPage(self.profile, self.base_url, self.view)
        self.page.setBackgroundColor(QColor("#050a14"))
        settings = self.page.settings()
        settings.setAttribute(QWebEngineSettings.WebAttribute.LocalStorageEnabled, True)
        settings.setAttribute(QWebEngineSettings.WebAttribute.PlaybackRequiresUserGesture, False)
        settings.setAttribute(QWebEngineSettings.WebAttribute.JavascriptCanAccessClipboard, True)
        # QtWebEngine has no SpeechRecognizer binder: touching Web Speech API kills the
        # renderer ("bad Mojo message"). Hide it so the dashboard uses its server STT instead.
        no_speech = QWebEngineScript()
        no_speech.setName("lunax-no-web-speech")
        no_speech.setInjectionPoint(QWebEngineScript.InjectionPoint.DocumentCreation)
        no_speech.setWorldId(QWebEngineScript.ScriptWorldId.MainWorld)
        no_speech.setRunsOnSubFrames(True)
        no_speech.setSourceCode(
            "try{delete window.SpeechRecognition;delete window.webkitSpeechRecognition;}catch(e){}"
            "window.SpeechRecognition=undefined;window.webkitSpeechRecognition=undefined;"
        )
        self.page.scripts().insert(no_speech)
        self.page.loadFinished.connect(self._on_load_finished)
        self.page.renderProcessTerminated.connect(self._on_render_terminated)
        self.view.setPage(self.page)
        self.window.setCentralWidget(self.view)
        self.window.closeEvent = self._on_window_close  # type: ignore[method-assign]

        self.mascot: KazuhaDesktopOverlay | None = None
        if bank is not None:
            self.mascot = KazuhaDesktopOverlay(bank, self.cfg, self.cfg_path)
            self.mascot.open_window_requested.connect(self.show_window)
            self.mascot.hide_requested.connect(self.toggle_mascot_visible)

        self.top_hud = LunaxTopHudOverlay(self.cfg, self.cfg_path)
        self.top_hud.open_window_requested.connect(self.show_window)
        self.top_hud.wake_requested.connect(
            lambda: self._post_server_action("/lunax/wake", fallback_path="/rei/wake", action_label="wake")
        )
        self.top_hud.estop_requested.connect(
            lambda: self._post_server_action("/lunax/estop", fallback_path="/rei/estop", action_label="estop")
        )
        self.top_hud.hide_requested.connect(lambda: self.set_hud_visible(False))

        self._hotkey_filter: GlobalHotkeyFilter | None = None
        self.tray: QSystemTrayIcon | None = None
        if not headless_smoke:
            self._setup_tray()
            self._setup_single_instance()
            if sys.platform == "win32":
                self._hotkey_filter = GlobalHotkeyFilter(self._on_global_hotkey)
                self.app.installNativeEventFilter(self._hotkey_filter)

        self._boot_deadline = time.monotonic() + 45.0
        self._boot_timer = QTimer(self.window)
        self._boot_timer.timeout.connect(self._poll_server_ready)

        self._state_timer = QTimer(self.window)
        self._state_timer.timeout.connect(self._poll_web_state)

        self._watchdog_bridge = _ServerWatchdogBridge(self.window)
        self._watchdog_bridge.health_checked.connect(self._on_watchdog_checked)
        self._watchdog_bridge.recover_requested.connect(self._recover_dead_server)
        self._watchdog_bridge.action_feedback.connect(self._on_action_feedback)
        self._watchdog_timer = QTimer(self.window)
        self._watchdog_timer.timeout.connect(self._check_server_health)

    def _load_app_icon(self) -> QIcon:
        for rel in (
            ("dashboard", "mascot", "kazuha.ico"),
            ("packaging", "assets", "rei.ico"),
            ("dashboard", "logo.png"),
            ("dashboard", "mascot", "portrait.png"),
        ):
            p = find_asset(*rel)
            if p.exists():
                ico = QIcon(str(p))
                if not ico.isNull():
                    return ico
        return QIcon()

    def _setup_tray(self) -> None:
        if not QSystemTrayIcon.isSystemTrayAvailable():
            return
        self.tray = QSystemTrayIcon(self.icon, self.app)
        self.tray.setToolTip("Lunax - Masaüstü Asistanı")
        menu = QMenu()
        act_show = menu.addAction("Lunax Penceresini Göster (Ctrl+Alt+Space)")
        act_show.triggered.connect(self.show_window)

        self._act_hud_toggle = menu.addAction("Lunax Üst HUD Göster")
        self._act_hud_toggle.setCheckable(True)
        self._act_hud_toggle.setChecked(self.cfg.get("hud_visible", True))
        self._act_hud_toggle.toggled.connect(self.set_hud_visible)

        self._act_mascot_toggle = menu.addAction("Masaüstü Maskotu Göster")
        self._act_mascot_toggle.setCheckable(True)
        self._act_mascot_toggle.setChecked(self.cfg.get("mascot_visible", True))
        self._act_mascot_toggle.toggled.connect(self.set_mascot_visible)

        self._act_holo_toggle = menu.addAction("Hologram Çekirdek Modu")
        self._act_holo_toggle.setCheckable(True)
        self._act_holo_toggle.setChecked(self.cfg.get("mascot_style") == "hologram")
        self._act_holo_toggle.toggled.connect(lambda checked: self.set_mascot_style("hologram" if checked else "kazuha"))

        act_wind = menu.addAction("Chihayaburu Oynat (E)")
        act_wind.triggered.connect(lambda: self.mascot and self.mascot.play_action("wind_jump", manual=True))

        act_restart_srv = menu.addAction("Sunucuyu Yeniden Başlat")
        act_restart_srv.triggered.connect(self.restart_server)

        menu.addSeparator()
        act_quit_ui = menu.addAction("Uygulamadan Çık (Sunucu Arka Planda Kalsın)")
        act_quit_ui.triggered.connect(lambda: self.quit_all(stop_server=False))

        act_quit_all = menu.addAction("Tamamen Kapat (Sunucu + Maskot)")
        act_quit_all.triggered.connect(lambda: self.quit_all(stop_server=True))

        self.tray.setContextMenu(menu)
        self.tray.activated.connect(self._on_tray_activated)
        self.tray.show()

    def _on_tray_activated(self, reason: QSystemTrayIcon.ActivationReason) -> None:
        if reason in (
            QSystemTrayIcon.ActivationReason.Trigger,
            QSystemTrayIcon.ActivationReason.DoubleClick,
        ):
            self.show_window()

    def _setup_single_instance(self) -> None:
        ipc_name = get_ipc_server_name()
        QLocalServer.removeServer(ipc_name)
        self._ipc = QLocalServer(self.app)
        if self._ipc.listen(ipc_name):
            self._ipc.newConnection.connect(self._on_second_instance)

    def _on_second_instance(self) -> None:
        while self._ipc.hasPendingConnections():
            sock = self._ipc.nextPendingConnection()
            if sock:
                sock.close()
        self.show_window()

    def _on_window_close(self, event: Any) -> None:
        if not self._quitting and self.tray is not None and self.tray.isVisible():
            event.ignore()
            self.window.hide()
            return
        event.accept()

    def show_window(self) -> None:
        self.window.setWindowState(
            (self.window.windowState() & ~Qt.WindowState.WindowMinimized)
            | Qt.WindowState.WindowActive
        )
        self.window.show()
        self.window.raise_()
        self.window.activateWindow()

    def set_mascot_visible(self, visible: bool) -> None:
        if not self.mascot:
            return
        self.cfg["mascot_visible"] = bool(visible)
        save_desktop_config(self.cfg_path, self.cfg)
        if hasattr(self, "_act_mascot_toggle"):
            self._act_mascot_toggle.blockSignals(True)
            self._act_mascot_toggle.setChecked(bool(visible))
            self._act_mascot_toggle.blockSignals(False)
        if visible:
            self.mascot.show()
        else:
            self.mascot.hide()

    def toggle_mascot_visible(self) -> None:
        self.set_mascot_visible(not bool(self.cfg.get("mascot_visible", True)))

    def set_mascot_style(self, style: str) -> None:
        clean = "hologram" if style == "hologram" else "kazuha"
        self.cfg["mascot_style"] = clean
        save_desktop_config(self.cfg_path, self.cfg)
        if hasattr(self, "_act_holo_toggle"):
            self._act_holo_toggle.blockSignals(True)
            self._act_holo_toggle.setChecked(clean == "hologram")
            self._act_holo_toggle.blockSignals(False)
        if self.mascot:
            self.mascot.set_mascot_style(clean)

    def set_hud_visible(self, visible: bool) -> None:
        show = bool(visible)
        self.cfg["hud_visible"] = show
        save_desktop_config(self.cfg_path, self.cfg)
        if hasattr(self, "_act_hud_toggle"):
            self._act_hud_toggle.blockSignals(True)
            self._act_hud_toggle.setChecked(show)
            self._act_hud_toggle.blockSignals(False)
        if self.top_hud:
            if show:
                self.top_hud.show()
            else:
                self.top_hud.hide()

    def _on_global_hotkey(self) -> None:
        if self.window.isVisible() and self.window.isActiveWindow():
            self.window.hide()
        else:
            self.show_window()

    def _resolve_api_token(self) -> str:
        """Resolve local Lunax API token from env, token files, guard module, or loopback endpoint."""
        for env_key in ("LUNAX_TOKEN", "REI_TOKEN"):
            val = os.environ.get(env_key, "").strip()
            if val:
                return val

        token_paths: list[Path] = []
        for env_path in ("LUNAX_TOKEN_FILE", "REI_TOKEN_FILE"):
            raw = os.environ.get(env_path, "").strip()
            if raw:
                token_paths.append(Path(raw))
        token_paths.extend(
            [
                Path.home() / ".lunax" / "token",
                Path.home() / ".rei" / "token",
            ]
        )
        for path in token_paths:
            try:
                if path.is_file():
                    found = path.read_text(encoding="utf-8").strip()
                    if found:
                        return found
            except OSError:
                continue

        root_str = str(self.app_root)
        if root_str not in sys.path:
            sys.path.insert(0, root_str)
        for mod_name in ("lunax.guard", "rei.guard"):
            try:
                mod = __import__(mod_name, fromlist=["token"])
                tok = str(mod.token() or "").strip()
                if tok:
                    return tok
            except Exception:
                continue

        for tok_path in ("/lunax/token", "/rei/token"):
            try:
                with urllib.request.urlopen(f"{self.base_url}{tok_path}", timeout=1.0) as resp:
                    if resp.status == 200:
                        data = json.loads(resp.read().decode("utf-8"))
                        tok = str(data.get("token") or "").strip()
                        if tok:
                            return tok
            except Exception:
                continue
        return ""

    def _on_action_feedback(self, action_name: str, ok: bool, detail: str) -> None:
        if self._quitting or not self.top_hud:
            return
        self.top_hud.show_action_feedback(action_name, ok, detail)

    def _post_server_action(
        self,
        path: str,
        fallback_path: str | None = None,
        action_label: str = "",
    ) -> None:
        label = action_label or path.rsplit("/", 1)[-1]

        def _send_one(target_path: str, tok: str) -> tuple[bool, int, str]:
            headers: dict[str, str] = {"Content-Type": "application/json"}
            if tok:
                headers["Authorization"] = f"Bearer {tok}"
                headers["X-Lunax-Token"] = tok
                headers["X-Rei-Token"] = tok
            req = urllib.request.Request(
                f"{self.base_url}{target_path}",
                data=b"{}",
                method="POST",
                headers=headers,
            )
            try:
                with urllib.request.urlopen(req, timeout=2.0) as resp:
                    return (200 <= resp.status < 300, int(resp.status), f"HTTP {resp.status}")
            except urllib.error.HTTPError as http_err:
                return (False, int(http_err.code), f"HTTP {http_err.code}: {http_err.reason}")
            except Exception as exc:
                return (False, 0, str(exc))

        def _worker() -> None:
            tok = self._resolve_api_token()
            ok, status, detail = _send_one(path, tok)
            if not ok and status in (404, 405) and fallback_path:
                ok, status, detail = _send_one(fallback_path, tok)
            if ok:
                msg = f"Lunax {label} komutu uygulandı ({detail})"
                logger.info("HUD action '%s' succeeded (%s)", label, detail)
            else:
                msg = f"Lunax {label} başarısız: {detail}"
                logger.warning("HUD action '%s' failed on %s: %s", label, path, detail)
            if not self._quitting:
                self._watchdog_bridge.action_feedback.emit(label, ok, msg)

        threading.Thread(target=_worker, daemon=True, name=f"lunax-hud-{label}").start()

    def is_server_up(self) -> bool:
        try:
            with urllib.request.urlopen(f"{self.base_url}/health", timeout=0.6) as resp:
                return resp.status == 200
        except (urllib.error.URLError, TimeoutError, OSError):
            return False

    def _find_server_python(self) -> str | None:
        candidates: list[Path] = [
            self.app_root / ".venv" / "Scripts" / "python.exe",
            Path.cwd() / ".venv" / "Scripts" / "python.exe",
            Path.home() / "Lunax" / ".venv" / "Scripts" / "python.exe",
            Path.home() / "Rei" / ".venv" / "Scripts" / "python.exe",
        ]
        local_app = os.environ.get("LOCALAPPDATA", "").strip()
        if local_app:
            candidates.append(Path(local_app) / "Programs" / "Lunax" / ".venv" / "Scripts" / "python.exe")
            candidates.append(Path(local_app) / "Programs" / "REI" / ".venv" / "Scripts" / "python.exe")
        if not getattr(sys, "frozen", False):
            candidates.append(Path(sys.executable))
        for raw in (shutil.which("python"), shutil.which("py")):
            if raw:
                candidates.append(Path(raw))
        seen: set[str] = set()
        for cand in candidates:
            try:
                resolved = str(cand.resolve())
            except OSError:
                resolved = str(cand)
            if not resolved or resolved in seen:
                continue
            seen.add(resolved)
            low = resolved.lower()
            if "windowsapps" in low:
                continue
            try:
                if cand.is_file() and cand.stat().st_size > 10000:
                    return resolved
            except OSError:
                continue
        return None

    def _start_bundled_server(self, env: dict[str, str]) -> bool:
        """Fallback for standalone EXE installs without external .venv: run main:app in-process."""
        server_dir = str(self.app_root / "server")
        root_dir = str(self.app_root)
        for p in (root_dir, server_dir):
            if os.path.isdir(p) and p not in sys.path:
                sys.path.insert(0, p)
        for k, v in env.items():
            os.environ.setdefault(k, v)
        try:
            import uvicorn
            import main as server_main
        except Exception as exc:
            logger.error("Failed to import bundled server: %s", exc)
            return False

        host = env.get("LUNAX_HOST") or env.get("REI_HOST") or "0.0.0.0"
        port = int(self.port)

        def _serve() -> None:
            try:
                uvicorn.run(server_main.app, host=host, port=port, reload=False, log_level="warning")
            except Exception as exc:
                logger.error("Bundled uvicorn server exited with error: %s", exc)

        threading.Thread(target=_serve, daemon=True, name="lunax-embedded-uvicorn").start()
        return True

    def _spawn_server_process(self) -> None:
        main_py = self.app_root / "server" / "main.py"
        if not main_py.exists():
            alt = self.app_root / "_internal" / "server" / "main.py"
            if alt.exists():
                main_py = alt
        py_exe = self._find_server_python()
        env = dict(os.environ)
        env.setdefault("LUNAX_HOST", env.get("REI_HOST", "0.0.0.0"))
        env.setdefault("REI_HOST", env["LUNAX_HOST"])
        env.setdefault("LUNAX_REQUIRE_LOGIN", env.get("REI_REQUIRE_LOGIN", "0"))
        env.setdefault("REI_REQUIRE_LOGIN", env["LUNAX_REQUIRE_LOGIN"])
        env["LUNAX_PORT"] = str(self.port)
        env["REI_PORT"] = str(self.port)
        started = False
        if main_py.exists() and py_exe:
            log_path = self.app_root / "server" / "lunax.log"
            log_path.parent.mkdir(parents=True, exist_ok=True)
            flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
            try:
                log_file = open(log_path, "ab")
                try:
                    self.server_proc = subprocess.Popen(
                        [py_exe, str(main_py)],
                        cwd=str(main_py.parent.parent),
                        stdout=log_file,
                        stderr=subprocess.STDOUT,
                        env=env,
                        creationflags=flags,
                    )
                finally:
                    log_file.close()
                started = True
            except OSError as exc:
                logger.warning("Could not launch external server process: %s", exc)
                started = False
        if not started:
            self._start_bundled_server(env)

    def _begin_wait_for_server(
        self,
        title: str = "Lunax başlatılıyor...",
        subtitle: str = "Yerel sunucu hazırlanıyor, lütfen bekleyin.",
    ) -> None:
        self.view.setHtml(
            "<html><body style='background:#111318;color:#e5e7eb;font-family:Segoe UI,sans-serif;"
            "display:flex;align-items:center;justify-content:center;height:100vh;margin:0;'>"
            "<div style='text-align:center'>"
            f"<h2 style='margin:0 0 8px 0;font-weight:600;'>{title}</h2>"
            f"<p style='color:#9ca3af;margin:0;'>{subtitle}</p>"
            "</div></body></html>"
        )
        self._boot_deadline = time.monotonic() + 45.0
        self._boot_timer.start(300)

    def ensure_server_started(self) -> None:
        if self.is_server_up():
            self._load_dashboard()
            return
        self._spawn_server_process()
        self._begin_wait_for_server()

    def _check_server_health(self) -> None:
        if self._quitting or self.headless_smoke or self._recovering or self._boot_timer.isActive() or self._watchdog_inflight:
            return
        self._watchdog_inflight = True

        def _worker() -> None:
            up = self.is_server_up()
            if not self._quitting:
                self._watchdog_bridge.health_checked.emit(up)

        threading.Thread(target=_worker, daemon=True, name="lunax-watchdog").start()

    def _on_watchdog_checked(self, up: bool) -> None:
        self._watchdog_inflight = False
        if self._quitting:
            return
        if up:
            self._watchdog_misses = 0
            return
        self._watchdog_misses += 1
        if self.top_hud and self.top_hud.isVisible():
            self.top_hud.update_telemetry("reconnecting")
        if self._watchdog_misses >= 2:
            self._watchdog_misses = 0
            self._recover_dead_server()

    def _recover_dead_server(self) -> None:
        if self._quitting or self._recovering or self.headless_smoke:
            return
        self._recovering = True
        self._loaded_url = False
        self._state_timer.stop()
        if self.top_hud and self.top_hud.isVisible():
            self.top_hud.update_telemetry("reconnecting")
        self._spawn_server_process()
        self._begin_wait_for_server(
            "Lunax sunucusu yeniden başlatılıyor...",
            "Yerel sunucu bağlantısı kesildi; otomatik olarak yeniden başlatılıyor.",
        )

    def _stop_script_path(self) -> Path | None:
        for name in ("stop-lunax.ps1", "stop-rei.ps1"):
            cand = self.app_root / name
            if cand.exists():
                return cand
        return None

    def restart_server(self) -> None:
        if self._quitting or self._recovering:
            return
        self._watchdog_misses = 0

        def _stop_and_trigger() -> None:
            if self.server_proc and self.server_proc.poll() is None:
                try:
                    self.server_proc.terminate()
                    self.server_proc.wait(timeout=3.0)
                except Exception:
                    pass
            stop_ps1 = self._stop_script_path()
            if stop_ps1 is not None:
                try:
                    subprocess.run(
                        ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(stop_ps1)],
                        cwd=str(self.app_root),
                        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                        timeout=6.0,
                        check=False,
                    )
                except Exception:
                    pass
            if not self._quitting:
                self._watchdog_bridge.recover_requested.emit()

        threading.Thread(target=_stop_and_trigger, daemon=True, name="lunax-srv-restart").start()

    def _poll_server_ready(self) -> None:
        if self.is_server_up():
            self._recovering = False
            self._boot_timer.stop()
            self._load_dashboard()
            return
        if time.monotonic() >= self._boot_deadline:
            self._recovering = False
            self._boot_timer.stop()
            self.view.setHtml(
                f"<html><body style='background:#111318;color:#e5e7eb;font-family:Segoe UI,sans-serif;"
                "display:flex;align-items:center;justify-content:center;height:100vh;margin:0;'>"
                "<div style='text-align:center;max-width:480px;padding:24px;'>"
                "<h2 style='margin:0 0 8px 0;'>Lunax Sunucusuna Bağlanılamadı</h2>"
                f"<p style='color:#9ca3af;'>Port {self.port} yanıt vermedi. "
                "Lütfen server/lunax.log dosyasını veya Python .venv kurulumunu kontrol edin.</p>"
                "</div></body></html>"
            )

    def _ensure_usb_reverse(self) -> None:
        """Expose local server port over ADB USB reverse if a phone is connected."""
        if self._reverse_attempted or self.headless_smoke:
            return
        self._reverse_attempted = True

        def _worker() -> None:
            try:
                app_root_str = str(self.app_root)
                if app_root_str not in sys.path:
                    sys.path.insert(0, app_root_str)
                from lunax import android

                android.dispatch({"op": "reverse", "port": int(self.port)})
            except Exception as exc:
                logger.debug("USB reverse skipped/unavailable: %s", exc)

        threading.Thread(target=_worker, daemon=True, name="lunax-adb-reverse").start()

    def _on_load_finished(self, ok: bool) -> None:
        if self._quitting:
            return
        if ok:
            self._load_retries = 0
            self._ensure_usb_reverse()
            return
        if self._load_retries < 2:
            self._load_retries += 1
            QTimer.singleShot(1200, lambda: (not self._quitting) and self.view.load(QUrl(self.base_url)))
            return
        self.view.setHtml(
            f"<html><body style='background:#050a14;color:#e5e7eb;font-family:Segoe UI,sans-serif;"
            "display:flex;align-items:center;justify-content:center;height:100vh;margin:0;'>"
            "<div style='text-align:center;max-width:480px;padding:24px;'>"
            "<h2 style='margin:0 0 8px 0;'>Lunax Arayüzü Yüklenemedi</h2>"
            f"<p style='color:#9ca3af;margin:0 0 14px 0;'>{self.base_url} yanıt vermedi veya yükleme kesildi.</p>"
            f"<a href='{self.base_url}' style='color:#00e5ff;'>Yeniden Dene</a>"
            "</div></body></html>"
        )

    def _on_render_terminated(self, status: QWebEnginePage.RenderProcessTerminationStatus, _code: int) -> None:
        if self._quitting or status == QWebEnginePage.RenderProcessTerminationStatus.NormalTerminationStatus:
            return
        now = time.monotonic()
        self._crash_times = [t for t in getattr(self, "_crash_times", []) if now - t < 60.0] + [now]
        if len(self._crash_times) <= 3:
            QTimer.singleShot(500, lambda: (not self._quitting) and self.view.load(QUrl(self.base_url)))
            return
        self._crash_times = []
        self.view.setHtml(
            "<html><body style='background:#050a14;color:#e5e7eb;font-family:Segoe UI,sans-serif;"
            "display:flex;align-items:center;justify-content:center;height:100vh;margin:0;'>"
            "<div style='text-align:center;max-width:480px;padding:24px;'>"
            "<h2 style='margin:0 0 8px 0;'>Lunax Arayüzü Sürekli Çöküyor</h2>"
            "<p style='color:#9ca3af;margin:0 0 14px 0;'>Sayfa bir dakikada birkaç kez kapandı, yeniden yükleme durduruldu.</p>"
            f"<a href='{self.base_url}' style='color:#00e5ff;'>Yeniden Dene</a>"
            "</div></body></html>"
        )

    def _load_dashboard(self) -> None:
        if self._loaded_url:
            return
        self._loaded_url = True
        self._ensure_usb_reverse()
        self.view.load(QUrl(self.base_url))
        self._state_timer.start(350)
        if not self.headless_smoke:
            self._watchdog_timer.start(5000)

    def _poll_web_state(self) -> None:
        has_overlay = (self.mascot and self.mascot.isVisible()) or (self.top_hud and self.top_hud.isVisible())
        if not has_overlay or not self._loaded_url:
            return
        self.page.runJavaScript(
            "(() => { const core = window.LunaxArcCore || window.ReiArcCore; const a = core && core.state; "
            "const p = document.querySelector('.pet'); return String(a || (p && p.dataset.state) || 'idle'); })()",
            0,
            self._on_web_state,
        )

    def _on_web_state(self, val: Any) -> None:
        st = val if isinstance(val, str) and val else "idle"
        if self.mascot:
            self.mascot.sync_app_state(st)
        if self.top_hud and self.top_hud.isVisible():
            self.top_hud.update_telemetry(st, _foreground_window_title())

    def start(self, minimized: bool = False) -> None:
        if not minimized:
            self.window.show()
        if self.mascot and self.cfg.get("mascot_visible", True):
            self.mascot.show()
        if self.top_hud and self.cfg.get("hud_visible", True):
            self.top_hud.show()
        self.ensure_server_started()

    def quit_all(self, stop_server: bool = False) -> None:
        self._quitting = True
        self._boot_timer.stop()
        self._state_timer.stop()
        self._watchdog_timer.stop()
        if getattr(self, "_hotkey_filter", None) is not None:
            try:
                self.app.removeNativeEventFilter(self._hotkey_filter)
                self._hotkey_filter.unregister()
            except Exception:
                pass
        if stop_server:
            if self.server_proc and self.server_proc.poll() is None:
                self.server_proc.terminate()
            stop_ps1 = self._stop_script_path()
            if stop_ps1 is not None:
                try:
                    subprocess.Popen(
                        ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(stop_ps1)],
                        cwd=str(self.app_root),
                        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                    )
                except OSError:
                    pass
        if self.tray:
            self.tray.hide()
        if self.top_hud:
            self.top_hud.close()
        if self.mascot:
            self.mascot.close()
        self.window.close()
        self.app.quit()


# Backwards-compatible app alias
ReiDesktopApp = LunaxDesktopApp


def notify_running_instance() -> bool:
    for server_name in (get_ipc_server_name(), _get_legacy_ipc_server_name()):
        sock = QLocalSocket()
        sock.connectToServer(server_name)
        if sock.waitForConnected(250):
            sock.write(b"SHOW")
            sock.flush()
            sock.waitForBytesWritten(200)
            sock.close()
            return True
    return False


def run_smoke_test() -> int:
    """Verify manifest, all 13 animations, sizing, Chihayaburu 5-phase arc, permissions, and Qt WebEngine."""
    os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")
    app = QApplication.instance() or QApplication(sys.argv[:1])
    mascot_dir = find_asset("dashboard", "mascot")
    bank = KazuhaSpriteBank(mascot_dir)

    expected_anims = {
        "idle", "walk", "run", "talk", "think", "sleep",
        "wind_jump", "fall", "plunge", "glide", "climb", "burst", "leaf_flute",
    }
    missing = expected_anims - set(bank.animations.keys())
    assert not missing, f"Missing animations: {missing}"
    assert bank.total_frames() == 56, f"Expected 56 frames, got {bank.total_frames()}"

    with tempfile.TemporaryDirectory(prefix="lunax-smoke-", ignore_cleanup_errors=True) as tmp_dir:
        tmp_cfg = Path(tmp_dir) / "_smoke_mascot.json"
        cfg = load_desktop_config(tmp_cfg)
        assert cfg["mascot_size"] == DEFAULT_MASCOT_SIZE == 128
        overlay = KazuhaDesktopOverlay(bank, cfg, tmp_cfg)
        assert overlay.width() == 128 and overlay.height() == 128

        # Verify Chihayaburu (wind_jump) is a finite 5-phase jump that lifts and lands
        overlay.play_action("wind_jump", manual=True)
        ys = []
        for _ in range(36):
            overlay.step_physics(0.045)
            ys.append(overlay.y())
        assert min(ys) < overlay.jump_base_y - 40, "wind_jump must lift Kazuha upward"
        assert overlay.phys_mode == "ground", f"wind_jump must end grounded, got {overlay.phys_mode}"
        assert overlay.current_anim == "idle", f"wind_jump must return to idle, got {overlay.current_anim}"

        # Verify Hologram Core desktop orb mode renders cleanly too
        overlay.set_mascot_style("hologram")
        assert overlay._mascot_style == "hologram"
        overlay.set_mascot_style("kazuha")
        assert overlay._mascot_style == "kazuha"

        # Verify tightened QWebEnginePage permission allowlist
        local_origin = QUrl("http://127.0.0.1:7777/")
        remote_origin = QUrl("https://example.com/")
        assert LunaxWebPage.is_feature_allowed(local_origin, QWebEnginePage.Feature.MediaAudioCapture)
        assert LunaxWebPage.is_feature_allowed(local_origin, QWebEnginePage.Feature.Notifications)
        assert not LunaxWebPage.is_feature_allowed(local_origin, QWebEnginePage.Feature.Geolocation)
        assert not LunaxWebPage.is_feature_allowed(remote_origin, QWebEnginePage.Feature.MediaAudioCapture)

        # Verify WebEngineView + Window + Lunax Top HUD instantiate cleanly
        prev_data_dir = os.environ.get("LUNAX_DATA_DIR")
        os.environ["LUNAX_DATA_DIR"] = tmp_dir
        try:
            win_app = LunaxDesktopApp(app, bank, headless_smoke=True)
            assert win_app.view is not None
            assert win_app.top_hud is not None
            win_app.top_hud.update_telemetry("clutch", "Terminal")
            win_app.quit_all(stop_server=False)
        finally:
            if prev_data_dir is None:
                os.environ.pop("LUNAX_DATA_DIR", None)
            else:
                os.environ["LUNAX_DATA_DIR"] = prev_data_dir

    print(
        f"SMOKE_TEST_OK app={APP_NAME} animations={len(bank.animations)} "
        f"frames={bank.total_frames()} mascot_size={DEFAULT_MASCOT_SIZE}px"
    )
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Lunax Desktop Application")
    parser.add_argument("--smoke-test", action="store_true", help="Run offscreen verification and exit")
    parser.add_argument("--minimized", action="store_true", help="Start minimized to tray with Kazuha mascot")
    args, unknown = parser.parse_known_args()

    if args.smoke_test:
        return run_smoke_test()

    if sys.platform == "win32":
        try:
            ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID(APP_USER_MODEL_ID)
        except Exception:
            pass

    QGuiApplication.setHighDpiScaleFactorRoundingPolicy(
        Qt.HighDpiScaleFactorRoundingPolicy.PassThrough
    )
    app = QApplication([sys.argv[0], *unknown])
    app.setApplicationName(APP_NAME)
    app.setQuitOnLastWindowClosed(False)

    if notify_running_instance():
        return 0

    mascot_dir = find_asset("dashboard", "mascot")
    bank: KazuhaSpriteBank | None = None
    try:
        bank = KazuhaSpriteBank(mascot_dir)
    except Exception as exc:
        QMessageBox.warning(None, "Lunax Maskot", f"Kazuha maskotu yüklenemedi: {exc}")

    controller = LunaxDesktopApp(app, bank, headless_smoke=False)
    controller.start(minimized=args.minimized)
    return app.exec()


if __name__ == "__main__":
    raise SystemExit(main())
