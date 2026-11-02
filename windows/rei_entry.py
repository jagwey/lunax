"""Frozen application entry point, with a non-GUI version probe for installers."""
import json
from pathlib import Path
import sys
import os
import traceback

def run():
    if len(sys.argv) == 3 and sys.argv[1] == "--rei-report-version":
        from rei import __version__
        Path(sys.argv[2]).write_text(json.dumps({"version": __version__}), encoding="utf-8")
        return 0

    if len(sys.argv) == 3 and sys.argv[1] == "--rei-hand-self-test":
        import numpy as np
        import mediapipe as mp
        model_root = Path(mp.__file__).parent
        for relative in ("modules/hand_landmark/hand_landmark_full.tflite", "modules/palm_detection/palm_detection_full.tflite"):
            if not (model_root / relative).is_file():
                raise RuntimeError("Bundled hand model missing")
        with mp.solutions.hands.Hands(max_num_hands=2, model_complexity=1) as hands:
            result = hands.process(np.zeros((128, 128, 3), dtype=np.uint8))
        Path(sys.argv[2]).write_text(json.dumps({"ok": True, "hands": len(result.multi_hand_landmarks or [])}), encoding="utf-8")
        return 0
    if len(sys.argv) == 3 and sys.argv[1] == "--rei-mascot-self-test":
        from ui.mascot_atlas import verify_atlas
        Path(sys.argv[2]).write_text(json.dumps(verify_atlas()), encoding="utf-8")
        return 0
    from Main import main
    return main()

if __name__ == "__main__":
    try:
        code = run()
    except Exception:
        error = traceback.format_exc()
        if len(sys.argv) == 3 and sys.argv[1] in {"--rei-hand-self-test", "--rei-mascot-self-test"}:
            Path(sys.argv[2]).write_text(json.dumps({"ok": False, "error": error}), encoding="utf-8")
        else:
            folder = Path(os.environ.get("REI_APP_DATA_DIR") or str(Path(os.environ["APPDATA"]) / "REI")) / "logs"
            folder.mkdir(parents=True, exist_ok=True)
            (folder / "startup-error.log").write_text(error, encoding="utf-8")
        code = 1
    raise SystemExit(code)
