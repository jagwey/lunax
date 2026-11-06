// Run from this checkout: node examples/rei-bridge-extension/test-mcp.mjs <python> <repo> <git>
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { Client } from '../../upstream/AionUi/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js';
import { StdioClientTransport } from '../../upstream/AionUi/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js';

const [python, repo, git] = process.argv.slice(2);
assert(python && repo && git, 'python, REI checkout and git paths required');
const results = {};
for (const observe of [false, true]) {
  const client = new Client({ name: 'rei-integration-test', version: '0.1.0' });
  const transport = new StdioClientTransport({
    command: python,
    args: ['-B', '-u', fileURLToPath(new URL('./bridge.py', import.meta.url)),
      '--repo', repo, '--git', git, ...(observe ? ['--allow-window-observation'] : [])],
    stderr: 'pipe',
  });
  try {
    await client.connect(transport);
    const tools = await client.listTools();
    assert.equal(tools.tools.length, 4);
    const inventory = await client.callTool({ name: 'rei_project_inventory', arguments: {} });
    assert(!inventory.isError);
    const data = JSON.parse(inventory.content[0].text);
    assert(data.components['rei/agent_jobs.py']);
    results.commit = data.commit;
    results.readableFiles = data.tracked_readable_files;
    const source = await client.callTool({ name: 'rei_read_source', arguments: { relative_path: 'rei/computer_access.py' } });
    assert(!source.isError);
    assert(JSON.parse(source.content[0].text).text.includes('def authorize_tool'));
    const window = await client.callTool({ name: 'rei_foreground_window', arguments: {} });
    if (observe) {
      assert(!window.isError, JSON.stringify(window));
      assert.equal(typeof JSON.parse(window.content[0].text).title, 'string');
      results.realWindowsObservation = 'passed (title omitted from log)';
    } else {
      assert(window.isError);
      results.defaultPermissionDenial = 'passed';
    }
  } finally {
    await client.close();
  }
}
console.log(JSON.stringify({ sdkHandshake: 'passed', toolCount: 4, ...results }, null, 2));
