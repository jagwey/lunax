import tempfile
import unittest
from pathlib import Path

from agent.cowork_tools import CATALOG, build_tools
from rei import computer_access as access
from rei.cowork import AppRegistry, CoworkAgent


class CoworkToolCatalogTests(unittest.TestCase):
    def tearDown(self):
        access.set_full_access(False)
        access.set_confirmation_handler(lambda description: False)

    def test_only_existing_handlers_become_tools_and_writes_ask_first(self):
        tools = {t.name: t for t in build_tools({name: (lambda a: "ok") for name in CATALOG})}
        self.assertEqual(set(tools), set(CATALOG))
        for name in ("send_email", "trash_email", "delete_file", "write_file", "edit_file",
                     "upload_drive_file", "delete_calendar_event", "create_calendar_event"):
            self.assertTrue(tools[name].side_effect, name)
        for name in ("list_drive_files", "read_drive_file", "read_emails", "read_file", "get_calendar_events"):
            self.assertFalse(tools[name].side_effect, name)
        self.assertEqual([t.name for t in build_tools({"read_file": lambda a: "x"})], ["read_file"])

    def test_default_gates_use_the_shared_computer_access_switch(self):
        sent = []
        tools = build_tools({"send_email": lambda a: sent.append(a) or "gitti", "read_file": lambda a: "x"})
        replies = iter(['{"tool": "read_file"}', '{"tool": "send_email", "args": {"to": "a@b.c"}}', '{"final": "ok"}'])
        agent = CoworkAgent(llm=lambda s, c: next(replies), tools=tools)
        agent.run("g")  # access is off by default: nothing runs
        self.assertEqual(sent, [])
        access.set_full_access(True)
        asked = []
        access.set_confirmation_handler(lambda text: asked.append(text) or False)
        replies = iter(['{"tool": "send_email", "args": {"to": "a@b.c"}}', '{"final": "ok"}'])
        CoworkAgent(llm=lambda s, c: next(replies), tools=tools).run("g")
        self.assertEqual(sent, [])  # user said no
        self.assertEqual(len(asked), 1)

    def test_added_app_is_a_tool_next_to_the_catalog(self):
        with tempfile.TemporaryDirectory() as tmp:
            exe = Path(tmp) / "Foo.exe"
            exe.write_bytes(b"MZ")
            registry = AppRegistry(Path(tmp) / "apps.json")
            registry.add("Foo", str(exe))
            names = [t.name for t in build_tools({"read_file": lambda a: "x"}, registry)]
            self.assertEqual(names, ["read_file", "app_foo"])


if __name__ == "__main__":
    unittest.main()
