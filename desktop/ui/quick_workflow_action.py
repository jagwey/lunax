"""HUD adapter for the bounded local workflow; preserves session access gating."""
from pathlib import Path

from core.config_manager import ConfigManager
from rei.computer_access import full_access_enabled
from rei.quick_workflow import (parse_workflow, plan_workflow, project_owner,
                                run_workflow, describe_results)


def handle_quick_workflow(window, text: str) -> bool:
    actions = parse_workflow(text)
    if actions is None:
        return False
    window.command.clear()
    window.transcript.appendPlainText("Sen: " + text + "\n")
    if not full_access_enabled():
        window.transcript.appendPlainText("REI: Bu oturum için Tam bilgisayar erişimi seçeneğini açmalısın.\n")
        return True
    try:
        root = Path(__file__).resolve().parents[2]
        saved = ConfigManager.get("rei_project_path", "")
        project = Path(saved) if saved else root
        if not (project / "pyproject.toml").is_file() or not (project / "rei").is_dir():
            from PySide6.QtWidgets import QFileDialog
            chosen = QFileDialog.getExistingDirectory(window, "REI kaynak projesinin klasörünü seç")
            if not chosen:
                window.transcript.appendPlainText("REI: Klasör seçimi iptal edildi; işlem yapılmadı.\n")
                return True
            project = Path(chosen)
            if not (project / "pyproject.toml").is_file() or not (project / "rei").is_dir():
                raise ValueError("REI kaynak klasörü gerekli")
            ConfigManager.set_value("rei_project_path", str(project))
        profile = ConfigManager.get("rei_github_profile", "") or project_owner(project)
        if "github" in actions and not profile:
            from PySide6.QtWidgets import QInputDialog
            profile, accepted = QInputDialog.getText(window, "GitHub profili", "GitHub kullanıcı adın:")
            if not accepted:
                window.transcript.appendPlainText("REI: Profil seçimi iptal edildi; işlem yapılmadı.\n")
                return True
        plan = plan_workflow(actions, project, profile)
        window.transcript.appendPlainText("REI: Yerel açma işlemleri: " +
                                          "; ".join(" ".join(s.argv) for s in plan) + "\n")
        results = run_workflow(plan, stopped=lambda: not full_access_enabled() or window.shutting_down)
        window.transcript.appendPlainText("REI: " + describe_results(results) + "\n")
    except (OSError, ValueError):
        window.transcript.appendPlainText("REI: Yerel akış hazırlanamadı. Proje klasörünü, GitHub kullanıcı adını ve Brave kurulumunu kontrol et.\n")
    return True
