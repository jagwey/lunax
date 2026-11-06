"""Read primary package metadata without installing or importing candidates."""
import concurrent.futures
import json
from pathlib import Path
from urllib.request import urlopen, Request

PACKAGES = ["langgraph", "openhands-sdk", "autogen-agentchat", "crewai", "pywinauto",
            "playwright", "browser-use", "openadapt", "PySide6", "PySide6-Fluent-Widgets"]


def fetch(name):
    url = f"https://pypi.org/pypi/{name}/json"
    try:
        with urlopen(Request(url, headers={"User-Agent": "REI-dependency-audit"}), timeout=20) as response:
            data = json.load(response)
        info = data["info"]
        releases = data.get("releases", {}).get(info["version"], [])
        return {"package": name, "source": url, "version": info["version"],
                "requires_python": info.get("requires_python"),
                "license_expression": info.get("license_expression"),
                "license": info.get("license"), "classifiers": info.get("classifiers"),
                "project_urls": info.get("project_urls"),
                "latest_upload": max((r.get("upload_time_iso_8601", "") for r in releases), default=None),
                "files": [{"filename": r["filename"], "size": r["size"]} for r in releases]}
    except Exception as exc:
        return {"package": name, "source": url, "error": type(exc).__name__}


if __name__ == "__main__":
    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
        rows = list(pool.map(fetch, PACKAGES))
    target = Path(__file__).resolve().parents[1] / "docs/benchmarks/dependency-metadata.json"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps({"checked_date": "2026-11-05", "candidates": rows}, ensure_ascii=False, indent=2), encoding="utf-8")
    for row in rows:
        print(row["package"], row.get("version", row.get("error")), row.get("requires_python"),
              row.get("license_expression") or str(row.get("license", ""))[:100], row.get("latest_upload"))
