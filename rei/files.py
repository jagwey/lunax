"""Read-only workspace adapter; no arbitrary shell or permanent delete tool."""
from pathlib import Path


class Workspace:
    def __init__(self, root: Path):
        self.root = root.resolve(strict=True)

    def path(self, name: str) -> Path:
        candidate = (self.root / name).resolve(strict=True)
        if not candidate.is_relative_to(self.root):
            raise PermissionError("Çalışma alanı dışındaki dosya")
        return candidate

    def list_files(self, args: dict) -> list[str]:
        folder = self.path(args.get("path", "."))
        return sorted(p.name for p in folder.iterdir())[:200]

    def read_text(self, args: dict) -> str:
        path = self.path(args["path"])
        if path.stat().st_size > 64 * 1024:
            raise ValueError("Dosya sınırı 64 KiB")
        return path.read_text(encoding="utf-8")
