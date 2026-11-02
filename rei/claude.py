"""Opt-in Claude Code bridge; no permission bypass, no shell interpolation."""
import json
from pathlib import Path
import subprocess


class ClaudeCode:
    def __init__(self, workspace: Path, executable: Path, *, enabled=False, timeout=600):
        self.workspace = workspace.resolve(strict=True)
        self.executable = executable.resolve(strict=True)
        if self.executable.suffix.lower() in {".cmd", ".bat"}:
            raise ValueError("Doğrudan çalıştırılabilir Claude kullanın; batch başlatıcı desteklenmez")
        self.enabled, self.timeout = enabled, timeout

    def run(self, args: dict) -> dict:
        if not self.enabled:
            raise PermissionError("Claude bağlantısı kapalı")
        prompt = args["prompt"]
        if not isinstance(prompt, str) or not prompt.strip() or len(prompt) > 16000:
            raise ValueError("Geçersiz görev")
        # Tool access is intentionally empty in this first stage. Enabling editing requires
        # the future SDK permission callback and a reviewed, isolated workspace.
        completed = subprocess.run(
            [str(self.executable), "--bare", "-p", "--output-format", "json", "--tools", ""],
            input=prompt, text=True, encoding="utf-8", capture_output=True,
            cwd=self.workspace, timeout=self.timeout, shell=False,
        )
        if completed.returncode:
            raise RuntimeError("Claude işlemi başarısız")
        result = json.loads(completed.stdout)
        if (result.get("type") != "result" or result.get("is_error") is not False
                or result.get("subtype") != "success"):
            raise RuntimeError("Claude tamamlanmayı doğrulamadı")
        return {"session_id": result.get("session_id"), "text": result.get("result", "")}
