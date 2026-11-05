"""REI release discovery and verified installer staging, independent of the GUI."""
from dataclasses import dataclass
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import shutil
import sys
import tempfile
from urllib.parse import urlsplit
from urllib.request import Request, HTTPRedirectHandler, build_opener

REPOSITORY = "jagwey/rei-releases"
API_URL = f"https://api.github.com/repos/{REPOSITORY}/releases/latest"
RELEASES_URL = f"https://github.com/{REPOSITORY}/releases"
MAX_INSTALLER_SIZE = 1024 * 1024 * 1024
ALLOWED_HOSTS = frozenset({"github.com", "api.github.com", "release-assets.githubusercontent.com",
                           "objects.githubusercontent.com"})


def version_tuple(value: str) -> tuple[int, int, int]:
    if not isinstance(value, str) or not re.fullmatch(r"\d+\.\d+\.\d+", value):
        raise ValueError("Kararlı sürüm numarası geçersiz")
    return tuple(map(int, value.split(".")))


def validate_url(url: str) -> str:
    parsed = urlsplit(url)
    if (parsed.scheme != "https" or parsed.hostname not in ALLOWED_HOSTS
            or parsed.username or parsed.password or parsed.port not in (None, 443)):
        raise ValueError("Güncelleme adresine izin verilmiyor")
    return url


class ReleaseRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        validate_url(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def open_release_url(url: str):
    validate_url(url)
    return build_opener(ReleaseRedirect()).open(Request(url, headers={
        "User-Agent": "REI-Updater", "Accept": "application/vnd.github+json" if url == API_URL else "application/octet-stream"
    }), timeout=30)


@dataclass(frozen=True)
class Release:
    version: str
    name: str
    url: str
    size: int
    sha256: str
    notes_url: str

    def validate(self):
        version_tuple(self.version)
        if self.name != f"REI-Setup-{self.version}.exe":
            raise ValueError("Kurulum dosyası adı geçersiz")
        if self.url != f"{RELEASES_URL}/download/v{self.version}/{self.name}":
            raise ValueError("Kurulum dosyası başka bir depodan geliyor")
        if self.notes_url != f"{RELEASES_URL}/tag/v{self.version}":
            raise ValueError("Sürüm notu adresi geçersiz")
        if type(self.size) is not int or not 0 < self.size <= MAX_INSTALLER_SIZE:
            raise ValueError("Kurulum dosyası boyutu geçersiz")
        if not isinstance(self.sha256, str) or not re.fullmatch(r"[a-f0-9]{64}", self.sha256):
            raise ValueError("Kurulum dosyası hash değeri geçersiz")
        return self


def parse_release(data: dict, current_version: str) -> Release | None:
    current = version_tuple(current_version)
    if not isinstance(data, dict) or data.get("draft") is not False or data.get("prerelease") is not False:
        return None
    tag = data.get("tag_name", "")
    if not isinstance(tag, str) or not tag.startswith("v"):
        raise ValueError("Sürüm etiketi geçersiz")
    version = tag[1:]
    if version_tuple(version) <= current:
        return None
    name = f"REI-Setup-{version}.exe"
    candidates = [asset for asset in data.get("assets", []) if asset.get("name") == name]
    if len(candidates) != 1:
        return None  # Source-only or still-uploading releases must not trigger installation.
    asset = candidates[0]
    digest = asset.get("digest", "")
    if asset.get("state") != "uploaded" or not isinstance(digest, str) or not digest.startswith("sha256:"):
        raise ValueError("GitHub kurulum dosyası bütünlüğünü doğrulamadı")
    return Release(version, name, asset.get("browser_download_url", ""), asset.get("size"),
                   digest[7:], data.get("html_url", "")).validate()


def latest_release(current_version: str) -> Release | None:
    with open_release_url(API_URL) as response:
        raw = response.read(1024 * 1024 + 1)
    if len(raw) > 1024 * 1024:
        raise ValueError("GitHub yanıtı çok büyük")
    return parse_release(json.loads(raw), current_version)


def verify_installer(path: Path, release: Release) -> bool:
    release.validate()
    if not path.is_file() or path.stat().st_size != release.size:
        return False
    with path.open("rb") as handle:
        digest = hashlib.file_digest(handle, "sha256").hexdigest()
    return digest == release.sha256


def stage_installer(release: Release, cache: Path) -> Path:
    release.validate()
    cache.mkdir(parents=True, exist_ok=True)
    target = cache / release.name
    if verify_installer(target, release):
        return target
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(dir=cache, prefix="download-", suffix=".part", delete=False) as handle:
            temporary = Path(handle.name)
            total = 0
            digest = hashlib.sha256()
            with open_release_url(release.url) as response:
                while chunk := response.read(1024 * 1024):
                    total += len(chunk)
                    if total > release.size:
                        raise ValueError("İndirme beklenen boyutu aştı")
                    handle.write(chunk)
                    digest.update(chunk)
            handle.flush()
            os.fsync(handle.fileno())
        if total != release.size or digest.hexdigest() != release.sha256:
            raise ValueError("Güncelleme SHA-256 doğrulaması başarısız")
        os.replace(temporary, target)
        return target
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def installed_location(executable: Path) -> bool:
    expected = Path(os.environ.get("LOCALAPPDATA", "")) / "Programs/REI/REI.exe"
    return executable.resolve() == expected.resolve() and (executable.parent / "rei-install.ini").is_file()


def launch_updater(installer: Path, release: Release, executable: Path, parent_pid: int):
    if os.name != "nt" or not installed_location(executable) or not verify_installer(installer, release):
        raise PermissionError("Güncelleme yalnızca doğrulanmış REI kurulumuna uygulanabilir")
    if type(parent_pid) is not int or parent_pid < 1:
        raise ValueError("Geçersiz süreç kimliği")
    bundled = Path(getattr(sys, "_MEIPASS", executable.parent)) / "REI-Updater.exe"
    helper = installer.parent / f"REI-Updater-{release.version}.exe"
    shutil.copyfile(bundled, helper)
    return subprocess.Popen([str(helper), str(installer), release.version, release.sha256,
                             str(release.size), str(executable), str(parent_pid)],
                            env={**os.environ, "PYINSTALLER_RESET_ENVIRONMENT": "1"},
                            creationflags=subprocess.CREATE_NO_WINDOW)
