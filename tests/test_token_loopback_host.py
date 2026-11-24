"""/lunax/token and /rei/token hand the access token to a browser on this machine only.

Same rule as /lunax/login-pair: direct loopback, no forwarding header, and a Host header naming
this machine. The Host check closes DNS rebinding (attacker domain resolved to 127.0.0.1).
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
os.environ.setdefault("REI_STATE_DIR", tempfile.mkdtemp(prefix="lunax-token-host-"))
os.environ.setdefault("REI_TOKEN", "test-token-host-24680")

PATHS = ("/lunax/token", "/rei/token")
BASE = "http://127.0.0.1:7777"


class TokenLoopbackHostTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from fastapi import FastAPI
        from devices import api as devices_api
        from server.rei_ext import LanOnly
        from rei import guard

        cls.token = guard.token()
        app = FastAPI()
        app.include_router(devices_api.router)
        app.add_middleware(LanOnly)
        cls.app = app

    def _client(self, ip="127.0.0.1", base=BASE):
        from fastapi.testclient import TestClient
        return TestClient(self.app, client=(ip, 51234), base_url=base)

    def test_loopback_host_gets_token(self):
        for path in PATHS:
            r = self._client().get(path)
            self.assertEqual(r.status_code, 200, path)
            self.assertEqual(r.json().get("token"), self.token)

    def test_loopback_host_variants_accepted(self):
        for host in ("localhost:7777", "[::1]:7777", "127.0.0.1", "LOCALHOST"):
            r = self._client().get("/lunax/token", headers={"Host": host})
            self.assertEqual(r.status_code, 200, host)

    def test_dns_rebinding_host_refused(self):
        for base in ("http://evil.example:7777", "http://127.0.0.1.evil.example", "http://localhost.evil.example:7777"):
            for path in PATHS:
                r = self._client(base=base).get(path, headers={"Sec-Fetch-Site": "same-origin"})
                self.assertEqual(r.status_code, 403, base + path)
                self.assertNotIn(self.token, r.text)

    def test_lan_and_proxied_still_refused(self):
        r = self._client("192.168.1.44").get("/lunax/token")
        self.assertIn(r.status_code, (401, 403))
        self.assertNotIn(self.token, r.text)
        r = self._client().get("/lunax/token", headers={"X-Forwarded-For": "203.0.113.9"})
        self.assertEqual(r.status_code, 403)
        self.assertNotIn(self.token, r.text)

    def test_desktop_and_launchers_use_loopback_host(self):
        """Every caller that fetches the token loads the app on 127.0.0.1, so it keeps working."""
        desk = (ROOT / "lunax_desktop.py").read_text(encoding="utf-8")
        self.assertIn('self.base_url = f"http://127.0.0.1:{self.port}"', desk)
        for name in ("open-lunax.vbs", "start-lunax.vbs", "Lunax.bat"):
            src = (ROOT / name).read_text(encoding="utf-8", errors="replace")
            self.assertIn("http://127.0.0.1:", src, name)


if __name__ == "__main__":
    unittest.main()
