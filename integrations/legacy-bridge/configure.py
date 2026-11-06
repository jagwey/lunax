"""Generate a portable local AionUi extension/MCP config without changing user settings."""
import argparse
import json
from pathlib import Path
import shutil
import sys


def configure(repo, destination, git, allow_window_observation=False):
    repo = Path(repo).resolve(strict=True)
    if not (repo / 'rei/computer_access.py').is_file():
        raise ValueError('Select a REI source checkout, not its settings/data directory')
    git = Path(git).resolve(strict=True)
    destination = Path(destination).resolve()
    if destination.exists():
        raise FileExistsError('Choose a new destination; existing config will not be overwritten')
    destination.mkdir(parents=True)
    for name in ('bridge.py', 'README.md'):
        shutil.copyfile(Path(__file__).parent / name, destination / name)
    args = ['-B', '-u', str(destination / 'bridge.py'), '--repo', str(repo), '--git', str(git)]
    if allow_window_observation:
        args.append('--allow-window-observation')
    transport = {'type': 'stdio', 'command': sys.executable, 'args': args}
    manifest = {'name': 'rei-bridge', 'displayName': 'REI Bridge', 'version': '0.1.0',
                'description': 'REI source inspection and opt-in Windows observation',
                'author': 'REI contributors',
                'contributes': {'mcpServers': [{'id': 'rei-bridge', 'name': 'rei-bridge',
                                              'enabled': True, 'transport': transport}]}}
    (destination / 'aion-extension.json').write_text(json.dumps(manifest, indent=2), encoding='utf-8')
    mcp = {'mcpServers': {'rei-bridge': {'command': transport['command'], 'args': args}}}
    (destination / 'mcp.json').write_text(json.dumps(mcp, indent=2), encoding='utf-8')
    return destination


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--repo', required=True)
    parser.add_argument('--destination', required=True)
    parser.add_argument('--git', required=True)
    parser.add_argument('--allow-window-observation', action='store_true')
    options = parser.parse_args()
    print(configure(options.repo, options.destination, options.git, options.allow_window_observation))
