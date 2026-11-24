"""The login screen's phone pairing QR goes to a browser on this machine only.

The QR carries the access token and the login screen has no session yet, so LAN, public and
proxied (tunnel on 127.0.0.1 with a forwarding header) clients must get neither QR nor token.
"""
import os
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "server"))

os.environ.setdefault("REI_TEST", "1")
os.environ.setdefault("REI_STATE_DIR", tempfile.mkdtemp(prefix="lunax-login-pair-"))
os.environ.setdefault("REI_TOKEN", "test-login-pair-token-98765")

PATH = "/lunax/login-pair"
BASE = "http://127.0.0.1:7777"  # a browser on this machine names a loopback Host


class LoginPairQrTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from fastapi import FastAPI
        from devices import api as devices_api
        from server.rei_ext import LanOnly
        from rei import guard

        global TOKEN
        TOKEN = guard.token()  # whatever token this process uses (other test modules may set it first)

        app = FastAPI()
        app.include_router(devices_api.router)
        app.add_middleware(LanOnly)
        cls.app = app

    def _client(self, ip):
        from fastapi.testclient import TestClient
        return TestClient(self.app, client=(ip, 51234), base_url=BASE)

    def _assert_no_secret(self, resp):
        self.assertNotIn(TOKEN, resp.text)
        self.assertNotIn("rei://pair", resp.text)
        self.assertNotIn("<svg", resp.text)

    def test_loopback_gets_qr_and_token(self):
        r = self._client("127.0.0.1").get(PATH)
        self.assertEqual(r.status_code, 200, r.text)
        data = r.json()
        self.assertTrue(data.get("ok"))
        self.assertTrue(data.get("available"))
        self.assertIn("token=" + TOKEN, data.get("payload", ""))
        self.assertRegex(str(data.get("code") or ""), r"^\d{6}$")

    def test_lan_client_gets_nothing(self):
        r = self._client("192.168.1.44").get(PATH)
        self.assertIn(r.status_code, (401, 403))
        self._assert_no_secret(r)

    def test_lan_client_with_token_header_gets_nothing(self):
        r = self._client("192.168.1.44").get(PATH, headers={"X-Lunax-Token": TOKEN + "x"})
        self.assertIn(r.status_code, (401, 403))
        self._assert_no_secret(r)

    def test_public_client_gets_nothing(self):
        r = self._client("8.8.8.8").get(PATH)
        self.assertIn(r.status_code, (401, 403))
        self._assert_no_secret(r)

    def test_proxied_loopback_gets_nothing(self):
        for hdr in ("X-Forwarded-For", "CF-Connecting-IP", "X-Real-IP", "Forwarded"):
            r = self._client("127.0.0.1").get(PATH, headers={hdr: "203.0.113.9"})
            self.assertEqual(r.status_code, 403, hdr)
            self._assert_no_secret(r)

    def test_dns_rebinding_host_gets_nothing(self):
        """A page on an attacker domain rebound to 127.0.0.1: same-origin, loopback, no proxy header."""
        from fastapi.testclient import TestClient
        for base in ("http://evil.example:7777", "http://127.0.0.1.evil.example", "http://localhost.evil.example:7777"):
            r = TestClient(self.app, client=("127.0.0.1", 51234), base_url=base).get(
                PATH, headers={"Sec-Fetch-Site": "same-origin"})
            self.assertEqual(r.status_code, 403, base)
            self._assert_no_secret(r)

    def test_loopback_host_variants_accepted(self):
        from fastapi.testclient import TestClient
        for host in ("localhost:7777", "[::1]:7777", "127.0.0.1", "LOCALHOST"):
            r = TestClient(self.app, client=("127.0.0.1", 51234), base_url=BASE).get(PATH, headers={"Host": host})
            self.assertEqual(r.status_code, 200, host)

    def test_rotate_is_ignored_without_session(self):
        first = self._client("127.0.0.1").get(PATH).json()["code"]
        again = self._client("127.0.0.1").get(PATH + "?rotate=1").json()["code"]
        self.assertEqual(first, again)

    def test_true_client_ip_header_refused(self):
        r = self._client("127.0.0.1").get(PATH, headers={"True-Client-IP": "203.0.113.9"})
        self.assertEqual(r.status_code, 403)
        self._assert_no_secret(r)

    def test_cross_site_page_gets_nothing(self):
        r = self._client("127.0.0.1").get(PATH, headers={"Sec-Fetch-Site": "cross-site"})
        self.assertEqual(r.status_code, 403)
        self._assert_no_secret(r)

    def test_full_app_login_gate(self):
        """Through main.app with login on and no session cookie, as the login screen calls it."""
        from fastapi.testclient import TestClient
        import main

        orig = main.cfgmod.gate_active
        main.cfgmod.gate_active = lambda: True
        try:
            local = TestClient(main.app, client=("127.0.0.1", 50123), base_url=BASE).get(PATH)
            self.assertEqual(local.status_code, 200, local.text)
            self.assertIn("token=" + TOKEN, local.json().get("payload", ""))
            lan = TestClient(main.app, client=("192.168.1.44", 50123), base_url=BASE).get(PATH)
            self.assertIn(lan.status_code, (401, 403))
            self._assert_no_secret(lan)
            rebound = TestClient(main.app, client=("127.0.0.1", 50123), base_url="http://evil.example:7777").get(
                PATH, headers={"Sec-Fetch-Site": "same-origin"})
            self.assertIn(rebound.status_code, (401, 403))
            self._assert_no_secret(rebound)
            proxied = TestClient(main.app, client=("127.0.0.1", 50123), base_url=BASE).get(
                PATH, headers={"X-Forwarded-For": "203.0.113.9"})
            self.assertIn(proxied.status_code, (401, 403))
            self._assert_no_secret(proxied)
        finally:
            main.cfgmod.gate_active = orig

    def test_route_handler_refuses_lan_even_without_middleware(self):
        from fastapi import FastAPI
        from fastapi.testclient import TestClient
        from devices import api as devices_api

        bare = FastAPI()
        bare.include_router(devices_api.router)
        r = TestClient(bare, client=("192.168.1.44", 51234), base_url=BASE).get(PATH)
        self.assertEqual(r.status_code, 403)
        self._assert_no_secret(r)


if __name__ == "__main__":
    unittest.main()
