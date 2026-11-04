from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch

from rei.quick_workflow import (Launch, parse_workflow, plan_workflow, project_owner,
                                run_workflow, describe_results)

COMMAND = "Rei, Brave'i aç, GitHub profilime git ve bilgisayarımdaki REI projesinin klasörünü göster."


class WorkflowTests(unittest.TestCase):
    def test_full_turkish_request_and_typographic_apostrophe(self):
        self.assertEqual(parse_workflow(COMMAND), ("brave", "github", "project"))
        self.assertEqual(parse_workflow("REİ: Brave’i aç!"), ("brave",))

    def test_never_execute_part_of_unknown_or_embedded_command(self):
        for text in ("Brave'i aç ve dosyaları sil", "Brave'i aç; calc.exe",
                     "bu metni özetle: Brave'i aç", "Brave'i aç,", "Brave'i aç ve Brave'i aç",
                     "GitHub profilime git https://evil.example", "a" * 501):
            self.assertIsNone(parse_workflow(text), text)

    def test_checkout_owner_is_read_without_executing_git(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / ".git").mkdir()
            config = root / ".git/config"
            config.write_text('[remote "origin"]\nurl = https://github.com/jagwey/rei.git\n')
            self.assertEqual(project_owner(root), "jagwey")
            config.write_text('[remote "origin"]\nurl = https://github.com.evil/jagwey/rei\n')
            self.assertEqual(project_owner(root), "")

    @patch("rei.quick_workflow.find_brave", return_value=Path("C:/Brave/brave.exe"))
    @patch("rei.quick_workflow.sys.platform", "win32")
    def test_plan_merges_browser_and_profile_without_shell(self, brave):
        with tempfile.TemporaryDirectory() as folder, patch.object(Path, "is_file", return_value=True):
            plan = plan_workflow(parse_workflow(COMMAND), Path(folder), "jagwey")
            self.assertEqual(len(plan), 2)
            self.assertEqual(plan[0].argv, (str(brave.return_value), "https://github.com/jagwey"))
            self.assertEqual(plan[1].argv[-1], str(Path(folder).resolve()))
            with patch("rei.quick_workflow.subprocess.Popen", return_value=Mock(pid=7)) as launch:
                results = run_workflow(plan)
                launch.assert_any_call(list(plan[1].argv), shell=False)
            self.assertTrue(all(r["status"] == "dispatched" for r in results))
            self.assertIn("ayrıca doğrulanmalıdır", describe_results(results))

    @patch("rei.quick_workflow.sys.platform", "win32")
    def test_invalid_target_prevents_all_launches(self):
        with tempfile.TemporaryDirectory() as folder, patch("rei.quick_workflow.subprocess.Popen") as launch:
            with self.assertRaises(ValueError):
                plan_workflow(("github",), Path(folder), "jagwey?token=secret")
            with self.assertRaises(FileNotFoundError):
                plan_workflow(("brave", "project"), Path(folder) / "missing", "jagwey")
            launch.assert_not_called()

    def test_partial_failure_and_cancellation_never_retry(self):
        plan = [Launch("browser", ("brave.exe",)), Launch("project", ("explorer.exe",))]
        with patch("rei.quick_workflow.subprocess.Popen", side_effect=[Mock(pid=1), OSError("SECRET")]) as launch:
            result = run_workflow(plan)
            self.assertEqual([r["status"] for r in result], ["dispatched", "failed"])
            self.assertNotIn("SECRET", str(result))
            self.assertEqual(launch.call_count, 2)
        with patch("rei.quick_workflow.subprocess.Popen") as launch:
            self.assertEqual(run_workflow(plan, stopped=lambda: True)[0]["status"], "cancelled")
            launch.assert_not_called()
        with patch("rei.quick_workflow.subprocess.Popen", return_value=Mock(pid=1)) as launch:
            result = run_workflow(plan, stopped=Mock(side_effect=[False, True]))
            self.assertEqual([r["status"] for r in result], ["dispatched", "cancelled"])
            self.assertEqual(launch.call_count, 1)
