import importlib.util
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from urllib.parse import parse_qs, urlparse
from unittest.mock import Mock, patch

import rei_connections_core as core
from rei import computer_access as access


class ConnectionTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = patch.object(core, "data_dir", return_value=Path(self.tmp.name))
        self.path.start()
        access.set_full_access(False)
        access.set_confirmation_handler(lambda message: False)

    def tearDown(self):
        self.path.stop()
        self.tmp.cleanup()
        access.set_full_access(False)
        access.set_confirmation_handler(lambda message: False)

    def test_encrypted_config_roundtrip_no_plaintext_secret(self):
        core.update_config({"discord_token": "test-private-value"})
        raw = (Path(self.tmp.name) / "accounts.dpapi").read_bytes()
        self.assertNotIn(b"test-private-value", raw)
        self.assertEqual(core.load_config()["discord_token"], "test-private-value")

    def test_corrupt_store_is_preserved(self):
        path = Path(self.tmp.name) / "accounts.dpapi"
        path.write_bytes(b"invalid encrypted data")
        with self.assertRaises(core.ConnectionError):
            core.update_config({"x": 1})
        self.assertEqual(path.read_bytes(), b"invalid encrypted data")

    def test_http_error_never_leaks_token_or_response(self):
        import requests
        for failure in (requests.ConnectionError("https://private-token"), None):
            with patch.object(core.requests, "request", side_effect=failure,
                              return_value=Mock(status_code=403, text="private-token")):
                with self.assertRaises(core.ConnectionError) as caught:
                    core.api("GET", "https://private-token")
                self.assertNotIn("private-token", str(caught.exception))

    def test_redirect_does_not_forward_credentials(self):
        with patch.object(core.requests, "request", return_value=Mock(status_code=302)) as req:
            with self.assertRaises(core.ConnectionError):
                core.api("GET", "https://example.com", headers={"Authorization": "secret"})
            self.assertFalse(req.call_args.kwargs["allow_redirects"])

    def test_telegram_unknown_recipient_has_no_external_effect(self):
        with patch.object(core, "load_config", return_value={"telegram_chats": ["123"]}), patch.object(core, "api") as api:
            with self.assertRaises(core.ConnectionError):
                core.telegram_send({"chat_id": "124", "text": "hello"})
            api.assert_not_called()

    def test_telegram_send_requires_confirmation_even_with_full_access(self):
        access.set_full_access(True)
        config = {"telegram_chats": ["123"], "telegram_token": "123:sample"}
        with patch.object(core, "load_config", return_value=config), patch.object(core, "api") as api:
            with self.assertRaises(core.ConnectionError):
                core.telegram_send({"chat_id": "123", "text": "hello"})
            api.assert_not_called()

    def test_discord_send_disables_mass_mentions(self):
        access.set_full_access(True)
        access.set_confirmation_handler(lambda text: True)
        with patch.object(core, "load_config", return_value={"discord_channels": ["1"]}), \
                patch.object(core, "discord_request", return_value={"id": "2"}) as req:
            self.assertTrue(core.discord_messages({"channel_id": "1", "text": "@everyone"})["sent"])
            self.assertEqual(req.call_args.kwargs["json"]["allowed_mentions"], {"parse": []})

    def test_spotify_control_denied_before_network(self):
        access.set_full_access(True)
        with patch.object(core, "spotify_request") as req:
            with self.assertRaises(core.ConnectionError):
                core.spotify_control({"action": "next"})
            req.assert_not_called()

    def test_whatsapp_url_encodes_draft_and_does_not_send(self):
        access.set_full_access(True)
        access.set_confirmation_handler(lambda text: True)
        with patch.object(core, "brave_open", return_value=True) as opened:
            result = core.open_service({"service": "whatsapp", "phone": "+905551234567", "text": "hello & bye"})
            self.assertFalse(result["sent"])
            self.assertEqual(opened.call_args.args[0], "https://wa.me/905551234567?text=hello+%26+bye")

    def test_phone_ambiguous_devices_rejected(self):
        phone = core.AndroidPhone({"adb_path": "adb"})
        with patch.object(phone, "devices", return_value=[{"serial": "1", "state": "device"}, {"serial": "2", "state": "device"}]):
            with self.assertRaises(core.ConnectionError):
                phone.serial()

    def test_phone_unauthorized_device_rejected(self):
        phone = core.AndroidPhone({"adb_path": "adb"})
        with patch.object(phone, "devices", return_value=[{"serial": "1", "state": "unauthorized"}]):
            with self.assertRaises(core.ConnectionError):
                phone.serial()

    def test_phone_arbitrary_shell_and_storage_traversal_rejected(self):
        for path in ("/data/data/app", "/sdcard/../data", "/sdcard/Download/$(id)", "/sdcard/x;id"):
            with self.assertRaises(ValueError):
                core.AndroidPhone.storage_path(path)
        with self.assertRaises(ValueError):
            core.AndroidPhone({"phone_enabled": True}).perform({"action": "shell", "command": "id"})

    def test_phone_control_denial_does_not_touch_device(self):
        phone = core.AndroidPhone({"phone_enabled": True})
        access.set_full_access(True)
        with patch.object(phone, "command") as command:
            with self.assertRaises(core.ConnectionError):
                phone.perform({"action": "tap", "x": 1, "y": 2})
            command.assert_not_called()

    def test_screenshot_checks_png_before_writing(self):
        phone = core.AndroidPhone({"phone_enabled": True})
        with patch.object(phone, "command", return_value=b"denied"):
            with self.assertRaises(core.ConnectionError):
                phone.perform({"action": "screenshot"})
        self.assertEqual(list(Path(self.tmp.name).iterdir()), [])

    def test_adb_uses_argument_list_hidden_process_and_timeout(self):
        runner = Mock(return_value=subprocess.CompletedProcess([], 0, b"List of devices attached\n1\tdevice model:POCO\n"))
        phone = core.AndroidPhone({"adb_path": "adb.exe"}, runner)
        self.assertEqual(phone.devices()[0]["model"], "POCO")
        self.assertEqual(runner.call_args.args[0], ["adb.exe", "devices", "-l"])
        self.assertNotIn("shell", runner.call_args.kwargs)
        self.assertEqual(runner.call_args.kwargs["timeout"], 25)

    def test_spotify_refresh_preserves_rotating_refresh_token(self):
        token = {"access_token": "old", "refresh_token": "keep", "client_id": "client", "expires_at": 0}
        with patch.object(core, "load_config", return_value={"spotify_token": token}), \
                patch.object(core, "api", side_effect=[{"access_token": "new", "expires_in": 3600}, {}]), \
                patch.object(core, "update_config") as save:
            core.spotify_request("GET", "me/player")
            self.assertEqual(save.call_args.args[0]["spotify_token"]["refresh_token"], "keep")

    def test_spotify_pkce_ignores_wrong_state_before_valid_callback(self):
        observations = {}

        class Server:
            def __init__(self, address, handler):
                observations["server"] = self
                self.handler = handler
                self.queue = []

            def handle_request(self):
                handler = self.handler.__new__(self.handler)
                handler.path = self.queue.pop(0)
                handler.send_error = Mock()
                handler.send_response = Mock()
                handler.send_header = Mock()
                handler.end_headers = Mock()
                handler.wfile = Mock()
                handler.do_GET()
                if handler.send_error.called:
                    observations["rejected"] = handler.send_error.call_args.args[0]

            def server_close(self):
                observations["closed"] = True

        def opened(url):
            query = parse_qs(urlparse(url).query)
            self.assertEqual(query["code_challenge_method"], ["S256"])
            self.assertNotIn("client_secret", query)
            self.assertEqual(query["redirect_uri"], ["http://127.0.0.1:43897/callback"])
            state = query["state"][0]
            observations["server"].queue = ["/callback?state=wrong&code=bad", "/callback?state=" + state + "&code=valid"]
            return True

        with patch.object(core, "load_config", return_value={"spotify_client_id": "a" * 32}), \
                patch.object(core, "HTTPServer", Server), patch.object(core, "brave_open", side_effect=opened), \
                patch.object(core, "api", return_value={"access_token": "sample", "refresh_token": "sample"}) as api, \
                patch.object(core, "update_config") as save:
            self.assertTrue(core.spotify_authorize()["connected"])
            self.assertEqual(observations["rejected"], 400)
            self.assertEqual(api.call_args.kwargs["data"]["code"], "valid")
            self.assertTrue(observations["closed"])
            self.assertEqual(save.call_count, 1)

    def test_phone_file_path_with_spaces_stays_one_remote_argument(self):
        phone = core.AndroidPhone({"phone_enabled": True})
        with patch.object(phone, "command", return_value="file") as cmd:
            phone.perform({"action": "files", "path": "/sdcard/Download/my folder"})
            self.assertEqual(cmd.call_args.args[-1], "'/sdcard/Download/my folder'")

    def test_phone_large_download_rejected_before_pull(self):
        access.set_full_access(True)
        access.set_confirmation_handler(lambda message: True)
        phone = core.AndroidPhone({"phone_enabled": True})
        with patch.object(phone, "command", side_effect=["", str(101 * 1024 * 1024)]) as cmd:
            with self.assertRaises(ValueError):
                phone.perform({"action": "download", "path": "/sdcard/Download/large.zip"})
            self.assertFalse(any(call.args[0] == "pull" for call in cmd.call_args_list))


if __name__ == "__main__":
    unittest.main()
