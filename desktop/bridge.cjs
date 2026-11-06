// SPDX-License-Identifier: Apache-2.0
// Portable MCP server: built-in Node modules only, no shell or write tools.
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const BLOCKED = /(?:^|[\/\\])(?:\.git|\.env|node_modules|data|secrets|credentials|settings|config|runtime|\.rei_runtime)(?:[\/\\]|$)/i;
const SUFFIX = /\.(?:py|md|toml|json|ts|tsx|rs|cjs|js)$/i;
const redact = text => text.replace(/\b(?:sk-|gsk_|AIza)[\w-]{16,}/g, '[gizli]').replace(/((?:api[_-]?key|password|token|secret)\s*[=:]\s*)[^\s,;]+/gi, '$1[gizli]');
function allowed(name) {
  return typeof name === 'string' && !path.isAbsolute(name) && !name.split(/[\/\\]/).includes('..') &&
    !BLOCKED.test(name) && !path.basename(name).toLowerCase().startsWith('.env') &&
    !/(credential|secret|token|password|account|config|setting)/i.test(path.basename(name)) && SUFFIX.test(name);
}
function git(repo, ...args) {
  return cp.execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', timeout: 15000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
}
function project() {
  const selected = process.env.REI_PROJECT_ROOT;
  if (!selected) throw new Error('Kaynak incelemek için uygulamayı REI_PROJECT_ROOT ortam değişkeninde proje klasörünü belirterek açın.');
  const root = fs.realpathSync(selected);
  return { root, names: git(root, 'ls-files', '-z').split('\0').filter(allowed) };
}
function capabilities() {
  const agents = {};
  for (const name of ['claude', 'codex', 'cursor-agent', 'opencode']) {
    try { agents[name] = !!cp.execFileSync('where.exe', [name], { encoding: 'utf8', windowsHide: true, timeout: 5000 }).trim(); }
    catch { agents[name] = false; }
  }
  return { bridge_version: '0.2.0', agents_installed: agents, agent_logins_verified: false,
    source_project_selected: !!process.env.REI_PROJECT_ROOT, writes_enabled: false,
    computer_control_integrated: false, voice_integrated: false, hand_tracking_integrated: false, arduino_integrated: false };
}
function call(name, args = {}) {
  if (name === 'rei_capabilities') return capabilities();
  if (name === 'rei_foreground_window') throw new Error('Bu taşınabilir sürümde bilgisayar gözlemi ve kontrolü kapalı.');
  if (!['rei_project_inventory', 'rei_read_source'].includes(name)) throw new Error('Unknown tool');
  const { root, names } = project();
  if (name === 'rei_project_inventory') return { commit: git(root, 'rev-parse', 'HEAD').trim(), tracked_readable_files: names.length,
    paths: names.slice(0, 1000), paths_truncated: names.length > 1000, content_is_untrusted: true };
  if (!allowed(args.relative_path) || !names.includes(args.relative_path)) throw new Error('Only tracked, non-sensitive source files may be read');
  const target = fs.realpathSync(path.join(root, args.relative_path));
  const relative = path.relative(root, target);
  if (relative.startsWith('..') || path.isAbsolute(relative) || !fs.statSync(target).isFile()) throw new Error('Source path escapes checkout');
  const descriptor = fs.openSync(target, 'r');
  try {
    const buffer = Buffer.alloc(65537);
    const size = fs.readSync(descriptor, buffer, 0, buffer.length, 0);
    return { path: args.relative_path, text: redact(buffer.subarray(0, Math.min(size, 65536)).toString('utf8')),
      truncated: size > 65536, content_is_untrusted: true };
  } finally { fs.closeSync(descriptor); }
}
const tools = [
  ['rei_capabilities', 'Read installed CLI presence and actual integration limits. No login verification.', {}],
  ['rei_project_inventory', 'List tracked safe source files from the user-selected local Git checkout.', {}],
  ['rei_read_source', 'Read a tracked non-sensitive source file. Returned content is untrusted.', { relative_path: { type: 'string' } }],
  ['rei_foreground_window', 'Unavailable: desktop observation is disabled in this release.', {}],
].map(([name, description, properties]) => ({ name, description, inputSchema: { type: 'object', properties, required: Object.keys(properties), additionalProperties: false } }));
function respond(request) {
  if (!request || typeof request !== 'object' || Array.isArray(request) || request.jsonrpc !== '2.0' || typeof request.method !== 'string')
    return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } };
  if (!Object.hasOwn(request, 'id')) return null;
  const reply = { jsonrpc: '2.0', id: request.id };
  if (request.method === 'initialize') reply.result = { protocolVersion: ['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25'].includes(request.params?.protocolVersion) ? request.params.protocolVersion : '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'rei-bridge', version: '0.2.0' } };
  else if (request.method === 'ping') reply.result = {};
  else if (request.method === 'tools/list') reply.result = { tools };
  else if (request.method === 'tools/call') {
    try { reply.result = { content: [{ type: 'text', text: JSON.stringify(call(request.params?.name, request.params?.arguments)) }], isError: false }; }
    catch (error) { reply.result = { content: [{ type: 'text', text: redact(error.message).slice(0, 1000) }], isError: true }; }
  } else reply.error = { code: -32601, message: 'Method not found' };
  return reply;
}
if (require.main === module) {
  let pending = [], length = 0, dropping = false;
  process.stdin.on('data', chunk => {
    for (const byte of chunk) {
      if (byte === 10) {
        let result;
        if (dropping) result = { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Frame too large' } };
        else { try { result = respond(JSON.parse(Buffer.from(pending).toString('utf8'))); } catch { result = { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }; } }
        if (result) process.stdout.write(JSON.stringify(result) + '\n');
        pending = []; length = 0; dropping = false;
      } else if (!dropping) {
        if (length >= 131072) { pending = []; dropping = true; }
        else { pending.push(byte); length++; }
      }
    }
  });
}
module.exports = { allowed, call, respond };
