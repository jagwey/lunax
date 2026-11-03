"""REI's GitHub release updater; signals keep all GUI and shutdown actions on Qt."""
from dataclasses import asdict
from datetime import datetime, timezone
import json
import logging
import os
from pathlib import Path
import sys
import threading

from PySide6.QtCore import QObject, QTimer, Signal, Slot
from PySide6.QtWidgets import QApplication
from core.app_version import get_version, is_release_build
from core.atomic_io import write_json_atomic
from core.config_manager import ConfigManager
from core.resource_manager import ResourceManager
from rei.updates import latest_release, stage_installer, launch_updater, installed_location, Release


def _state_path():
    return ResourceManager.get_runtime_path("rei-update-state.json")


def get_update_status():
    try:
        with open(_state_path(), encoding="utf-8") as handle:
            state = json.load(handle)
        return state if isinstance(state, dict) else {}
    except (OSError, ValueError):
        return {}


def _save(changes):
    state = get_update_status()
    state.update(changes)
    write_json_atomic(_state_path(), state, ensure_ascii=False, indent=2)
    return state


class UpdateChecker(QObject):
    status_changed = Signal(object)
    result_ready = Signal(object)

    def __init__(self, tray_icon=None, character_widget=None, is_busy=None, is_game_mode=None):
        super().__init__()
        self.tray, self.character = tray_icon, character_widget
        self.is_busy, self.is_game_mode = is_busy or (lambda: False), is_game_mode or (lambda: False)
        self.checking = False
        self.staged = None
        self.stopped = False
        self.notified_version = None
        self.timer = QTimer(self)
        self.timer.setInterval(60 * 60 * 1000)
        self.timer.timeout.connect(self.check_now)
        self.apply_timer = QTimer(self)
        self.apply_timer.setInterval(30_000)
        self.apply_timer.timeout.connect(self._apply_when_idle)
        self.result_ready.connect(self._received)

    def start(self):
        if is_release_build() and ConfigManager.get("update_check_enabled", True):
            self.timer.start()
            QTimer.singleShot(3_000, self.check_now)

    def check_now(self, manual=False):
        if self.stopped or self.checking or not is_release_build():
            return False
        if not manual and (self.is_game_mode() or not ConfigManager.get("update_check_enabled", True)):
            return False
        self.checking = True
        threading.Thread(target=self._worker, daemon=True, name="REIReleaseUpdate").start()
        return True

    def _worker(self):
        try:
            release = latest_release(get_version())
            path = None
            state = get_update_status()
            if release and release.version != state.get("skipped_version"):
                # Tell the user as soon as GitHub confirms a release, before a
                # potentially lengthy installer download begins.
                self.result_ready.emit((release, None, None, False))
            if (release and release.version != state.get("skipped_version")
                    and release.version != state.get("attempted_version")
                    and ConfigManager.get("update_check_enabled", True)
                    and ConfigManager.get("auto_update_enabled", True)
                    and installed_location(Path(sys.executable))):
                path = stage_installer(release, Path(ResourceManager.get_runtime_path("updates")))
            self.result_ready.emit((release, path, None))
        except Exception as error:
            logging.info("REI update check failed: %s", type(error).__name__)
            self.result_ready.emit((None, None, "GitHub güncelleme kontrolü başarısız. Daha sonra yeniden denenecek."))

    @Slot(object)
    def _received(self, result):
        completed = len(result) == 3 or result[3]
        if completed:
            self.checking = False
        if self.stopped:
            return
        release, path, error = result[:3]
        changes = {"last_checked_at": datetime.now(timezone.utc).isoformat(), "last_error": error or ""}
        state = get_update_status()
        if release and release.version != state.get("skipped_version"):
            changes.update(pending_version=release.version, pending_notes_url=release.notes_url,
                           pending_min_updatable_from="1.1.1")
            if self.notified_version != release.version and self.tray is not None:
                self.tray.showMessage("REI güncellemesi", f"REI {release.version} çıktı. Ayrıntılar için Ayarlar → Güncelleme bölümüne bak.")
                self.notified_version = release.version
                changes["notified_version"] = release.version
            if path:
                self.staged = (release, path)
                self.apply_timer.start()
        elif not error:
            changes.update(pending_version="", pending_notes_url="")
        self.status_changed.emit(_save(changes))
        self._apply_when_idle()

    def _apply_when_idle(self):
        if (self.stopped or not self.staged or self.is_busy() or self.is_game_mode()
                or not ConfigManager.get("auto_update_enabled", True)
                or not ConfigManager.get("update_check_enabled", True)):
            return
        release, path = self.staged
        state = get_update_status()
        if release.version in {state.get("skipped_version"), state.get("attempted_version")}:
            self.staged = None
            self.apply_timer.stop()
            return
        try:
            launch_updater(path, release, Path(sys.executable), os.getpid())
            _save({"attempted_version": release.version})
        except Exception as error:
            _save({"last_error": "Güncelleme başlatılamadı; mevcut sürüm korunuyor."})
            self.status_changed.emit(get_update_status())
            self.staged = None
            self.apply_timer.stop()
            return
        self.stop()
        QApplication.instance().quit()

    def settings_changed(self):
        self.timer.stop()
        if ConfigManager.get("update_check_enabled", True):
            self.start()

    def skip_pending_version(self):
        state = get_update_status()
        self.status_changed.emit(_save({"skipped_version": state.get("pending_version", ""),
                                       "pending_version": "", "pending_notes_url": ""}))
        self.staged = None
        self.apply_timer.stop()

    def notify_installed_update(self):
        pass

    def stop(self):
        self.stopped = True
        self.timer.stop()
        self.apply_timer.stop()
