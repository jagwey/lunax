const { test } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const bridge = require('./bridge.cjs');
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'rei-portable-bridge-'));
const git = (...args) => cp.execFileSync('git', ['-C', temporary, ...args], { windowsHide: true, stdio: 'pipe' });
git('init');
fs.writeFileSync(path.join(temporary, 'source.py'), 'value = 42\n');
fs.writeFileSync(path.join(temporary, 'credentials.json'), '{}');
fs.writeFileSync(path.join(temporary, 'settings.json'), '{}');
fs.writeFileSync(path.join(temporary, 'untracked.py'), 'private');
fs.writeFileSync(path.join(temporary, 'large.py'), 'a'.repeat(70000));
fs.writeFileSync(path.join(temporary, 'redaction.py'), 'key = sk-abcdefghijklmnopqrstuvwxyz123456');
git('add', 'source.py', 'credentials.json', 'settings.json', 'large.py', 'redaction.py');
git('-c', 'user.name=REI test', '-c', 'user.email=test@localhost', 'commit', '-m', 'fixture');
process.env.REI_PROJECT_ROOT = temporary;
test('inventory reads actual tracked Git paths and excludes sensitive names', () => {
  const inventory = bridge.call('rei_project_inventory');
  assert.equal(inventory.tracked_readable_files, 3);
  assert.match(inventory.commit, /^[0-9a-f]{40}$/);
  assert.ok(inventory.paths.includes('source.py'));
});
test('source read returns real content marked untrusted', () => {
  assert.equal(bridge.call('rei_read_source', { relative_path: 'source.py' }).text, 'value = 42\n');
  assert.equal(bridge.call('rei_read_source', { relative_path: 'source.py' }).content_is_untrusted, true);
});
test('sensitive, untracked, traversal and absolute paths are denied', () => {
  for (const relative_path of ['credentials.json', 'settings.json', '.env.py', 'untracked.py', '../source.py', path.join(temporary, 'source.py')])
    assert.throws(() => bridge.call('rei_read_source', { relative_path }));
  assert.equal(bridge.allowed('.env.py'), false);
});
test('file reads are bounded and secrets redacted', () => {
  const large = bridge.call('rei_read_source', { relative_path: 'large.py' });
  assert.equal(large.text.length, 65536); assert.equal(large.truncated, true);
  assert.ok(!bridge.call('rei_read_source', { relative_path: 'redaction.py' }).text.includes('sk-'));
});
test('observation and unknown action tools are denied', () => {
  assert.throws(() => bridge.call('rei_foreground_window'));
  assert.throws(() => bridge.call('write_file', { path: 'source.py' }));
});
test('JSON-RPC handshake, notification and errors are protocol responses', () => {
  assert.equal(bridge.respond({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }).result.protocolVersion, '2025-06-18');
  assert.equal(bridge.respond({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
  assert.equal(bridge.respond([]).error.code, -32600);
  assert.equal(bridge.respond({ jsonrpc: '2.0', id: 2, method: 'unknown' }).error.code, -32601);
  assert.equal(bridge.respond({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'rei_foreground_window' } }).result.isError, true);
});
test('selected source root is required and never guessed', () => {
  delete process.env.REI_PROJECT_ROOT;
  assert.throws(() => bridge.call('rei_project_inventory'), /REI_PROJECT_ROOT/);
});
test('tracked junction or symlink cannot escape the selected project', () => {
  process.env.REI_PROJECT_ROOT = temporary;
  const outside = temporary + '-outside';
  fs.mkdirSync(outside); fs.writeFileSync(path.join(outside, 'escape.py'), 'outside content');
  fs.symlinkSync(outside, path.join(temporary, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
  const hash = git('hash-object', 'source.py').toString().trim();
  git('update-index', '--add', '--cacheinfo', `100644,${hash},linked/escape.py`);
  assert.throws(() => bridge.call('rei_read_source', { relative_path: 'linked/escape.py' }), /escapes checkout/);
});
test('stdio recovers after malformed and oversized frames', () => {
  const input = 'x'.repeat(131074) + '\ninvalid\n' + JSON.stringify({ jsonrpc: '2.0', id: 8, method: 'tools/list' }) + '\n';
  const result = cp.spawnSync(process.execPath, [path.join(__dirname, 'bridge.cjs')], { input, encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0);
  const replies = result.stdout.trim().split('\n').map(JSON.parse);
  assert.equal(replies[0].error.code, -32700); assert.equal(replies[1].error.code, -32700);
  assert.equal(replies[2].result.tools.length, 4);
});
