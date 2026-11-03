import base64
from pathlib import Path
import sys
import unittest
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "desktop"))

from rei import computer_access as access
from services import drive_service, gmail_service


def _b64(text: str) -> str:
    return base64.urlsafe_b64encode(text.encode()).decode().rstrip("=")


class GoogleToolTests(unittest.TestCase):
    def tearDown(self):
        access.set_full_access(False)
        access.set_confirmation_handler(lambda description: False)

    def test_plain_text_finds_nested_part(self):
        payload = {"mimeType": "multipart/mixed", "parts": [
            {"mimeType": "text/html", "body": {"data": _b64("<b>x</b>")}},
            {"mimeType": "multipart/alternative", "parts": [
                {"mimeType": "text/plain", "body": {"data": _b64("Merhaba dünya")}}]},
        ]}
        self.assertEqual(gmail_service._plain_text(payload), "Merhaba dünya")

    def test_invalid_message_id_rejected_before_request(self):
        with mock.patch.object(gmail_service.google_auth, "request_with_auth") as req:
            for bad in ("", "../drafts", "abc/def"):
                with self.assertRaises(ValueError):
                    gmail_service.GmailService().trash_email(bad)
            req.assert_not_called()

    def test_drive_query_escapes_quotes(self):
        q = drive_service._drive_query("o'neil\\x")
        self.assertIn("name contains 'o\\'neil\\\\x'", q)
        self.assertTrue(q.startswith("trashed = false"))

    def test_destructive_google_tools_need_confirmation(self):
        access.set_full_access(True)
        for name in ("trash_email", "delete_calendar_event", "send_email"):
            self.assertFalse(access.authorize_tool(name, {}))
        access.set_confirmation_handler(lambda text: True)
        self.assertTrue(access.authorize_tool("trash_email", {}))

    def test_read_tools_work_without_full_access(self):
        access.set_full_access(False)
        for name in ("read_email_body", "list_drive_files", "read_drive_file"):
            self.assertTrue(access.authorize_tool(name, {}))
        self.assertFalse(access.authorize_tool("upload_drive_file", {}))


if __name__ == "__main__":
    unittest.main()
