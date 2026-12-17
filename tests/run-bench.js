// Runs tests/bench.js under Electron's Node (better-sqlite3 is built for Electron).
const { spawnSync } = require('child_process');
const path = require('path');

const res = spawnSync(require('electron'), [path.join(__dirname, 'bench.js')], {
  stdio: 'inherit',
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', NODE_ENV: 'test' },
});
process.exit(res.status ?? 1);
