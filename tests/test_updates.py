from dataclasses import replace
import hashlib
import io
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch

from rei.updates import Release, RELEASES_URL, parse_release, stage_installer, verify_installer, validate_url
from rei.update_helper import apply_update

BODY = b"verified installer fixture"


def release():
    return Release("1.1.2", "REI-Setup-1.1.2.exe", f"{RELEASES_URL}/download/v1.1.2/REI-Setup-1.1.2.exe",
                   len(BODY), hashlib.sha256(BODY).hexdigest(), f"{RELEASES_URL}/tag/v1.1.2")


def payload():
    r = release()
    return {"draft": False, "prerelease": False, "tag_name": "v1.1.2", "html_url": r.notes_url,
            "assets": [{"name": r.name, "size": r.size, "state": "uploaded",
                        "browser_download_url": r.url, "digest": "sha256:" + r.sha256}]}


class ReleaseUpdateTests(unittest.TestCase):
    def test_private_source_repository_is_not_an_update_source(self):
        self.assertEqual(RELEASES_URL, "https://github.com/jagwey/rei-releases/releases")
        data = payload()
        data["assets"][0]["browser_download_url"] = release().url.replace("/rei-releases/", "/rei/")
        with self.assertRaises(ValueError):
            parse_release(data, "1.1.1")

    def test_latest_version_and_uploaded_installer_are_required(self):
        self.assertEqual(parse_release(payload(), "1.1.1"), release())
        self.assertIsNone(parse_release(payload(), "1.1.2"))
        self.assertIsNone(parse_release(payload(), "1.1.3"))
        for field in ("draft", "prerelease"):
            data = payload()
            data[field] = True
            self.assertIsNone(parse_release(data, "1.1.1"))
        data = payload()
        data["assets"] = []
        self.assertIsNone(parse_release(data, "1.1.1"))

    def test_missing_hash_or_foreign_repository_is_rejected(self):
        for change in ({"digest": ""}, {"browser_download_url": "https://github.com/other/repo/x.exe"},
                       {"size": True}, {"digest": "sha256:" + "g" * 64}):
            data = payload()
            data["assets"][0].update(change)
            with self.assertRaises(ValueError):
                parse_release(data, "1.1.1")

    def test_redirects_must_stay_on_https_release_hosts(self):
        for url in ("http://github.com/x", "https://evil.test/x", "https://github.com@evil.test/x",
                    "https://github.com.evil.test/x", "https://github.com:444/x"):
            with self.assertRaises(ValueError):
                validate_url(url)
        self.assertTrue(validate_url("https://release-assets.githubusercontent.com/x?signature=y"))

    def test_download_is_verified_before_rename(self):
        with tempfile.TemporaryDirectory() as directory, patch("rei.updates.open_release_url", return_value=io.BytesIO(BODY)):
            path = stage_installer(release(), Path(directory))
            self.assertTrue(verify_installer(path, release()))
            self.assertEqual(list(Path(directory).glob("*.part")), [])

    def test_corrupt_or_oversized_download_is_not_staged(self):
        for body in (b"short", BODY + b"unexpected"):
            with tempfile.TemporaryDirectory() as directory, patch("rei.updates.open_release_url", return_value=io.BytesIO(body)):
                with self.assertRaises(ValueError):
                    stage_installer(release(), Path(directory))
                self.assertEqual(list(Path(directory).iterdir()), [])

    def test_valid_cached_installer_does_not_download_again(self):
        with tempfile.TemporaryDirectory() as directory, patch("rei.updates.open_release_url") as network:
            path = Path(directory) / release().name
            path.write_bytes(BODY)
            self.assertEqual(stage_installer(release(), Path(directory)), path)
            network.assert_not_called()

    def test_helper_waits_and_reverifies_before_running_setup(self):
        with tempfile.TemporaryDirectory() as directory, patch("rei.update_helper.installed_location", return_value=True):
            installer = Path(directory) / release().name
            installer.write_bytes(BODY)
            order = []
            def wait(pid):
                order.append("wait")
            def run(args, **kwargs):
                order.append("run")
                self.assertIn("/VERYSILENT", args)
                self.assertFalse(kwargs["shell"])
                return Mock(returncode=0)
            apply_update(installer, release(), Path("REI.exe"), 123, wait=wait, run=run)
            self.assertEqual(order, ["wait", "run"])

    def test_helper_refuses_tampering_and_never_starts_installer(self):
        with tempfile.TemporaryDirectory() as directory, patch("rei.update_helper.installed_location", return_value=True):
            installer = Path(directory) / release().name
            installer.write_bytes(BODY)
            def wait(pid):
                installer.write_bytes(b"tampered")
            runner = Mock()
            with self.assertRaises(ValueError):
                apply_update(installer, release(), Path("REI.exe"), 123, wait=wait, run=runner)
            runner.assert_not_called()

    def test_helper_does_not_install_while_parent_is_running(self):
        with patch("rei.update_helper.installed_location", return_value=True):
            runner = Mock()
            with self.assertRaises(TimeoutError):
                apply_update(Path("setup.exe"), release(), Path("REI.exe"), 123,
                             wait=Mock(side_effect=TimeoutError()), run=runner)
            runner.assert_not_called()

    def test_helper_will_not_update_arbitrary_application_paths(self):
        with patch("rei.update_helper.installed_location", return_value=False):
            waiter = Mock()
            with self.assertRaises(PermissionError):
                apply_update(Path("setup.exe"), release(), Path("other.exe"), 123, wait=waiter)
            waiter.assert_not_called()
