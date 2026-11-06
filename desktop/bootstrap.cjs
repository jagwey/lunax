// REI distribution bootstrap. Upstream AionUi remains a pinned dependency.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const root = app.isPackaged ? process.resourcesPath : path.resolve(__dirname, '../runtime');
const profile = process.env.REI_TEST_PROFILE || path.join(app.getPath('appData'), 'REI-2');
app.setName('REI');
app.setPath('userData', profile);
const extensionRoot = path.join(profile, 'rei-extensions');
const extension = path.join(extensionRoot, 'rei-bridge');
fs.mkdirSync(extension, { recursive: true });
const transport = {
  type: 'stdio', command: process.execPath,
  args: [path.join(root, 'rei', 'bridge.cjs')],
  env: { ELECTRON_RUN_AS_NODE: '1', REI_PROJECT_ROOT: process.env.REI_PROJECT_ROOT || '' },
};
fs.writeFileSync(path.join(extension, 'aion-extension.json'), JSON.stringify({
  name: 'rei-bridge', version: '0.2.0', displayName: 'REI read-only bridge',
  description: 'Installed CLI detection and optional local source inspection. No computer actions.',
  contributes: { mcpServers: [{ id: 'rei-bridge', name: 'rei-bridge', transport }] },
}, null, 2));
process.env.AIONUI_EXTENSIONS_PATH = extensionRoot;
process.env.AIONUI_DISABLE_AUTO_UPDATE = '1';
process.env.AIONUI_BACKEND_BIN = path.join(root, 'bundled-aioncore', 'win32-x64', 'aioncore.exe');
require('./out/main/index.js');
