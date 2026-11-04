import base64
import unittest
from unittest import mock

from rei import computer_access as access
from services import drive_service, gmail_service, google_auth, google_calendar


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
        for name in ("trash_email", "delete_calendar_event", "send_email", "upload_drive_file"):
            self.assertFalse(access.authorize_tool(name, {}))
        access.set_confirmation_handler(lambda text: True)
        self.assertTrue(access.authorize_tool("trash_email", {}))

    def test_read_tools_work_without_full_access(self):
        access.set_full_access(False)
        for name in ("read_email_body", "list_drive_files", "read_drive_file"):
            self.assertTrue(access.authorize_tool(name, {}))
        self.assertFalse(access.authorize_tool("upload_drive_file", {}))

    def test_event_time_adds_offset_and_keeps_given_one(self):
        self.assertRegex(google_calendar._event_time("2026-11-03T10:00:00")["dateTime"], r"[+-]\d\d:\d\d$")
        self.assertEqual(google_calendar._event_time("2026-11-03T10:00:00+03:00")["dateTime"][-6:], "+03:00")

    def test_take_stops_after_limit(self):
        self.assertEqual(list(drive_service._take(iter([b"aa", b"bb", b"cc"]), 3)), [b"aa", b"bb"])


class DriveScopeTests(unittest.TestCase):
    def _token(self, scope):
        return {"access_token": "a", "refresh_token": "r", "scope": scope}

    def test_drive_is_requested_at_sign_in(self):
        self.assertIn(google_auth.DRIVE_SCOPE, google_auth.SCOPES)

    def test_token_without_drive_scope_is_rejected_before_any_request(self):
        no_drive = " ".join(s for s in google_auth.SCOPES if s != google_auth.DRIVE_SCOPE)
        with mock.patch.object(google_auth, "load_token", return_value=self._token(no_drive)),                 mock.patch.object(google_auth, "request_with_auth") as req:
            for call in (lambda: drive_service.DriveService().list_files("x"),
                         lambda: drive_service.DriveService().read_file("abc"),
                         lambda: drive_service.DriveService().upload_file(__file__)):
                with self.assertRaisesRegex(google_auth.GoogleAuthRequired, "Google Drive izni verilmemiş.*yeniden bağla"):
                    call()
            req.assert_not_called()

    def test_token_with_drive_scope_lists_files(self):
        with mock.patch.object(google_auth, "load_token", return_value=self._token(" ".join(google_auth.SCOPES))),                 mock.patch.object(google_auth, "request_with_auth") as req:
            req.return_value.json.return_value = {"files": [{"id": "1", "name": "a"}]}
            self.assertEqual(drive_service.DriveService().list_files("a"), [{"id": "1", "name": "a"}])
            self.assertIn("trashed = false", req.call_args.kwargs["params"]["q"])

    def test_old_token_without_recorded_scope_is_not_blocked_up_front(self):
        with mock.patch.object(google_auth, "load_token", return_value=self._token("")):
            google_auth.require_scope(google_auth.DRIVE_SCOPE)

    def test_missing_token_asks_to_connect(self):
        with mock.patch.object(google_auth, "load_token", return_value=None):
            with self.assertRaisesRegex(google_auth.GoogleAuthRequired, "bağlı değil"):
                google_auth.require_scope(google_auth.DRIVE_SCOPE)

    def _response(self, status, text):
        return mock.Mock(status_code=status, text=text)

    def test_drive_api_disabled_and_insufficient_scope_give_turkish_hints(self):
        cases = [(403, '{"error": {"errors": [{"reason": "accessNotConfigured"}]}}', google_auth.GoogleApiDisabled, "API kapalı"),
                 (403, "Request had insufficient authentication scopes", google_auth.GoogleAuthRequired, "izni eksik")]
        for status, text, exc_type, hint in cases:
            with mock.patch.object(google_auth, "get_access_token", return_value="t"):
                with self.assertRaisesRegex(exc_type, hint):
                    google_auth.request_with_auth(lambda url, **kw: self._response(status, text), "https://x")

    def test_tool_returns_the_hint_text_not_a_stack_trace(self):
        from commands.ai_command import AICommand
        command = AICommand.__new__(AICommand)
        command._google_tools_enabled = lambda: True
        with mock.patch.object(drive_service.google_auth, "load_token", return_value=self._token("calendar")):
            text = command._handle_google_tool({"query": "x"}, name="list_drive_files")
        self.assertIn("Google Drive izni verilmemiş", text)
        self.assertNotIn("başarısız", text)


if __name__ == "__main__":
    unittest.main()
