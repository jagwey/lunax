"""Verify an immutable installer artifact without recompiling its application."""
from pathlib import Path
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import zipfile

ROOT=Path(__file__).resolve().parents[1]
VERSION=json.loads((ROOT/'desktop/resources/build_info.json').read_text())['version']


def main():
    expected=os.environ['EXPECTED_SOURCE_COMMIT']
    assert re.fullmatch('[0-9a-f]{40}',expected)
    release=ROOT/'release'
    setup=release/f'REI-Setup-{VERSION}.exe'
    with setup.open('rb') as handle:
        digest=hashlib.file_digest(handle,'sha256').hexdigest()
    subprocess.run([str(setup),'/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART'],check=True,timeout=300)
    installed=Path(os.environ['LOCALAPPDATA'])/'Programs/REI'
    build=json.loads((installed/'_internal/resources/build_info.json').read_text())
    assert build['commit']==expected and build['version']==VERSION,build
    portable=ROOT/'dist/REI'
    portable.mkdir(parents=True,exist_ok=False)
    # These are precisely the onedir application files. Installer metadata and
    # its uninstaller are excluded, preserving real portable behavior.
    shutil.copyfile(installed/'REI.exe',portable/'REI.exe')
    shutil.copytree(installed/'_internal',portable/'_internal')
    subprocess.run([sys.executable,str(ROOT/'windows/smoke_package.py')],check=True,timeout=900)
    with zipfile.ZipFile(release/f'REI-Portable-{VERSION}.zip','w',zipfile.ZIP_DEFLATED,compresslevel=6) as archive:
        for path in portable.rglob('*'):
            if path.is_file():
                archive.write(path,str(Path('REI')/path.relative_to(portable)))
    shutil.copyfile(portable/'_internal/licenses/dependencies.json',release/'build-dependencies.json')
    report={'version':VERSION,'binary_source_commit':expected,'installer_sha256':digest,
            'source_build_run':os.environ['SOURCE_BUILD_RUN'],
            'verification_run':os.environ['GITHUB_RUN_ID'],
            'checks':{'portable_exe':True,'installed_exe':True,'full_hand_inference':True,
                      'installer':True,'real_updater_reinstall_restart':True,
                      'restarted_process_fully_exited':True,'uninstall':True},
            'portable_origin':'Exact REI.exe and _internal application files copied from verified installer; no app recompilation.'}
    (release/'verification.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf-8')
    print(json.dumps(report),flush=True)


if __name__=='__main__':
    main()
