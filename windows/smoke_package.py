"""Verify the bundled executable, then installer, without model downloads."""
from pathlib import Path
import json
import os
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
VERSION = json.loads((ROOT / "desktop/resources/build_info.json").read_text())["version"]


def probe(executable: Path, directory: Path):
    version_report = directory / "version.json"
    subprocess.run([str(executable), "--rei-report-version", str(version_report)], check=True, timeout=60)
    assert json.loads(version_report.read_text())["version"] == VERSION
    hand_report = directory / "hands.json"
    subprocess.run([str(executable), "--rei-hand-self-test", str(hand_report)], check=True, timeout=90)
    assert json.loads(hand_report.read_text())["ok"] is True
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
    subprocess.run([str(installed.parent / "unins000.exe"), "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART"],
                   check=True, timeout=120)
    print("Portable EXE, per-user installer, installed EXE and uninstall: OK")


if __name__ == "__main__":
    main()
