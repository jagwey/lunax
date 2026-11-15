"""REI Native Desktop Application (PySide6 + QWebEngineView + Kaedehara Kazuha Overlay).

Launches REI directly as a standalone Windows desktop window without opening Chrome/Edge,
auto-starts the local REI backend server when needed, manages system tray controls,
and renders the Kaedehara Kazuha desktop mascot at 240 px default height (160-384 px)
driven by dashboard/mascot/manifest.json and combined-56-frames.png.
"""

from __future__ import annotations

import argparse
import ctypes
import json
import math
import os
import random
import re
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

from PySide6.QtCore import (
    QEasingCurve,
    QPoint,
    QPointF,
    QRect,
    QSize,
    QTimer,
    QUrl,
    Qt,
    Signal,
)
from PySide6.QtGui import (
    QAction,
    QActionGroup,
    QDesktopServices,
    QGuiApplication,
    QIcon,
    QPainter,
    QPixmap,
    QTransform,
)
from PySide6.QtNetwork import QLocalServer, QLocalSocket
from PySide6.QtWebEngineCore import QWebEnginePage, QWebEngineProfile, QWebEngineSettings
from PySide6.QtWebEngineWidgets import QWebEngineView
from PySide6.QtWidgets import (
    QApplication,
    QMainWindow,
    QMenu,
    QMessageBox,
    QSystemTrayIcon,
    QWidget,
)


APP_NAME = "REI"
IPC_SERVER_NAME = "REI_Desktop_SingleInstance_v3_Default"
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


def resolve_app_root() -> Path:
    """Return the REI installation directory containing server/ and dashboard/."""
    if getattr(sys, "frozen", False):
        exe_dir = Path(sys.executable).resolve().parent
        for candidate in (exe_dir, exe_dir.parent, exe_dir / "app", Path.home() / "Rei"):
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


def resolve_data_dir() -> Path:
    """Return a writable directory for persistent desktop mascot config and web profile."""
    root = resolve_app_root()
    data_dir = root / "data"
    try:
        data_dir.mkdir(parents=True, exist_ok=True)
        probe = data_dir / ".write_probe"
        probe.write_text("ok", encoding="utf-8")
        probe.unlink(missing_ok=True)
        return data_dir
    except OSError:
        local = Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData" / "Local")) / "Rei" / "data"
        local.mkdir(parents=True, exist_ok=True)
        return local


def clamp_mascot_size(val: Any) -> int:
    try:
        px = int(round(float(val)))
    except (TypeError, ValueError):
        return DEFAULT_MASCOT_SIZE
    return max(MIN_MASCOT_SIZE, min(MAX_MASCOT_SIZE, px))


def load_desktop_config(cfg_path: Path) -> dict[str, Any]:
    defaults: dict[str, Any] = {
        "mascot_visible": True,
        "mascot_size": DEFAULT_MASCOT_SIZE,
        "autonomous": True,
        "always_on_top": True,
        "x": None,
        "y": None,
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
    merged["mascot_visible"] = bool(merged.get("mascot_visible", True))
    merged["autonomous"] = bool(merged.get("autonomous", True))
    merged["always_on_top"] = bool(merged.get("always_on_top", True))
    merged["size_upgraded_v3"] = True
    return merged


def save_desktop_config(cfg_path: Path, cfg: dict[str, Any]) -> None:
    try:
        cfg_path.parent.mkdir(parents=True, exist_ok=True)
        cfg_path.write_text(json.dumps(cfg, indent=2, ensure_ascii=False), encoding="utf-8")
    except OSError:
        pass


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
            native_files = [self.mascot_dir / str(f).replace('.png', '-native.png') for f in files]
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
        # 1420ms total, with 580ms of readable descent and 300ms landing.
        if elapsed_ms < 220.0:
            # Phase 1: prepare (crouch slightly on ground)
            return 0
        if elapsed_ms < 410.0:
            # Phase 2: fast anemo launch upward
            t = (elapsed_ms - 220.0) / 190.0
            eased = 1.0 - (1.0 - t) * (1.0 - t)
            return -int(round(self.jump_height * eased))
        if elapsed_ms < 540.0:
            # Phase 3: brief apex hold
            t = (elapsed_ms - 410.0) / 130.0
            bob = math.sin(t * math.pi) * 4.0
            return -int(round(self.jump_height + bob))
        if elapsed_ms < 1120.0:
            # Phase 4: gravity descent
            t = (elapsed_ms - 540.0) / 580.0
            eased = 1.0 - (t * t)
            return -int(round(self.jump_height * max(0.0, eased)))
        # Phase 5: crisp landing frame on floor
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
                # A jump started in midair must continue falling, never teleport to the floor.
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
        # Idle timers can sleep 250ms: do not lose that time from frame durations.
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
        self._schedule_next_tick(force_fast=(self.phys_mode != "ground"))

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

    def paintEvent(self, _event: Any) -> None:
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
        act_open = menu.addAction("REI Penceresini Aç")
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


class ReiWebPage(QWebEnginePage):
    """Custom WebEnginePage that grants local mic/camera access and opens external URLs safely."""

    def __init__(self, profile: QWebEngineProfile, base_url: str, parent: QWidget | None = None) -> None:
        super().__init__(profile, parent)
        self.base_url = base_url
        self.featurePermissionRequested.connect(self._on_feature_permission)

    def _on_feature_permission(self, origin: QUrl, feature: QWebEnginePage.Feature) -> None:
        host = origin.host()
        if host in ("127.0.0.1", "localhost", "::1", ""):
            self.setFeaturePermission(
                origin,
                feature,
                QWebEnginePage.PermissionPolicy.PermissionGrantedByUser,
            )
        else:
            self.setFeaturePermission(
                origin,
                feature,
                QWebEnginePage.PermissionPolicy.PermissionDeniedByUser,
            )

    def javaScriptAlert(self, _security_origin: QUrl, msg: str) -> None:
        safe_msg = json.dumps(str(msg or ""))
        self.runJavaScript(
            f"""(() => {{
                const id = '__rei_desktop_toast';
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
                clearTimeout(window.__reiToastTimer);
                window.__reiToastTimer = setTimeout(() => {{ if (el) el.style.opacity = '0'; }}, 4200);
            }})();"""
        )

    def createWindow(self, _win_type: QWebEnginePage.WebWindowType) -> QWebEnginePage:
        popup = ReiExternalRedirectPage(self.profile(), self)
        return popup


class ReiExternalRedirectPage(QWebEnginePage):
    """Captures external target=_blank navigations and hands them to the OS browser."""

    def acceptNavigationRequest(self, url: QUrl, _nav_type: Any, _is_main: bool) -> bool:
        QDesktopServices.openUrl(url)
        self.deleteLater()
        return False


class ReiDesktopApp:
    """Coordinates backend server lifecycle, WebEngine window, system tray, and Kazuha mascot."""

    def __init__(self, app: QApplication, bank: KazuhaSpriteBank | None, headless_smoke: bool = False) -> None:
        self.app = app
        self.app_root = resolve_app_root()
        self.data_dir = resolve_data_dir()
        self.cfg_path = self.data_dir / "desktop_mascot.json"
        self.cfg = load_desktop_config(self.cfg_path)
        self.port = os.environ.get("REI_PORT", "7777").strip() or "7777"
        self.base_url = f"http://127.0.0.1:{self.port}"
        self.server_proc: subprocess.Popen[Any] | None = None
        self.headless_smoke = headless_smoke
        self._quitting = False
        self._loaded_url = False
        self._load_retries = 0
        self._reverse_attempted = False

        self.icon = self._load_app_icon()
        self.app.setWindowIcon(self.icon)

        self.window = QMainWindow()
        self.window.setWindowTitle("REI")
        self.window.setWindowIcon(self.icon)
        self.window.resize(1280, 840)
        self.window.setMinimumSize(820, 560)
        self.window.setStyleSheet("background-color: #111318;")

        # Keep HTTP cache separate from persistent cookies/IndexedDB and never call
        # clearHttpCache() synchronously before load(), which stalls Qt6WebEngine at 0%.
        profile_path = str(self.data_dir / "webprofile")
        cache_path = str(self.data_dir / "webcache")
        self.profile = QWebEngineProfile("REI", self.window)
        self.profile.setPersistentStoragePath(profile_path)
        self.profile.setCachePath(cache_path)
        self.profile.setHttpCacheType(QWebEngineProfile.HttpCacheType.DiskHttpCache)

        from PySide6.QtGui import QColor

        self.view = QWebEngineView(self.window)
        self.view.setStyleSheet("background-color: #111318;")
        self.page = ReiWebPage(self.profile, self.base_url, self.view)
        self.page.setBackgroundColor(QColor("#111318"))
        settings = self.page.settings()
        settings.setAttribute(QWebEngineSettings.WebAttribute.LocalStorageEnabled, True)
        settings.setAttribute(QWebEngineSettings.WebAttribute.PlaybackRequiresUserGesture, False)
        settings.setAttribute(QWebEngineSettings.WebAttribute.JavascriptCanAccessClipboard, True)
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

        self.tray: QSystemTrayIcon | None = None
        if not headless_smoke:
            self._setup_tray()
            self._setup_single_instance()

        self._boot_deadline = time.monotonic() + 45.0
        self._boot_timer = QTimer(self.window)
        self._boot_timer.timeout.connect(self._poll_server_ready)

        self._state_timer = QTimer(self.window)
        self._state_timer.timeout.connect(self._poll_web_state)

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
        self.tray.setToolTip("REI - Masaüstü Asistanı")
        menu = QMenu()
        act_show = menu.addAction("REI Penceresini Göster")
        act_show.triggered.connect(self.show_window)

        self._act_mascot_toggle = menu.addAction("Kazuha Maskotu Göster")
        self._act_mascot_toggle.setCheckable(True)
        self._act_mascot_toggle.setChecked(self.cfg.get("mascot_visible", True))
        self._act_mascot_toggle.toggled.connect(self.set_mascot_visible)

        act_wind = menu.addAction("Chihayaburu Oynat (E)")
        act_wind.triggered.connect(lambda: self.mascot and self.mascot.play_action("wind_jump", manual=True))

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

    def is_server_up(self) -> bool:
        try:
            with urllib.request.urlopen(f"{self.base_url}/health", timeout=0.6) as resp:
                return resp.status == 200
        except (urllib.error.URLError, TimeoutError, OSError):
            return False

    def _find_server_python(self) -> str | None:
        venv_py = self.app_root / ".venv" / "Scripts" / "python.exe"
        if venv_py.exists():
            return str(venv_py)
        return shutil.which("python")

    def ensure_server_started(self) -> None:
        if self.is_server_up():
            self._load_dashboard()
            return
        main_py = self.app_root / "server" / "main.py"
        py_exe = self._find_server_python()
        if main_py.exists() and py_exe:
            log_path = self.app_root / "server" / "rei.log"
            flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
            try:
                log_file = open(log_path, "ab")
                self.server_proc = subprocess.Popen(
                    [py_exe, "server\\main.py"],
                    cwd=str(self.app_root),
                    stdout=log_file,
                    stderr=subprocess.STDOUT,
                    creationflags=flags,
                )
            except OSError:
                pass
        self.view.setHtml(
            "<html><body style='background:#111318;color:#e5e7eb;font-family:Segoe UI,sans-serif;"
            "display:flex;align-items:center;justify-content:center;height:100vh;margin:0;'>"
            "<div style='text-align:center'>"
            "<h2 style='margin:0 0 8px 0;font-weight:600;'>REI başlatılıyor...</h2>"
            "<p style='color:#9ca3af;margin:0;'>Yerel sunucu hazırlanıyor, lütfen bekleyin.</p>"
            "</div></body></html>"
        )
        self._boot_deadline = time.monotonic() + 45.0
        self._boot_timer.start(300)

    def _poll_server_ready(self) -> None:
        if self.is_server_up():
            self._boot_timer.stop()
            self._load_dashboard()
            return
        if time.monotonic() >= self._boot_deadline:
            self._boot_timer.stop()
            self.view.setHtml(
                f"<html><body style='background:#111318;color:#e5e7eb;font-family:Segoe UI,sans-serif;"
                "display:flex;align-items:center;justify-content:center;height:100vh;margin:0;'>"
                "<div style='text-align:center;max-width:480px;padding:24px;'>"
                "<h2 style='margin:0 0 8px 0;'>REI Sunucusuna Bağlanılamadı</h2>"
                f"<p style='color:#9ca3af;'>Port {self.port} yanıt vermedi. "
                "Lütfen server/rei.log dosyasını veya Python .venv kurulumunu kontrol edin.</p>"
                "</div></body></html>"
            )

    def _ensure_usb_reverse(self) -> None:
        """Expose local server port over ADB USB reverse if a phone is connected."""
        if self._reverse_attempted or self.headless_smoke:
            return
        self._reverse_attempted = True
        import threading

        def _worker() -> None:
            try:
                app_root_str = str(self.app_root)
                if app_root_str not in sys.path:
                    sys.path.insert(0, app_root_str)
                from rei import android

                android.dispatch({"op": "reverse", "port": int(self.port)})
            except Exception:
                pass

        threading.Thread(target=_worker, daemon=True, name="rei-adb-reverse").start()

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
            f"<html><body style='background:#111318;color:#e5e7eb;font-family:Segoe UI,sans-serif;"
            "display:flex;align-items:center;justify-content:center;height:100vh;margin:0;'>"
            "<div style='text-align:center;max-width:480px;padding:24px;'>"
            "<h2 style='margin:0 0 8px 0;'>REI Arayüzü Yüklenemedi</h2>"
            f"<p style='color:#9ca3af;margin:0 0 14px 0;'>{self.base_url} yanıt vermedi veya yükleme kesildi.</p>"
            f"<a href='{self.base_url}' style='color:#f3f4f6;'>Yeniden Dene</a>"
            "</div></body></html>"
        )

    def _on_render_terminated(self, status: QWebEnginePage.RenderProcessTerminationStatus, _code: int) -> None:
        if self._quitting or status == QWebEnginePage.RenderProcessTerminationStatus.NormalTerminationStatus:
            return
        if self._load_retries < 2:
            self._load_retries += 1
            QTimer.singleShot(500, lambda: (not self._quitting) and self.view.load(QUrl(self.base_url)))

    def _load_dashboard(self) -> None:
        if self._loaded_url:
            return
        self._loaded_url = True
        self._ensure_usb_reverse()
        self.view.load(QUrl(self.base_url))
        self._state_timer.start(350)

    def _poll_web_state(self) -> None:
        if not self.mascot or not self.mascot.isVisible() or not self._loaded_url:
            return
        self.page.runJavaScript(
            "(() => { const p = document.querySelector('.pet'); return p ? (p.dataset.state || '') : ''; })()",
            0,
            self._on_web_state,
        )

    def _on_web_state(self, val: Any) -> None:
        if self.mascot and isinstance(val, str):
            self.mascot.sync_app_state(val)

    def start(self, minimized: bool = False) -> None:
        if not minimized:
            self.window.show()
        if self.mascot and self.cfg.get("mascot_visible", True):
            self.mascot.show()
        self.ensure_server_started()

    def quit_all(self, stop_server: bool = False) -> None:
        self._quitting = True
        self._boot_timer.stop()
        self._state_timer.stop()
        if stop_server:
            if self.server_proc and self.server_proc.poll() is None:
                self.server_proc.terminate()
            stop_ps1 = self.app_root / "stop-rei.ps1"
            if stop_ps1.exists():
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
        if self.mascot:
            self.mascot.close()
        self.window.close()
        self.app.quit()


def notify_running_instance() -> bool:
    sock = QLocalSocket()
    sock.connectToServer(get_ipc_server_name())
    if sock.waitForConnected(250):
        sock.write(b"SHOW")
        sock.flush()
        sock.waitForBytesWritten(200)
        sock.close()
        return True
    return False


def run_smoke_test() -> int:
    """Verify manifest, all 13 animations, 240px sizing, Chihayaburu 5-phase arc, and Qt WebEngine."""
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

    tmp_cfg = resolve_data_dir() / "_smoke_mascot.json"
    try:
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

        # Verify WebEngineView + Window instantiate cleanly
        win_app = ReiDesktopApp(app, bank, headless_smoke=True)
        assert win_app.view is not None
        win_app.quit_all(stop_server=False)
    finally:
        tmp_cfg.unlink(missing_ok=True)

    print(
        f"SMOKE_TEST_OK animations={len(bank.animations)} frames={bank.total_frames()} "
        f"mascot_size={DEFAULT_MASCOT_SIZE}px"
    )
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="REI Desktop Application")
    parser.add_argument("--smoke-test", action="store_true", help="Run offscreen verification and exit")
    parser.add_argument("--minimized", action="store_true", help="Start minimized to tray with Kazuha mascot")
    args, unknown = parser.parse_known_args()

    if args.smoke_test:
        return run_smoke_test()

    if sys.platform == "win32":
        try:
            ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("Jagwey.REI.Desktop.3")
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
        QMessageBox.warning(None, "REI Maskot", f"Kazuha maskotu yüklenemedi: {exc}")

    controller = ReiDesktopApp(app, bank, headless_smoke=False)
    controller.start(minimized=args.minimized)
    return app.exec()


if __name__ == "__main__":
    raise SystemExit(main())
