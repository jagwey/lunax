import json
from pathlib import Path
import socket
import tempfile
import time
import unittest
from unittest.mock import patch
import requests
import rei_companion_bridge as bridge
import rei_connections_core as core


class CompanionTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.directory = patch.object(core, "data_dir", return_value=Path(self.tmp.name))
        self.directory.start()
        bridge._attempts.clear()
        bridge._events.clear()
        bridge._jobs.clear()
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            self.port = sock.getsockname()[1]
        self.port_patch = patch.object(bridge, "PORT", self.port)
        self.port_patch.start()
        bridge.start(lambda text: "REI: " + text)
        self.url = f"http://127.0.0.1:{self.port}"

    def tearDown(self):
        bridge.stop()
        self.port_patch.stop()
        self.directory.stop()
        self.tmp.cleanup()

    def paired_headers(self):
        code = bridge.create_pairing_code()
        result = requests.post(self.url + "/pair", json={"code": code}, timeout=5)
        self.assertEqual(result.status_code, 200)
        return {"Authorization": "Bearer " + result.json()["token"]}

    def test_status_requires_pairing_and_server_is_loopback_only(self):
        self.assertEqual(bridge._server.server_address[0], "127.0.0.1")
        self.assertEqual(requests.get(self.url + "/status", timeout=5).status_code, 401)

    def test_code_one_use_and_only_token_hash_is_stored(self):
        code = bridge.create_pairing_code()
        token = requests.post(self.url + "/pair", json={"code": code}, timeout=5).json()["token"]
        config = core.load_config()
        self.assertNotIn(token, json.dumps(config))
        self.assertEqual(requests.post(self.url + "/pair", json={"code": code}, timeout=5).status_code, 400)
        self.assertTrue(bridge.authorized("Bearer " + token))

    def test_browser_origins_and_wrong_hosts_rejected(self):
        headers = self.paired_headers()
        for extra in ({"Origin": "https://example.com"}, {"Host": "evil.invalid"}):
            result = requests.get(self.url + "/events", headers={**headers, **extra}, timeout=5)
            self.assertEqual(result.status_code, 401)

    def test_jobs_return_real_runner_result_and_events_have_cursor(self):
        headers = self.paired_headers()
        result = requests.post(self.url + "/chat", headers=headers, json={"text": "merhaba"}, timeout=5)
        self.assertEqual(result.status_code, 202)
        job_id = result.json()["job_id"]
        result = requests.get(self.url + "/jobs/" + job_id, headers=headers, timeout=5)
        self.assertEqual(result.json()["reply"], "REI: merhaba")
        events = requests.get(self.url + "/events", headers=headers, timeout=5).json()
        self.assertEqual(events["events"][-1]["kind"], "completed")
        later = requests.get(self.url + "/events?after=" + str(events["cursor"]), headers=headers, timeout=5).json()
        self.assertEqual(later["events"], [])

    def test_expired_code_and_repeated_bad_attempts_fail(self):
        code = bridge.create_pairing_code()
        core.update_config({"companion_pair_expires": time.time() - 1})
        with self.assertRaises(ValueError):
            bridge.pair(code)
        for _ in range(6):
            with self.assertRaises(ValueError):
                bridge.pair("000000")

    def _approval_job(self, approve):
        core.computer_access.set_full_access(True)
        def runner(text):
            core.authorize_action("Test işlemi", {"target": "test"})
            return "İşlem yapıldı"
        bridge._runner = runner
        headers = self.paired_headers()
        response = requests.post(self.url + "/chat", headers=headers, json={"text": "test"}, timeout=5)
        job_id = response.json()["job_id"]
        for _ in range(100):
            job = requests.get(self.url + "/jobs/" + job_id, headers=headers, timeout=5).json()
            if job["state"] == "approval_required":
                break
            time.sleep(.01)
        self.assertEqual(job["state"], "approval_required")
        approval_id = job["approval"]["id"]
        answer = requests.post(self.url + "/approvals/" + approval_id, headers=headers, json={"approved": approve}, timeout=5)
        self.assertEqual(answer.status_code, 200)
        for _ in range(100):
            result = requests.get(self.url + "/jobs/" + job_id, headers=headers, timeout=5).json()
            if result["state"] in {"completed", "failed"}:
                break
            time.sleep(.01)
        core.computer_access.set_full_access(False)
        return result

    def test_mobile_approval_is_required_and_accepts_explicit_true(self):
        self.assertEqual(self._approval_job(True)["reply"], "İşlem yapıldı")

    def test_mobile_denial_prevents_side_effect(self):
        result = self._approval_job(False)
        self.assertEqual(result["state"], "failed")
        self.assertIn("onaylanmadı", result["reply"])

    def test_unknown_approval_cannot_grant_permission(self):
        headers = self.paired_headers()
        result = requests.post(self.url + "/approvals/not-a-real-id", headers=headers, json={"approved": True}, timeout=5)
        self.assertEqual(result.status_code, 409)

    def test_desktop_confirmations_keep_their_original_handler(self):
        previous = bridge._previous_confirmation
        try:
            bridge._previous_confirmation = lambda text: text == "desktop"
            self.assertTrue(bridge.route_confirmation("desktop"))
            self.assertFalse(bridge.route_confirmation("other"))
        finally:
            bridge._previous_confirmation = previous

    def test_model_info_does_not_include_api_keys(self):
        info = bridge.model_info()
        self.assertEqual(set(info), {"provider", "model", "computer_access", "bridge_version", "session"})


if __name__ == "__main__":
    unittest.main()
