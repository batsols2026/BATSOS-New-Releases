// Runs each tests/*.test.js in its own Electron-as-Node process (better-sqlite3 is
// built for Electron's Node ABI, and each file gets a fresh temp database).
// Usage: npm test            or   npm test -- sales   (only files whose name contains "sales")
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const electronPath = require('electron');
const filter = process.argv[2] || '';
const files = fs.readdirSync(__dirname)
  .filter(f => f.endsWith('.test.js') && f.includes(filter))
  .sort();

if (!files.length) {
  console.error('No test files matched.');
  process.exit(1);
}

let failed = 0;
for (const file of files) {
  console.log(`\n=== ${file} ===`);
  const res = spawnSync(electronPath, [path.join(__dirname, file)], {
    stdio: 'inherit',
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', NODE_ENV: 'test' },
  });
  if (res.status !== 0) {
    failed++;
    console.log(`FAILED: ${file} (exit ${res.status ?? res.signal})`);
  }
}

console.log(`\n${files.length - failed}/${files.length} test files passed.`);
process.exit(failed ? 1 : 0);
