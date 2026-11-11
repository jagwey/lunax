"""Publish binary-only releases; never upload a source archive or local settings."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import tempfile

REPOSITORY = "jagwey/rei-releases"


def gh(*args):
    result = subprocess.run(["gh", *args], check=True, capture_output=True, text=True)
    return result.stdout


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--files-dir", type=Path, required=True)
    parser.add_argument("--version", required=True)
    parser.add_argument("--tag", required=True)
    parser.add_argument("--notes-file", type=Path, required=True)
    parser.add_argument("--plan", action="store_true", help="List files without contacting GitHub")
    parser.add_argument("--publish", action="store_true", help="Publish after verifying all uploaded hashes")
    parser.add_argument("--latest", action="store_true", help="Promote a stable release to latest")
    args = parser.parse_args()
    if not re.fullmatch(r"\d+\.\d+\.\d+", args.version):
        parser.error("Numeric Windows version required")
    if not re.fullmatch(r"v" + re.escape(args.version) + r"(?:-(?:alpha|beta|rc)\.\d+)?", args.tag):
        parser.error("Tag must match the binary version")
    prerelease = args.tag != "v" + args.version
    if args.latest and prerelease:
        parser.error("A preview cannot replace the latest stable release")
    if not args.notes_file.is_file():
        parser.error("Release notes file is missing")
    # Explicit allowlist: source ZIPs, keys, settings, dependencies and arbitrary
    # files in the artifact directory can never become public release assets.
    files = [args.files_dir / f"REI-Setup-{args.version}.exe",
             args.files_dir / f"REI-Portable-{args.version}.zip"]
    if not all(path.is_file() for path in files):
        parser.error("Both the verified installer and portable ZIP are required")
    report = args.files_dir / "verification.txt"
    if not report.is_file():
        parser.error("verification.txt is required")
    files.append(report)
    # Optional Android companion: only a signed, versioned APK name is allowed.
    apks = sorted(p for p in args.files_dir.glob("REI-Android-*.apk")
                  if re.fullmatch(r"REI-Android-\d+\.\d+\.\d+\.apk", p.name))
    if len(apks) > 1:
        parser.error("Only one Android APK may be attached")
    files.extend(apks)
    if args.plan:
        print(json.dumps({"repository": REPOSITORY, "tag": args.tag,
                          "files": [p.name for p in files] + ["SHA256SUMS.txt"]}, indent=2))
        return
    repo = json.loads(gh("api", f"repos/{REPOSITORY}"))
    if repo["private"]:
        raise RuntimeError("The binary distribution repository must be public")
    with tempfile.TemporaryDirectory(prefix="rei-distribution-") as directory:
        checksums = Path(directory) / "SHA256SUMS.txt"
        checksums.write_text("".join(f"{digest(p)}  {p.name}\n" for p in files), encoding="ascii")
        files.append(checksums)
        command = ["release", "create", args.tag, "--repo", REPOSITORY,
                   "--draft", "--latest=false", "--target", repo["default_branch"],
                   "--title", f"REI {args.tag.removeprefix('v')}",
                   "--notes-file", str(args.notes_file)]
        if prerelease:
            command.append("--prerelease")
        gh(*command, *(str(p) for p in files))
        release = json.loads(gh("release", "view", args.tag, "--repo", REPOSITORY, "--json", "assets,isDraft,isPrerelease"))
        if not release["isDraft"] or release["isPrerelease"] != prerelease:
            raise RuntimeError("Release state changed unexpectedly")
        assets = {asset["name"]: asset for asset in release["assets"]}
        if set(assets) != {p.name for p in files}:
            raise RuntimeError("Unexpected release assets; draft left unpublished")
        for path in files:
            asset = assets[path.name]
            if (asset["state"] != "uploaded" or asset["size"] != path.stat().st_size
                    or asset["digest"] != "sha256:" + digest(path)):
                raise RuntimeError(f"Verification failed for {path.name}; draft left unpublished")
        if args.publish:
            gh("release", "edit", args.tag, "--repo", REPOSITORY, "--draft=false",
               "--latest=" + ("true" if args.latest else "false"))
    print(f"https://github.com/{REPOSITORY}/releases/tag/{args.tag}")


if __name__ == "__main__":
    main()
