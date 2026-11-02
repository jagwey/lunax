"""Only demo runs by default. No models, microphone, camera or service starts."""
import argparse
import json
from pathlib import Path
import sys

from .core import Action, Engine, Journal, Tool
from .files import Workspace
from .mail import DemoInbox


def demo() -> dict:
    journal = Journal()
    engine = Engine({
        "demo.claude": Tool(lambda args: {"demo": True, "text": "Örnek görev sonucu"}),
        "demo.mail": Tool(lambda args: DemoInbox().headers()),
    }, journal)
    task = engine.submit(Action("demo.claude", json.dumps({"prompt": "Örnek inceleme"})))
    before = engine.run(task.id).status
    engine.approve(task.id)
    engine.run(task.id)
    notifications = []
    journal.deliver(lambda task_id, text: notifications.append(text))
    output = {"demo": True, "önce": before, "sonra": task.status,
              "sonuç": task.result, "bildirimler": notifications}
    journal.close()
    return output


def main():
    parser = argparse.ArgumentParser(description="REI — izinli kişisel asistan çekirdeği")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("demo", help="Ağ ve donanım olmadan izin/görev/bildirim örneği")
    inspect = sub.add_parser("files", help="Seçilen klasörde dosya adlarını oku")
    inspect.add_argument("workspace", type=Path)
    inspect.add_argument("--path", default=".")
    args = parser.parse_args()
    if args.command == "demo":
        result = demo()
    else:
        workspace = Workspace(args.workspace)
        engine = Engine({"files.list": Tool(workspace.list_files, consent=False)})
        task = engine.submit(Action("files.list", json.dumps({"path": args.path})))
        engine.run(task.id)
        result = {"durum": task.status, "dosyalar": task.result, "hata": task.error}
        engine.journal.close()
    # Windows CI pipes may default to a legacy code page without Turkish letters.
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
