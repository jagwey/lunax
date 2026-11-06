"""Subprocess integration tests against a real checkout; never mutate that checkout."""
import argparse
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from configure import configure

HERE = Path(__file__).parent
OPTIONS = None


def exchange(requests, *, observe=False):
    command = [sys.executable, '-B', '-u', str(HERE / 'bridge.py'),
               '--repo', OPTIONS.repo, '--git', OPTIONS.git]
    if observe:
        command.append('--allow-window-observation')
    wire = ''.join(item if isinstance(item, str) else json.dumps(item) + '\n' for item in requests)
    result = subprocess.run(command, input=wire, encoding='utf-8', capture_output=True,
                            timeout=30, check=True)
    return [json.loads(line) for line in result.stdout.splitlines()]


def request(method, params=None):
    return {'jsonrpc': '2.0', 'id': 1, 'method': method, 'params': params or {}}


def call(name, arguments=None, *, observe=False):
    return exchange([request('tools/call', {'name': name, 'arguments': arguments or {}})],
                    observe=observe)[0]['result']


class IntegrationTests(unittest.TestCase):
    def test_initialize_and_notification(self):
        replies = exchange([request('initialize', {'protocolVersion': '2025-06-18'}),
                            {'jsonrpc': '2.0', 'method': 'notifications/initialized'}, request('ping')])
        self.assertEqual(len(replies), 2)
        self.assertEqual(replies[0]['result']['protocolVersion'], '2025-06-18')
        self.assertEqual(replies[1]['result'], {})

    def test_tool_schema_has_no_mutations(self):
        rows = exchange([request('tools/list')])[0]['result']['tools']
        self.assertEqual(len(rows), 4)
        self.assertTrue(all(row['annotations']['readOnlyHint'] for row in rows))

    def test_inventory_matches_real_git(self):
        value = call('rei_project_inventory')
        self.assertFalse(value['isError'])
        data = json.loads(value['content'][0]['text'])
        expected = subprocess.check_output([OPTIONS.git, '-C', OPTIONS.repo, 'rev-parse', 'HEAD'], text=True).strip()
        self.assertEqual(data['commit'], expected)
        self.assertTrue(data['components']['rei/agent_jobs.py'])
        self.assertGreater(data['tracked_readable_files'], 100)

    def test_read_real_source(self):
        value = call('rei_read_source', {'relative_path': 'rei/computer_access.py'})
        self.assertFalse(value['isError'])
        data = json.loads(value['content'][0]['text'])
        self.assertIn('def authorize_tool', data['text'])
        self.assertTrue(data['content_is_untrusted'])

    def test_denied_paths(self):
        for path in ('../README.md', '.env', 'rei/config.py', 'C:/Windows/win.ini', 'missing.py'):
            with self.subTest(path=path):
                self.assertTrue(call('rei_read_source', {'relative_path': path})['isError'])

    def test_window_denied_by_default(self):
        self.assertTrue(call('rei_foreground_window')['isError'])

    def test_capabilities_are_honest(self):
        data = json.loads(call('rei_capabilities')['content'][0]['text'])
        self.assertFalse(data['writes_enabled'])
        self.assertFalse(data['agent_logins_verified'])
        self.assertEqual(set(data['agents_installed']), {'claude', 'codex', 'cursor', 'opencode'})

    def test_bad_tool_arguments(self):
        for name, args in [('unknown', {}), ('rei_capabilities', {'enable': True}),
                           ('rei_read_source', {}), ('rei_read_source', {'relative_path': 42})]:
            with self.subTest(name=name, args=args):
                self.assertTrue(call(name, args)['isError'])

    def test_malformed_frame_recovers(self):
        replies = exchange(['{broken\n', request('ping')])
        self.assertEqual(replies[0]['error']['code'], -32700)
        self.assertEqual(replies[1]['result'], {})

    def test_oversized_frame_recovers(self):
        replies = exchange(['x' * 140000 + '\n', request('ping')])
        self.assertEqual(replies[0]['error']['code'], -32700)
        self.assertEqual(replies[1]['result'], {})

    def test_invalid_method_and_params(self):
        replies = exchange([request('unknown'), request('initialize', {'protocolVersion': []}),
                            {'jsonrpc': '1.0', 'id': 1, 'method': 'ping'}])
        self.assertEqual([row['error']['code'] for row in replies], [-32601, -32602, -32600])

    def test_generated_extension_launches_and_refuses_overwrite(self):
        with tempfile.TemporaryDirectory() as root:
            destination = configure(OPTIONS.repo, Path(root) / 'rei-bridge', OPTIONS.git)
            manifest = json.loads((destination / 'aion-extension.json').read_text())
            transport = manifest['contributes']['mcpServers'][0]['transport']
            value = subprocess.run([transport['command'], *transport['args']],
                                   input=json.dumps(request('tools/list')) + '\n',
                                   capture_output=True, text=True, timeout=30, check=True)
            self.assertEqual(len(json.loads(value.stdout)['result']['tools']), 4)
            with self.assertRaises(FileExistsError):
                configure(OPTIONS.repo, destination, OPTIONS.git)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--repo', required=True)
    parser.add_argument('--git', required=True)
    OPTIONS, rest = parser.parse_known_args()
    unittest.main(argv=[sys.argv[0], *rest], verbosity=2)
