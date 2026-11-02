"""Verify the bundled executable, then installer, without model downloads."""
from pathlib import Path
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from rei.update_helper import wait_for_parent
VERSION = json.loads((ROOT / "desktop/resources/build_info.json").read_text())["version"]


def probe(executable: Path, directory: Path):
    version_report = directory / "version.json"
    subprocess.run([str(executable), "--rei-report-version", str(version_report)], check=True, timeout=60)
    assert json.loads(version_report.read_text())["version"] == VERSION
    hand_report = directory / "hands.json"
    hand_result = subprocess.run([str(executable), "--rei-hand-self-test", str(hand_report)], timeout=90)
    if hand_report.exists():
        print(hand_report.read_text(), flush=True)
    assert hand_result.returncode == 0 and json.loads(hand_report.read_text())["ok"] is True
    mascot_report = directory / "mascot.json"
    mascot_result = subprocess.run([str(executable), "--rei-mascot-self-test", str(mascot_report)], timeout=90)
    if mascot_report.exists():
        print(mascot_report.read_text(), flush=True)
    assert mascot_result.returncode == 0 and json.loads(mascot_report.read_text())["ok"] is True
    report = directory / "startup.json"
    env = {**os.environ, "REI_APP_DATA_DIR": str(directory / "data"),
           "ARI_SMOKE_SECONDS": "8", "ARI_SMOKE_REPORT": str(report),
           "PYINSTALLER_RESET_ENVIRONMENT": "1"}
    result = subprocess.run([str(executable)], env=env, timeout=120)
    if not report.exists():
        for log in (directory / "data/logs").glob("*.log"):
            print(log.read_text(encoding="utf-8", errors="replace")[-16000:])
        raise RuntimeError("EXE startup report missing")
    data = json.loads(report.read_text())
    print(data)
    if result.returncode or not data.get("gui_ready") or not data.get("clean_exit"):
        for log in (directory / "data/logs").glob("*.log"):
            print(log.read_text(encoding="utf-8", errors="replace")[-24000:])
        raise RuntimeError("EXE failed startup/shutdown smoke")


def main():
    with tempfile.TemporaryDirectory() as directory:
        probe((ROOT / "dist/REI/REI.exe").resolve(), Path(directory))
    setup = ROOT / f"release/REI-Setup-{VERSION}.exe"
    subprocess.run([str(setup), "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART"], check=True, timeout=300)
    installed = Path(os.environ["LOCALAPPDATA"]) / "Programs/REI/REI.exe"
    assert installed.is_file()
    assert (installed.parent / "rei-install.ini").is_file()
    with tempfile.TemporaryDirectory() as directory:
        probe(installed, Path(directory))
    # Exercise the real separate updater, reinstall and restarted GUI, rather
    # than treating mocked installer calls as an end-to-end update test.
    with tempfile.TemporaryDirectory() as directory:
        directory = Path(directory)
        helper = directory / "REI-Updater.exe"
        shutil.copyfile(installed.parent / "_internal/REI-Updater.exe", helper)
        report = directory / "restart.json"
        parent = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(1)"])
        env = {**os.environ, "REI_APP_DATA_DIR": str(directory / "data"),
               "ARI_SMOKE_SECONDS": "8", "ARI_SMOKE_REPORT": str(report),
               "PYINSTALLER_RESET_ENVIRONMENT": "1"}
        digest = hashlib.file_digest(setup.open("rb"), "sha256").hexdigest()
        subprocess.run([str(helper), str(setup.resolve()), VERSION, digest,
                        str(setup.stat().st_size), str(installed), str(parent.pid)],
                       env=env, check=True, timeout=300)
        parent.wait(timeout=10)
        deadline = time.monotonic() + 120
        while not report.is_file() and time.monotonic() < deadline:
            time.sleep(.2)
        assert report.is_file(), "Updater did not restart the GUI"
        restarted = json.loads(report.read_text())
        assert restarted.get("gui_ready") and restarted.get("clean_exit"), restarted
        # The report is written just before interpreter shutdown. Wait for the
        # restarted process to release its log handles before cleaning Temp.
        wait_for_parent(int(restarted["pid"]))
        assert not (directory / "update-error.txt").exists()
        print("Real updater: hash verification, parent wait, reinstall and GUI restart: OK")
    subprocess.run([str(installed.parent / "unins000.exe"), "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART"],
                   check=True, timeout=120)
    print("Portable EXE, per-user installer, installed EXE and uninstall: OK")


if __name__ == "__main__":
    main()
