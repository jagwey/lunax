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
    desktop = sub.add_parser("desktop", help="Ari tabanlı Türkçe REI masaüstü uygulaması")
    desktop.add_argument("--check", action="store_true", help="Kurulum yapmadan kaynak ve paket durumunu göster")
    inspect = sub.add_parser("files", help="Seçilen klasörde dosya adlarını oku")
    inspect.add_argument("workspace", type=Path)
    inspect.add_argument("--path", default=".")
    workflow = sub.add_parser("quick", help="Brave/GitHub/proje klasörü için modelsiz yerel komut")
    workflow.add_argument("text")
    workflow.add_argument("--project", type=Path, required=True)
    workflow.add_argument("--github-profile", default="")
    workflow.add_argument("--execute", action="store_true", help="Önizlemedeki uygulama açma işlemlerini uygula")
    args = parser.parse_args()
    if args.command == "demo":
        result = demo()
    elif args.command == "quick":
        from .quick_workflow import parse_workflow, plan_workflow, project_owner, run_workflow
        actions = parse_workflow(args.text)
        if actions is None:
            parser.error("Komutun tamamı tanınmadı; hiçbir işlem yapılmadı")
        try:
            plan = plan_workflow(actions, args.project, args.github_profile or project_owner(args.project))
        except (ValueError, OSError):
            parser.exit(2, "Yerel komut hazırlanamadı. Proje, profil ve Brave kurulumunu kontrol et.\n")
        result = {"mode": "execute" if args.execute else "preview", "steps": [
            {"step": step.kind, "argv": step.argv} for step in plan]}
        if args.execute:
            result["results"] = run_workflow(plan)
            if any(r["status"] != "dispatched" for r in result["results"]):
                print(json.dumps(result, ensure_ascii=True))
                raise SystemExit(1)
    elif args.command == "desktop":
        from .desktop import launch, readiness
        if args.check:
            result = readiness()
        else:
            try:
                raise SystemExit(launch())
            except RuntimeError as exc:
                parser.exit(2, str(exc) + "\n")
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
