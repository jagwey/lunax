"""Opt-in local sampling. No game hooks, capture, model loading or network."""
import csv
from datetime import datetime, timezone
import os
from pathlib import Path
import shutil
import subprocess
import threading
import time


class PerformanceRecorder:
    def __init__(self, folder: Path):
        self.folder, self.thread = folder, None
        self.stop_event = threading.Event()
        self.path = None
        self.samples = 0
        self.latest = {}

    def start(self):
        if self.thread is not None and self.thread.is_alive():
            return str(self.path)
        self.folder.mkdir(parents=True, exist_ok=True)
        self.path = self.folder / ("rei-performance-" + datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S") + ".csv")
        self.samples = 0
        self.stop_event.clear()
        self.thread = threading.Thread(target=self.run, daemon=True, name="REI-Performance")
        self.thread.start()
        return str(self.path)

    def run(self):
        import psutil
        process = psutil.Process()
        process.cpu_percent()
        smi = shutil.which("nvidia-smi")
        gpu = ("", "")
        with self.path.open("w", newline="", encoding="utf-8") as output:
            writer = csv.writer(output)
            writer.writerow(("utc", "system_cpu_percent", "system_ram_percent", "rei_cpu_percent",
                             "rei_ram_mb", "gpu_percent", "gpu_memory_mb"))
            while not self.stop_event.wait(2):
                if smi and self.samples % 5 == 0:
                    try:
                        result = subprocess.run([smi, "--query-gpu=utilization.gpu,memory.used", "--format=csv,noheader,nounits"],
                                                capture_output=True, text=True, timeout=3, shell=False,
                                                creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0)
                        values = result.stdout.splitlines()[0].split(",")
                        gpu = (float(values[0]), float(values[1])) if result.returncode == 0 else ("", "")
                    except (OSError, ValueError, IndexError, subprocess.TimeoutExpired):
                        gpu = ("", "")
                row = (datetime.now(timezone.utc).isoformat(), psutil.cpu_percent(), psutil.virtual_memory().percent,
                       process.cpu_percent(), round(process.memory_info().rss / 1048576, 1), *gpu)
                writer.writerow(row)
                output.flush()
                self.latest = {"system_cpu": row[1], "rei_cpu": row[3], "rei_ram_mb": row[4], "gpu": gpu[0]}
                self.samples += 1

    def stop(self):
        self.stop_event.set()
        if self.thread is not None:
            self.thread.join(5)
        return {"path": str(self.path or ""), "samples": self.samples, "latest": self.latest}
