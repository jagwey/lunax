"""Standalone `~/.lunax/vision-venv` provisioner for Lunax Vision v2.

Creates/verifies `~/.lunax/vision-venv` (preferring `uv`, falling back to
`python -m venv`), installs `opencv-python-headless`, `mediapipe`, and `numpy`,
copies or verifies `hand_landmarker.task` and `face_landmarker.task` inside
`~/.lunax/models/`, and prints a deterministic JSON readiness report to stdout.
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import urllib.request
from pathlib import Path
from typing import Any, Callable, Iterable

_THIS_DIR = Path(__file__).resolve().parent

REQUIRED_PIP_PACKAGES: tuple[str, ...] = (
    "opencv-python-headless",
    "mediapipe",
    "numpy",
)

MODEL_DOWNLOAD_URLS: dict[str, str] = {
    "hand_landmarker.task": (
        "https://storage.googleapis.com/mediapipe-models/"
        "hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task"
    ),
    "face_landmarker.task": (
        "https://storage.googleapis.com/mediapipe-models/"
        "face_landmarker/face_landmarker/float16/1/face_landmarker.task"
    ),
}

MODEL_ENV_VARS: dict[str, str] = {
    "hand_landmarker.task": "LUNAX_VISION_HAND_MODEL",
    "face_landmarker.task": "LUNAX_VISION_FACE_MODEL",
}


def default_venv_dir() -> Path:
    return Path.home() / ".lunax" / "vision-venv"


def default_models_dir() -> Path:
    return Path.home() / ".lunax" / "models"


def venv_python_path(venv_dir: Path, *, platform: str | None = None) -> Path:
    plat = sys.platform if platform is None else platform
    if plat == "win32":
        return venv_dir / "Scripts" / "python.exe"
    return venv_dir / "bin" / "python"


def _candidate_model_paths(
    filename: str,
    *,
    models_dir: Path,
    extra_sources: Iterable[Path] = (),
) -> list[Path]:
    candidates: list[Path] = []
    env_var = MODEL_ENV_VARS.get(filename)
    if env_var:
        env_val = os.environ.get(env_var, "").strip()
        if env_val:
            candidates.append(Path(env_val).expanduser())

    for src_dir in extra_sources:
        p = Path(src_dir).expanduser()
        if p.name == filename:
            candidates.append(p)
        else:
            candidates.append(p / filename)

    home = Path.home()
    candidates.extend(
        [
            _THIS_DIR / "models" / filename,
            _THIS_DIR / filename,
            home / ".lunax" / "models" / filename,
            home / ".lunax" / "vision-v2" / filename,
            home / "Lunax" / "dashboard" / "vendor" / "mediapipe" / filename,
            home / "Lunax" / "_internal" / "dashboard" / "vendor" / "mediapipe" / filename,
        ]
    )

    resolved_target = (models_dir / filename).resolve()
    unique: list[Path] = []
    seen: set[Path] = set()
    for candidate in candidates:
        try:
            resolved = candidate.resolve()
        except OSError:
            resolved = candidate
        if resolved == resolved_target or resolved in seen:
            continue
        seen.add(resolved)
        unique.append(candidate)
    return unique


def _verify_packages_in_python(
    python_exe: Path,
    *,
    runner: Callable[..., subprocess.CompletedProcess[str]] = subprocess.run,
) -> dict[str, bool]:
    result = {"opencv": False, "mediapipe": False, "numpy": False}
    if not python_exe.is_file():
        return result

    snippet = (
        "import importlib.util, json\n"
        "print(json.dumps({\n"
        "  'opencv': importlib.util.find_spec('cv2') is not None,\n"
        "  'mediapipe': importlib.util.find_spec('mediapipe') is not None,\n"
        "  'numpy': importlib.util.find_spec('numpy') is not None,\n"
        "}))\n"
    )
    env = dict(os.environ)
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    try:
        proc = runner(
            [str(python_exe), "-c", snippet],
            capture_output=True,
            text=True,
            timeout=30,
            env=env,
            check=False,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            parsed = json.loads(proc.stdout.strip().splitlines()[-1])
            if isinstance(parsed, dict):
                return {
                    "opencv": bool(parsed.get("opencv", False)),
                    "mediapipe": bool(parsed.get("mediapipe", False)),
                    "numpy": bool(parsed.get("numpy", False)),
                }
    except Exception:
        pass
    return result


def _ensure_model_file(
    filename: str,
    *,
    models_dir: Path,
    extra_sources: Iterable[Path] = (),
    check_only: bool = False,
    dry_run: bool = False,
    download_models: bool = False,
    errors: list[str],
) -> dict[str, Any]:
    dest = models_dir / filename
    copied_from: str | None = None
    downloaded = False

    if dest.is_file():
        try:
            size = dest.stat().st_size
            if size > 0:
                return {
                    "present": True,
                    "path": str(dest),
                    "sizeBytes": size,
                    "copiedFrom": None,
                    "downloaded": False,
                }
        except OSError:
            pass

    source_found: Path | None = None
    for candidate in _candidate_model_paths(
        filename,
        models_dir=models_dir,
        extra_sources=extra_sources,
    ):
        try:
            if candidate.is_file() and candidate.stat().st_size > 0:
                source_found = candidate
                break
        except OSError:
            continue

    if source_found is not None:
        copied_from = str(source_found)
        if not check_only and not dry_run:
            try:
                models_dir.mkdir(parents=True, exist_ok=True)
                shutil.copy2(source_found, dest)
            except Exception as exc:
                errors.append(f"Failed to copy {filename} from {source_found}: {exc}")
    elif download_models and not check_only and not dry_run:
        url = MODEL_DOWNLOAD_URLS.get(filename)
        if url:
            tmp_dest = models_dir / f".{filename}.download"
            try:
                models_dir.mkdir(parents=True, exist_ok=True)
                urllib.request.urlretrieve(url, str(tmp_dest))
                if tmp_dest.is_file() and tmp_dest.stat().st_size > 0:
                    os.replace(tmp_dest, dest)
                    downloaded = True
                else:
                    errors.append(f"Downloaded {filename} was empty.")
            except Exception as exc:
                errors.append(f"Failed to download {filename}: {exc}")
                try:
                    if tmp_dest.exists():
                        tmp_dest.unlink()
                except OSError:
                    pass

    size_bytes = 0
    present = False
    if dest.is_file():
        try:
            size_bytes = dest.stat().st_size
            present = size_bytes > 0
        except OSError:
            present = False

    if not present and not dry_run:
        errors.append(f"Model file missing: {dest}")

    return {
        "present": present,
        "path": str(dest),
        "sizeBytes": size_bytes,
        "copiedFrom": copied_from,
        "downloaded": downloaded,
    }


def provision_vision_venv(
    *,
    venv_dir: Path | None = None,
    models_dir: Path | None = None,
    extra_model_sources: Iterable[Path] = (),
    check_only: bool = False,
    dry_run: bool = False,
    skip_install: bool = False,
    force_install: bool = False,
    download_models: bool = False,
    uv_executable: str | None = None,
    base_python: str | None = None,
    runner: Callable[..., subprocess.CompletedProcess[str]] = subprocess.run,
) -> dict[str, Any]:
    """Provisions or checks `~/.lunax/vision-venv` and `~/.lunax/models/*.task`."""
    target_venv = (venv_dir or default_venv_dir()).expanduser()
    target_models = (models_dir or default_models_dir()).expanduser()
    py_exe = venv_python_path(target_venv)
    uv_bin = uv_executable if uv_executable is not None else shutil.which("uv")
    host_python = base_python or sys.executable
    installer = "uv" if uv_bin else "venv+pip"

    errors: list[str] = []
    planned_commands: list[list[str]] = []
    sub_env = dict(os.environ)
    sub_env["PYTHONDONTWRITEBYTECODE"] = "1"

    def _run_step(cmd: list[str], label: str) -> bool:
        planned_commands.append(cmd)
        if dry_run:
            return True
        try:
            proc = runner(
                cmd,
                capture_output=True,
                text=True,
                timeout=600,
                env=sub_env,
                check=False,
            )
            if proc.returncode != 0:
                detail = (proc.stderr or proc.stdout or "").strip()
                errors.append(f"{label} failed (exit {proc.returncode}): {detail[:400]}")
                return False
            return True
        except Exception as exc:
            errors.append(f"{label} failed: {exc}")
            return False

    if not check_only and not py_exe.is_file():
        if not dry_run:
            target_venv.parent.mkdir(parents=True, exist_ok=True)
        if uv_bin:
            _run_step([uv_bin, "venv", str(target_venv), "--python", host_python], "uv venv")
        else:
            _run_step([host_python, "-m", "venv", str(target_venv)], "python -m venv")

    packages = (
        {"opencv": False, "mediapipe": False, "numpy": False}
        if dry_run
        else _verify_packages_in_python(py_exe, runner=runner)
    )

    if not check_only and not skip_install:
        needs_install = force_install or dry_run or not all(packages.values())
        if needs_install and (dry_run or py_exe.is_file()):
            if uv_bin:
                install_cmd = [
                    uv_bin,
                    "pip",
                    "install",
                    "--python",
                    str(py_exe),
                    *REQUIRED_PIP_PACKAGES,
                ]
                _run_step(install_cmd, "uv pip install")
            else:
                install_cmd = [
                    str(py_exe),
                    "-m",
                    "pip",
                    "install",
                    "--disable-pip-version-check",
                    *REQUIRED_PIP_PACKAGES,
                ]
                _run_step(install_cmd, "pip install")
            if not dry_run:
                packages = _verify_packages_in_python(py_exe, runner=runner)

    models_report: dict[str, dict[str, Any]] = {}
    for model_name in MODEL_DOWNLOAD_URLS:
        models_report[model_name] = _ensure_model_file(
            model_name,
            models_dir=target_models,
            extra_sources=extra_model_sources,
            check_only=check_only,
            dry_run=dry_run,
            download_models=download_models,
            errors=errors,
        )

    venv_exists = py_exe.is_file()
    packages_ok = all(packages.values())
    models_ok = all(bool(entry["present"]) for entry in models_report.values())
    ready = venv_exists and packages_ok and models_ok and len(errors) == 0

    return {
        "ready": ready,
        "venvPath": str(target_venv),
        "pythonExecutable": str(py_exe),
        "venvExists": venv_exists,
        "installer": installer,
        "requiredPackages": list(REQUIRED_PIP_PACKAGES),
        "packages": packages,
        "modelsDir": str(target_models),
        "models": models_report,
        "dryRun": dry_run,
        "plannedCommands": planned_commands,
        "errors": errors,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Provision or verify standalone ~/.lunax/vision-venv for Lunax Vision v2."
    )
    parser.add_argument(
        "--venv-dir",
        type=Path,
        default=None,
        help="Target venv directory (default: ~/.lunax/vision-venv).",
    )
    parser.add_argument(
        "--models-dir",
        type=Path,
        default=None,
        help="Target MediaPipe models directory (default: ~/.lunax/models).",
    )
    parser.add_argument(
        "--model-source",
        action="append",
        default=[],
        help="Additional directory or file path to search for .task model files.",
    )
    parser.add_argument(
        "--check-only",
        action="store_true",
        help="Only check readiness without creating venv, installing packages, or copying models.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Report planned commands and current model discovery without modifying disk.",
    )
    parser.add_argument(
        "--skip-install",
        action="store_true",
        help="Create venv and verify models without running pip/uv package install.",
    )
    parser.add_argument(
        "--force-install",
        action="store_true",
        help="Force package installation even if opencv/mediapipe/numpy already import.",
    )
    parser.add_argument(
        "--download-models",
        action="store_true",
        help="Download missing MediaPipe .task models from Google Storage if not found locally.",
    )
    args = parser.parse_args(argv)

    report = provision_vision_venv(
        venv_dir=args.venv_dir,
        models_dir=args.models_dir,
        extra_model_sources=[Path(p) for p in args.model_source],
        check_only=args.check_only,
        dry_run=args.dry_run,
        skip_install=args.skip_install,
        force_install=args.force_install,
        download_models=args.download_models,
    )
    sys.stdout.write(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
    sys.stdout.flush()
    if args.dry_run:
        return 0
    return 0 if report["ready"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
