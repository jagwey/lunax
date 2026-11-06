"""Measure an isolated, account-free portable startup; never install/update REI."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time

import psutil


def probe(executable, seconds=12):
    with tempfile.TemporaryDirectory(prefix="rei-package-probe-") as temp:
        directory = Path(temp)
        startup = directory / "startup.json"
        env = {**os.environ, "REI_APP_DATA_DIR": str(directory / "data"),
               "ARI_SMOKE_SECONDS": str(seconds), "ARI_SMOKE_REPORT": str(startup),
               "PYINSTALLER_RESET_ENVIRONMENT": "1"}
        started = time.monotonic()
        process = subprocess.Popen([str(executable)], env=env)
        metrics = psutil.Process(process.pid)
        samples = []
        try:
            metrics.cpu_percent(None)
            while process.poll() is None:
                if time.monotonic() - started > seconds + 90:
                    raise TimeoutError("Portable startup exceeded its probe deadline")
                try:
                    samples.append({"elapsed": time.monotonic() - started,
                                    "rss": metrics.memory_info().rss,
                                    "cpu_one_core_percent": metrics.cpu_percent(None)})
                except psutil.NoSuchProcess:
                    break
                time.sleep(.2)
            process.wait(timeout=10)
            report = json.loads(startup.read_text(encoding="utf-8")) if startup.exists() else {}
            valid = process.returncode == 0 and report.get("gui_ready") and report.get("clean_exit")
            # Startup and shutdown affect these samples. They are not steady-state
            # camera/model performance or a whole-system CPU utilization figure.
            late = [s["cpu_one_core_percent"] for s in samples if s["elapsed"] >= 5]
            return {"result": "PASS" if valid else "FAIL", "executable": str(executable),
                    "elapsed_seconds": round(time.monotonic() - started, 3),
                    "peak_process_rss_bytes": max((s["rss"] for s in samples), default=0),
                    "mean_cpu_one_core_percent_after_5s": round(sum(late)/len(late), 2) if late else None,
                    "samples": len(samples), "sample_interval_seconds": .2,
                    "startup": report, "gpu_vram": "not measured",
                    "scope": "isolated startup/idle/shutdown; no camera, serial or provider request"}
        finally:
            if process.poll() is None:
                process.terminate()
                process.wait(timeout=10)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("executable", type=Path)
    parser.add_argument("--seconds", type=int, default=12)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if not 5 <= args.seconds <= 60:
        parser.error("seconds must be 5..60")
    executable = args.executable.resolve(strict=True)
    result = probe(executable, args.seconds)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(json.dumps(result))
    raise SystemExit(0 if result["result"] == "PASS" else 1)
