from pathlib import Path
import tempfile
import unittest
from rei import computer_access as access


class ComputerAccessTests(unittest.TestCase):
    def tearDown(self):
        access.set_full_access(False)
        access.set_confirmation_handler(lambda description: False)

    def test_session_access_is_required_for_execution(self):
        access.set_full_access(False)
        self.assertTrue(access.authorize_tool("list_directory", {"path": "C:/"}))
        self.assertFalse(access.authorize_tool("execute_shell_command", {"command": "whoami"}))
        access.set_full_access(True)
        self.assertFalse(access.authorize_tool("execute_shell_command", {"command": "whoami"}))
        access.set_confirmation_handler(lambda description: True)
        self.assertTrue(access.authorize_tool("execute_shell_command", {"command": "whoami"}))

    def test_delete_is_not_authorized_by_full_access_alone(self):
        access.set_full_access(True)
        self.assertFalse(access.authorize_tool("delete_file", {"path": "a.txt"}))
        previews = []
        access.set_confirmation_handler(lambda text: previews.append(text) or True)
        self.assertTrue(access.authorize_tool("delete_file", {"path": "a.txt"}))
        self.assertIn("a.txt", previews[0])

    def test_overwrite_requires_explicit_confirmation(self):
        access.set_full_access(True)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "existing.txt"
            path.write_text("existing")
            self.assertFalse(access.authorize_tool("write_file", {"file_path": str(path), "content": "new"}))
            self.assertEqual(path.read_text(), "existing")
