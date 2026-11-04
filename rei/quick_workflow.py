"""Exact, bounded local workflows. No model, shell, cookies or browser debugging."""
from dataclasses import dataclass
from pathlib import Path
import configparser
import os
import re
import subprocess
import sys
import unicodedata


def parse_workflow(text: str) -> tuple[str, ...] | None:
    if len(text) > 500:
        return None
    text = text.casefold().replace("ı", "i").replace("’", "'")
    text = "".join(c for c in unicodedata.normalize("NFKD", text)
                   if not unicodedata.combining(c))
    text = re.sub(r"^(?:rei|rey|jarvis)\s*[:,]?\s+", "", text.strip())
    text = " ".join(text.strip(" .!?\n\t").split())
    clauses = re.split(r"\s*,\s*|\s+ve\s+|\s+sonra\s+", text)
    vocabulary = {
        "brave'i ac": "brave", "brave ac": "brave", "brave tarayicisini ac": "brave",
        "github profilime git": "github", "github profilimi ac": "github",
        "bilgisayarimdaki rei projesinin klasorunu goster": "project",
        "rei projesinin klasorunu goster": "project", "rei klasorunu ac": "project",
    }
    if not 1 <= len(clauses) <= 3 or any(c not in vocabulary for c in clauses):
        return None  # Never execute the recognized prefix of an unknown request.
    actions = tuple(vocabulary[c] for c in clauses)
    return actions if len(set(actions)) == len(actions) else None


def project_owner(project: Path) -> str:
    """Read checkout metadata only; never invoke git or load project code."""
    config = configparser.ConfigParser(interpolation=None)
    try:
        config.read(project / ".git" / "config", encoding="utf-8")
    except (configparser.Error, UnicodeError):
        return ""
    url = config.get('remote "origin"', "url", fallback="")
    match = re.fullmatch(r"(?:https://github\.com/|git@github\.com:)([\w-]+)/[\w.-]+(?:\.git)?", url)
    return match[1] if match else ""


def find_brave() -> Path:
    for base in ("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA"):
        root = os.environ.get(base)
        if root:
            path = Path(root) / "BraveSoftware/Brave-Browser/Application/brave.exe"
            if path.is_file():
                return path
    raise FileNotFoundError("Brave kurulumu bulunamadı")


@dataclass(frozen=True)
class Launch:
    kind: str
    argv: tuple[str, ...]


def plan_workflow(actions: tuple[str, ...], project: Path, profile: str) -> list[Launch]:
    if not actions or len(actions) > 3 or len(set(actions)) != len(actions) or any(
            a not in {"brave", "github", "project"} for a in actions):
        raise ValueError("Bilinmeyen yerel iş akışı")
    if sys.platform != "win32":
        raise OSError("Windows gerekli")
    # Validate every target before starting any step.
    folder = project.expanduser().resolve(strict=True) if "project" in actions else project
    if "project" in actions and not folder.is_dir():
        raise ValueError("Proje klasör olmalı")
    if "github" in actions and not re.fullmatch(r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?", profile):
        raise ValueError("GitHub kullanıcı adı geçersiz")
    browser = find_brave() if set(actions) & {"brave", "github"} else None
    explorer = Path(os.environ.get("WINDIR", "C:/Windows")) / "explorer.exe"
    if "project" in actions and not explorer.is_file():
        raise FileNotFoundError("Dosya Gezgini bulunamadı")
    launches = []
    for action in actions:
        if action in {"brave", "github"}:
            if any(item.kind == "browser" for item in launches):
                continue
            args = (str(browser), "https://github.com/" + profile) if "github" in actions else (str(browser),)
            launches.append(Launch("browser", args))
        else:
            launches.append(Launch("project", (str(explorer), str(folder))))
    return launches


def run_workflow(plan: list[Launch], *, stopped=lambda: False) -> list[dict]:
    """Report dispatch only. Starting a process does not prove page/window readiness."""
    results = []
    for step in plan:
        if stopped():
            results.append({"step": step.kind, "status": "cancelled"})
            break
        try:
            process = subprocess.Popen(list(step.argv), shell=False)
            results.append({"step": step.kind, "status": "dispatched", "pid": process.pid})
        except OSError as error:
            results.append({"step": step.kind, "status": "failed", "error": type(error).__name__})
            break  # Do not retry or hide a partial launch.
    return results


def describe_results(results: list[dict]) -> str:
    labels = {"browser": "Brave", "project": "Proje klasörü"}
    states = {"dispatched": "açma isteği iletildi", "failed": "başlatılamadı", "cancelled": "iptal edildi"}
    return "; ".join(labels[r["step"]] + ": " + states[r["status"]] for r in results) + ". Pencere ve sayfa içeriği ayrıca doğrulanmalıdır."
