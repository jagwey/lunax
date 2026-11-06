"""Build the standalone REI Windows x64 directory from pinned upstream builds.

SPDX-License-Identifier: Apache-2.0
Use a fresh output directory; never merges into a user's existing installation.
"""
import argparse
import json
from pathlib import Path
import shutil
import subprocess


def run(*args, cwd):
    subprocess.run([str(value) for value in args], cwd=cwd, check=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--aionui', type=Path, required=True, help='Built pinned AionUi checkout')
    parser.add_argument('--backend', type=Path, required=True, help='Built pinned aioncore.exe')
    parser.add_argument('--bun', required=True, help='Bun executable')
    parser.add_argument('--output', type=Path, required=True, help='New standalone output directory')
    args = parser.parse_args()
    repo = Path(__file__).resolve().parents[1]
    upstream = args.aionui.resolve(strict=True)
    backend = args.backend.resolve(strict=True)
    output = args.output.resolve()
    if output.exists():
        raise SystemExit('Output already exists; choose a fresh directory')
    stage = repo / 'build' / 'runtime-stage'
    if stage.exists():
        raise SystemExit('Runtime stage already exists; preserve it and use a fresh checkout for rebuild')
    stage.mkdir(parents=True)
    for name in ['out', 'public', 'patches']:
        shutil.copytree(upstream / name, stage / name)
    shutil.copy2(repo / 'desktop/bootstrap.cjs', stage / 'bootstrap.cjs')
    shutil.copy2(repo / 'desktop/runtime-package.json', stage / 'package.json')
    shutil.copy2(repo / 'desktop/runtime.bun.lock', stage / 'bun.lock')
    shutil.copy2(upstream / 'LICENSE', stage / 'LICENSE')
    run(args.bun, 'install', '--frozen-lockfile', '--production', '--ignore-scripts', '--linker', 'hoisted', cwd=stage)
    shutil.copytree(upstream / 'node_modules/electron/dist', output)
    (output / 'electron.exe').rename(output / 'REI.exe')
    # This is a newly created output, not a user's installation.
    (output / 'resources/default_app.asar').unlink()
    app = output / 'resources/app'
    shutil.copytree(stage, app, ignore=lambda folder, names: {'bun.lock', 'patches'} if Path(folder) == stage else set())
    shutil.copytree(upstream / 'out/main/static', app / 'static')
    shutil.copytree(upstream / 'public', output / 'resources', dirs_exist_ok=True)
    shutil.copy2(upstream / 'resources/app.png', output / 'resources/app.png')
    binary_dir = output / 'resources/bundled-aioncore/win32-x64'
    binary_dir.mkdir(parents=True)
    shutil.copy2(backend, binary_dir / 'aioncore.exe')
    bridge_dir = output / 'resources/rei'
    bridge_dir.mkdir()
    shutil.copy2(repo / 'desktop/bridge.cjs', bridge_dir / 'bridge.cjs')
    for source, target in [('README.md', 'BASLANGIC.md'), ('THIRD_PARTY.md', 'THIRD_PARTY.md'), ('LICENSE', 'LICENSE-REI.txt'), ('docs/VERIFICATION.md', 'VERIFICATION.md')]:
        shutil.copy2(repo / source, output / target)
    print(json.dumps({'output': str(output), 'version': '2.0.0-beta.1', 'installer': False}))


if __name__ == '__main__':
    main()
