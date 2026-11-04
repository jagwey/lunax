import json
import tempfile
import unittest
from pathlib import Path

from rei.cowork import AppRegistry, CoworkAgent, CoworkTool, gemini_llm, parse_action


def scripted(*actions):
    queue = [a if isinstance(a, str) else json.dumps(a) for a in actions]
    seen = []

    def llm(system, contents):
        seen.append(contents[-1]["parts"][0]["text"])
        return queue.pop(0)
    llm.seen = seen
    return llm


def agent(llm, tools, **kw):
    kw.setdefault("access_enabled", lambda: True)
    kw.setdefault("confirm", lambda text: True)
    return CoworkAgent(llm=llm, tools=tools, **kw)


class CoworkLoopTests(unittest.TestCase):
    def test_runs_tool_then_finishes(self):
        tool = CoworkTool("list_drive_files", "x", lambda a: "rapor.docx")
        llm = scripted({"thought": "ara", "tool": "list_drive_files", "args": {"query": "rapor"}},
                       {"tool": None, "final": "Bulundu: rapor.docx"})
        a = agent(llm, [tool])
        self.assertEqual(a.run("raporu bul"), "Bulundu: rapor.docx")
        self.assertEqual([s.kind for s in a.steps], ["thought", "tool", "result", "final"])
        self.assertIn("rapor.docx", llm.seen[1])

    def test_no_tool_runs_when_access_is_off(self):
        calls = []
        tool = CoworkTool("read_file", "x", lambda a: calls.append(a) or "x")
        llm = scripted({"tool": "read_file", "args": {}})
        a = agent(llm, [tool], access_enabled=lambda: False)
        self.assertEqual(a.run("oku"), "")
        self.assertEqual(calls, [])
        self.assertEqual(a.steps[0].kind, "error")
        self.assertEqual(llm.seen, [])  # the model is not even asked

    def test_access_switched_off_mid_task_stops_before_the_tool(self):
        calls, state = [], {"on": True}
        tool = CoworkTool("read_file", "x", lambda a: calls.append(a) or "x")
        llm = scripted({"tool": "read_file", "args": {}})
        a = agent(llm, [tool], access_enabled=lambda: state["on"],
                  on_step=lambda s: state.update(on=False) if s.kind == "tool" else None)
        a.run("oku")
        self.assertEqual(calls, [])

    def test_side_effect_asks_and_denial_skips_the_handler(self):
        calls, asked = [], []
        tool = CoworkTool("send_email", "x", lambda a: calls.append(a) or "gitti", side_effect=True)
        llm = scripted({"tool": "send_email", "args": {"to": "a@b.c"}}, {"tool": None, "final": "iptal"})
        a = agent(llm, [tool], confirm=lambda text: asked.append(text) or False)
        a.run("mail at")
        self.assertEqual(calls, [])
        self.assertEqual(len(asked), 1)
        self.assertIn("a@b.c", asked[0])
        self.assertIn("denied", [s.kind for s in a.steps])

    def test_side_effect_runs_after_approval_but_reads_never_ask(self):
        asked = []
        tools = [CoworkTool("send_email", "x", lambda a: "gitti", side_effect=True),
                 CoworkTool("read_emails", "x", lambda a: "liste")]
        llm = scripted({"tool": "read_emails"}, {"tool": "send_email", "args": {}}, {"final": "ok"})
        a = agent(llm, tools, confirm=lambda text: asked.append(text) or True)
        a.run("g")
        self.assertEqual(len(asked), 1)
        self.assertEqual([s.kind for s in a.steps if s.kind == "result"], ["result", "result"])

    def test_stop_button_cuts_the_loop(self):
        calls, state = [], {"stop": False}
        tool = CoworkTool("read_file", "x", lambda a: calls.append(1) or "x")
        llm = scripted({"tool": "read_file"}, {"tool": "read_file"}, {"tool": "read_file"})
        a = agent(llm, [tool], cancelled=lambda: state["stop"],
                  on_step=lambda s: state.update(stop=True) if s.kind == "result" else None)
        a.run("g")
        self.assertEqual(len(calls), 1)
        self.assertEqual(a.steps[-1].kind, "stopped")

    def test_unknown_tool_and_handler_error_are_reported_not_raised(self):
        def boom(args):
            raise RuntimeError("kötü")
        llm = scripted({"tool": "nope"}, {"tool": "boom"}, {"final": "bitti"})
        a = agent(llm, [CoworkTool("boom", "x", boom)])
        self.assertEqual(a.run("g"), "bitti")
        self.assertEqual([s.kind for s in a.steps].count("error"), 2)

    def test_step_limit_and_bad_model_output(self):
        tool = CoworkTool("read_file", "x", lambda a: "x")
        a = agent(scripted(*[{"tool": "read_file"}] * 3), [tool], max_steps=3)
        self.assertEqual(a.run("g"), "")
        self.assertIn("adımda bitmedi", a.steps[-1].text)
        b = agent(scripted("merhaba, JSON yok"), [tool])
        self.assertEqual(b.run("g"), "")
        self.assertEqual(b.steps[-1].kind, "error")

    def test_parse_action_accepts_fenced_json(self):
        self.assertEqual(parse_action('```json\n{"tool": null, "final": "x"}\n```')["final"], "x")


class AppRegistryTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        self.exe = self.dir / "Notlar Uygulaması.exe"
        self.exe.write_bytes(b"MZ")
        self.registry = AppRegistry(self.dir / "apps.json")

    def tearDown(self):
        self.tmp.cleanup()

    def test_add_list_remove_and_replace_same_name(self):
        self.registry.add("Notlar", str(self.exe))
        self.registry.add("notlar", str(self.exe))
        self.assertEqual(len(self.registry.list()), 1)
        self.assertTrue(self.registry.remove("NOTLAR"))
        self.assertEqual(self.registry.list(), [])
        self.assertFalse(self.registry.remove("yok"))

    def test_rejects_missing_file_and_unsafe_types(self):
        with self.assertRaises(FileNotFoundError):
            self.registry.add("x", str(self.dir / "yok.exe"))
        script = self.dir / "a.ps1"
        script.write_text("echo")
        with self.assertRaises(ValueError):
            self.registry.add("x", str(script))

    def test_corrupt_registry_reads_as_empty(self):
        (self.dir / "apps.json").write_text("{bozuk", encoding="utf-8")
        self.assertEqual(self.registry.list(), [])

    def test_app_becomes_confirmed_tool_that_launches_a_list_not_a_shell(self):
        entry = self.registry.add("Notlar Uygulaması", str(self.exe))
        launched = []
        (tool,) = self.registry.tools(popen=lambda argv: launched.append(argv))
        self.assertEqual(tool.name, "app_notlar_uygulamasi")
        self.assertTrue(tool.side_effect)
        tool.handler({"args": ["a b", 3]})
        self.assertEqual(launched, [[entry["path"], "a b", "3"]])

    def test_registered_app_runs_only_after_approval_in_the_loop(self):
        self.registry.add("Notlar", str(self.exe))
        launched = []
        tools = self.registry.tools(popen=lambda argv: launched.append(argv))
        llm = scripted({"tool": "app_notlar"}, {"final": "x"})
        agent(llm, tools, confirm=lambda t: False).run("aç")
        self.assertEqual(launched, [])
        llm = scripted({"tool": "app_notlar"}, {"final": "x"})
        agent(llm, tools, confirm=lambda t: True).run("aç")
        self.assertEqual(len(launched), 1)


class GeminiCallTests(unittest.TestCase):
    def test_key_in_header_model_prefix_stripped_and_text_joined(self):
        seen = {}

        class Resp:
            def __enter__(self): return self
            def __exit__(self, *a): return False
            def read(self): return json.dumps({"candidates": [{"content": {"parts": [{"text": "a"}, {"text": "b"}]}}]}).encode()

        def fake_urlopen(req, timeout):
            seen["url"], seen["headers"] = req.full_url, dict(req.header_items())
            return Resp()
        call = gemini_llm("KEY123", "models/gemini-3.5-flash-lite", urlopen=fake_urlopen)
        self.assertEqual(call("sys", [{"role": "user", "parts": [{"text": "hi"}]}]), "ab")
        self.assertIn("models/gemini-3.5-flash-lite:generateContent", seen["url"])
        self.assertNotIn("KEY123", seen["url"])
        self.assertEqual(seen["headers"]["X-goog-api-key"], "KEY123")


if __name__ == "__main__":
    unittest.main()
