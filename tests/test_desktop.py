import ast
import importlib.util
import json
from pathlib import Path
import string
import struct
import unittest

from rei.core import Journal
from rei.desktop import desktop_root, readiness
from rei.desktop_events import DesktopEvents


ROOT = desktop_root()


class TurkishDesktopTests(unittest.TestCase):
    def setUp(self):
        self.english = json.loads((ROOT / "i18n/locales/en/catalog.json").read_text(encoding="utf-8"))
        self.turkish = json.loads((ROOT / "i18n/locales/tr/catalog.json").read_text(encoding="utf-8"))

    def test_every_literal_ui_translation_has_a_turkish_entry(self):
        missing = []
        for path in (ROOT / "ui").glob("*.py"):
            for node in ast.walk(ast.parse(path.read_text(encoding="utf-8-sig"))):
                if not (isinstance(node, ast.Call) and isinstance(node.func, ast.Name)
                        and node.func.id == "_" and node.args):
                    continue
                try:
                    msgid = ast.literal_eval(node.args[0])
                except (ValueError, TypeError):
                    continue
                if isinstance(msgid, str) and self.english.get(msgid, msgid) not in self.turkish:
                    missing.append((path.name, node.lineno, msgid))
        self.assertEqual(missing, [])

    def test_translations_preserve_format_fields(self):
        formatter = string.Formatter()
        fields = lambda text: sorted((field, spec, conversion) for _, field, spec, conversion in formatter.parse(text)
                                     if field is not None)
        for english, turkish in self.turkish.items():
            with self.subTest(english=english):
                self.assertEqual(fields(english), fields(turkish))
                self.assertTrue(turkish.strip())

    def test_actual_translation_loader_handles_turkish_and_fallback(self):
        spec = importlib.util.spec_from_file_location("rei_test_translator", ROOT / "i18n/translator.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        translator = module._load("tr")
        self.assertEqual(module._DEFAULT_LANG, "tr")
        self.assertEqual(translator.gettext("설정"), "Ayarlar")
        self.assertEqual(translator.gettext("종료"), "Çıkış")
        self.assertEqual(translator.gettext("not in a catalog"), "not in a catalog")

    def test_turkish_defaults_never_prewarm_or_enable_upstream_updates(self):
        spec = importlib.util.spec_from_file_location("rei_test_schema", ROOT / "core/settings_schema.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        template = json.loads((ROOT / "ari_settings.template.json").read_text(encoding="utf-8"))
        for settings in (template, module.DEFAULT_SETTINGS):
            self.assertEqual(settings["language"], "tr")
            self.assertEqual(settings["speech_language"], "tr-TR")
            self.assertEqual(settings["edge_tts_voice"], "tr-TR-AhmetNeural")
            self.assertFalse(settings["llm_prewarm_enabled"])
            self.assertTrue(settings["update_check_enabled"])
            self.assertTrue(settings["auto_update_enabled"])
            self.assertFalse(settings["local_decision_engine_enabled"])
            self.assertNotIn("메이드", settings["personality"])

    def test_artwork_is_original_robot_only(self):
        self.assertEqual([p.name for p in (ROOT / "images").iterdir()], ["rei.png"])
        raw = (ROOT / "images/rei.png").read_bytes()
        self.assertEqual(raw[:8], b"\x89PNG\r\n\x1a\n")
        width, height, depth, color = struct.unpack(">IIBB", raw[16:26])
        self.assertGreater(width, 32)
        self.assertGreater(height, 32)
        self.assertEqual(color, 6, "Mascot must preserve RGBA transparency")
        self.assertFalse((ROOT / "icon.ico").exists())

    def test_dependency_check_never_launches_or_installs(self):
        from unittest.mock import patch
        with patch("rei.desktop.subprocess.call") as spawn:
            self.assertTrue(readiness()["source_present"])
            spawn.assert_not_called()


class DesktopEventsTests(unittest.TestCase):
    def setUp(self):
        self.journal = Journal()
        self.addCleanup(self.journal.close)
        self.events = DesktopEvents(self.journal)

    def test_confirmed_completion_and_no_private_payload_logging(self):
        self.events.completed({"run_id": "a" * 32, "achieved": True,
                               "goal": "PRIVATE_PROMPT", "summary": "PRIVATE_MAIL"})
        row = self.journal.db.execute("SELECT status FROM tasks").fetchone()
        self.assertEqual(row[0], "succeeded")
        dump = "\n".join(self.journal.db.iterdump())
        self.assertNotIn("PRIVATE_PROMPT", dump)
        self.assertNotIn("PRIVATE_MAIL", dump)

    def test_unverified_result_is_failure_and_duplicates_ignored(self):
        payload = {"run_id": "b" * 32, "achieved": "true"}
        self.assertTrue(self.events.completed(payload))
        self.assertFalse(self.events.completed({**payload, "achieved": True}))
        self.assertEqual(self.journal.db.execute("SELECT status FROM tasks").fetchone()[0], "failed")
        self.assertEqual(self.journal.db.execute("SELECT count(*) FROM notifications").fetchone()[0], 1)

    def test_event_without_run_identity_is_not_reported_as_completed(self):
        self.assertFalse(self.events.completed({"achieved": True}))
        self.events.game_mode({"enabled": True})
        self.assertTrue(self.events.engine.gaming)
