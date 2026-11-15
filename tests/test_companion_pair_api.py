"""Tests for companion pairing/job/status routes and vendor minification skip."""
import os
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "server"))

os.environ.setdefault("REI_TEST", "1")
os.environ.setdefault("REI_STATE_DIR", tempfile.mkdtemp(prefix="rei-pair-test-"))
os.environ["REI_TOKEN"] = "test-companion-pair-token-1234"


class CompanionPairAndMinifyTests(unittest.TestCase):
    def test_tinh_gon_skips_vendor_files(self):
        import tinh_gon

        self.assertFalse(tinh_gon.nen_duoc("vendor/mediapipe/wasm/vision_wasm_internal.js"))
        self.assertFalse(tinh_gon.nen_duoc("vendor/mediapipe/vision_bundle.mjs"))
        self.assertTrue(tinh_gon.nen_duoc("rei-gesture.js"))
        self.assertTrue(tinh_gon.nen_duoc("rei.css"))

    def test_companion_request_allowed_routes(self):
        from rei.guard import companion_request_allowed, token

        hdrs = {"x-rei-token": token()}
        for allowed in (
            "/rei/state",
            "/rei/devices",
            "/rei/phone",
            "/rei/assistant/hear",
            "/jobs",
            "/jobs/abc123",
            "/approvals/ap1",
            "/status",
            "/phone/results/cmd1",
        ):
            self.assertTrue(companion_request_allowed(allowed, hdrs, "192.168.1.20"), f"should allow {allowed}")

        self.assertFalse(companion_request_allowed("/jobs", hdrs, "8.8.8.8"), "should block public IP")
        self.assertFalse(companion_request_allowed("/jobs", {"x-rei-token": "wrong"}, "192.168.1.20"), "should block bad token")

        for blocked in (
            "/rei/token",
            "/rei/pair",
            "/rei/index",
            "/files",
            "/rei/face/reset",
        ):
            self.assertFalse(companion_request_allowed(blocked, hdrs, "192.168.1.20"), f"should block {blocked}")

    def test_pair_jobs_status_and_vendor_wasm_via_http(self):
        from fastapi.testclient import TestClient
        import main

        orig_gate_active = main.cfgmod.gate_active
        main.cfgmod.gate_active = lambda: True
        try:
            client = TestClient(main.app, client=("127.0.0.1", 50123))

            pair_info = client.get("/rei/pair", headers={"X-REI-Token": "test-companion-pair-token-1234"})
            self.assertEqual(pair_info.status_code, 200, pair_info.text)
            pdata = pair_info.json()
            pin = str(pdata.get("code") or "")
            self.assertRegex(pin, r"^\d{6}$")
            self.assertTrue(pdata.get("svg"))
            self.assertIsInstance(pdata.get("hosts"), list)
            self.assertIsInstance(pdata.get("network"), dict)

            bad_pair = client.post("/pair", json={"code": "000000"})
            if pin != "000000":
                self.assertIn(bad_pair.status_code, (401, 403))

            spaced_pair = client.post("/pair", json={"code": f"{pin[:3]} {pin[3:]}"})
            self.assertEqual(spaced_pair.status_code, 200, spaced_pair.text)
            self.assertTrue(spaced_pair.json().get("token"))

            good_pair = client.post("/pair", json={"code": pin})
            self.assertEqual(good_pair.status_code, 200, good_pair.text)
            paired = good_pair.json()
            self.assertTrue(paired.get("ok"))
            token = paired.get("token")
            self.assertTrue(token)

            headers = {"X-REI-Token": token}
            st = client.get("/status", headers=headers)
            self.assertEqual(st.status_code, 200, st.text)
            self.assertIn("ok", st.json())

            hear = client.post(
                "/rei/assistant/hear",
                headers=headers,
                json={"text": "selam rei", "source": "android"},
            )
            self.assertEqual(hear.status_code, 200, hear.text)
            hdata = hear.json()
            self.assertTrue(hdata.get("ok"))

            jobs_resp = client.get("/jobs", headers=headers)
            self.assertEqual(jobs_resp.status_code, 200, jobs_resp.text)
            jobs = jobs_resp.json().get("jobs", [])
            self.assertGreaterEqual(len(jobs), 1)
            job_id = jobs[0]["id"]

            job_one = client.get(f"/jobs/{job_id}", headers=headers)
            self.assertEqual(job_one.status_code, 200, job_one.text)
            self.assertEqual(job_one.json().get("id"), job_id)

            approval_resp = client.post(
                "/approvals/ap-test-1",
                headers=headers,
                json={"approved": True, "note": "ok"},
            )
            self.assertEqual(approval_resp.status_code, 200, approval_resp.text)

            result_resp = client.post(
                "/phone/results/cmd-test-1",
                headers=headers,
                json={"ok": True, "output": "done"},
            )
            self.assertEqual(result_resp.status_code, 200, result_resp.text)

            wasm_js = client.get("/static/vendor/mediapipe/wasm/vision_wasm_internal.js")
            self.assertEqual(wasm_js.status_code, 200)
            orig_size = (ROOT / "dashboard" / "vendor" / "mediapipe" / "wasm" / "vision_wasm_internal.js").stat().st_size
            self.assertEqual(len(wasm_js.content), orig_size)
        finally:
            main.cfgmod.gate_active = orig_gate_active

    def test_which_adb_finds_custom_roots(self):
        from unittest import mock
        from rei import android

        with tempfile.TemporaryDirectory() as tmp:
            adb_bin = Path(tmp) / "rei" / "connections" / "platform-tools" / ("adb.exe" if os.name == "nt" else "adb")
            adb_bin.parent.mkdir(parents=True, exist_ok=True)
            adb_bin.write_text("stub", encoding="utf-8")
            with mock.patch("shutil.which", return_value=None), mock.patch.dict(
                os.environ,
                {"APPDATA": tmp, "LOCALAPPDATA": tmp, "ANDROID_SDK_ROOT": "", "ANDROID_HOME": ""},
                clear=False,
            ):
                resolved = android.which_adb()
            self.assertTrue(resolved)
            if os.name == "nt":
                self.assertTrue(Path(resolved).is_file())


if __name__ == "__main__":
    unittest.main()
