"""Build on a clean Windows runner; no model weights or developer secrets are packaged."""
from pathlib import Path
import importlib.metadata
import json
import shutil
import subprocess
import sys
import os
from datetime import datetime, timezone

ROOT = Path(__file__).resolve().parents[1]
DESKTOP = ROOT / "desktop"
VERSION = json.loads((DESKTOP / "resources/build_info.json").read_text())["version"]


def run(args):
    subprocess.run(args, cwd=ROOT, check=True, env={**os.environ, "KMP_DUPLICATE_LIB_OK": "TRUE", "OMP_NUM_THREADS": "1"})


def main():
    info = json.loads((DESKTOP / "resources/build_info.json").read_text())
    info.update(commit=os.environ.get("GITHUB_SHA", ""), built_at=datetime.now(timezone.utc).isoformat())
    (DESKTOP / "resources/build_info.json").write_text(json.dumps(info, indent=2), encoding="utf-8")
    run([sys.executable, "-m", "PyInstaller", "--noconfirm", "--onefile", "--noconsole", "--noupx",
         "--name", "REI-Updater", "--paths", str(ROOT), "--distpath", "dist-helper",
         "--workpath", "build/helper", "--specpath", "build/spec-helper",
         str(ROOT / "windows/updater_entry.py")])
    args = [sys.executable, "-m", "PyInstaller", "--noconfirm", "--onedir", "--noconsole", "--noupx",
            "--name", "REI", "--paths", str(DESKTOP), "--paths", str(ROOT),
            "--workpath", "build/app", "--specpath", "build/spec-app",
            "--icon", str(DESKTOP / "icon.png"),
            "--add-binary", f"{ROOT / 'dist-helper/REI-Updater.exe'}:."]
    for folder in ("images", "theme", "i18n", "resources"):
        args.extend(["--add-data", f"{DESKTOP / folder}:{folder}"])
    connections = ROOT / "build/builtin-connections"
    connections.mkdir(parents=True, exist_ok=True)
    for path in (ROOT / "extensions/rei_connections").iterdir():
        if path.is_file() and (path.name.startswith("rei_") and path.suffix == ".py" or path.name in {"plugin.json", "README.md"}):
            shutil.copyfile(path, connections / path.name)
    args.extend(["--add-data", f"{connections}:resources/rei_connections",
                 "--collect-submodules", "rei", "--collect-submodules", "cryptography"])
    for name in ("icon.png", "ari_settings.template.json"):
        args.extend(["--add-data", f"{DESKTOP / name}:."])
    args.extend(["--add-data", f"{ROOT / 'third_party'}:third_party",
                 "--add-data", f"{ROOT / 'LICENSE'}:.",
                 "--add-data", f"{ROOT / 'THIRD_PARTY_NOTICES.md'}:."])
    for package in ("agent", "assistant", "audio", "commands", "core", "memory", "services", "tts", "ui", "i18n"):
        for path in (DESKTOP / package).rglob("*.py"):
            relative = path.relative_to(DESKTOP).with_suffix("")
            parts = list(relative.parts)
            if parts[-1] == "__init__":
                parts.pop()
            args.extend(["--hidden-import", ".".join(parts)])
    args.extend(["--hidden-import", "VoiceCommand", "--hidden-import", "rei.desktop_events"])
    for package in ("edge_tts", "ormsgpack", "faster_whisper", "ctranslate2", "tokenizers"):
        args.extend(["--collect-all", package])
    # Only the Solutions API is used. Collecting all MediaPipe tasks also imports
    # unrelated GenAI bundlers/test suites and their native sentencepiece runtime.
    args.extend(["--collect-binaries", "mediapipe", "--collect-data", "mediapipe",
                 "--collect-submodules", "mediapipe.python",
                 "--collect-submodules", "mediapipe.calculators",
                 "--collect-submodules", "mediapipe.framework",
                 "--collect-submodules", "mediapipe.modules"])
    args.extend(["--collect-binaries", "onnxruntime", "--collect-data", "onnxruntime"])
    for package in ("torch", "torchaudio", "transformers", "sentence_transformers", "easyocr", "jax", "jaxlib", "tensorflow", "IPython",
                    "onnxruntime.quantization", "onnxruntime.transformers", "onnxruntime.tools",
                    "sentencepiece", "mediapipe.tasks.python.genai.bundler", "mediapipe.tasks.python.genai.converter", "mediapipe.tasks.python.test",
                    "mediapipe.tasks.python.benchmark"):
        args.extend(["--exclude-module", package])
    # Generate the UI Automation wrapper now: a frozen app cannot write comtypes.gen at runtime.
    run([sys.executable, "-c", "from comtypes.client import GetModule; GetModule('UIAutomationCore.dll')"])
    args.extend(["--collect-submodules", "comtypes.gen"])
    args.append(str(ROOT / "windows/rei_entry.py"))
    run(args)
    # Bundle the actual installed distribution license files and a dependency inventory.
    licenses = ROOT / "dist/REI/_internal/licenses"
    licenses.mkdir(parents=True, exist_ok=True)
    inventory = []
    for distribution in importlib.metadata.distributions():
        name = distribution.metadata.get("Name", "unknown")
        inventory.append({"name": name, "version": distribution.version,
                          "license": distribution.metadata.get("License-Expression", distribution.metadata.get("License", ""))})
        for file in distribution.files or []:
            if any(part.lower().startswith(("license", "copying", "notice")) for part in file.parts):
                source = Path(distribution.locate_file(file))
                if source.is_file():
                    destination = licenses / name / str(file).replace("..", "_")
                    destination.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copyfile(source, destination)
    (licenses / "dependencies.json").write_text(json.dumps(inventory, indent=2), encoding="utf-8")
    print(f"REI {VERSION} built")


if __name__ == "__main__":
    main()
