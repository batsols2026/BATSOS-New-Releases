const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { start } = require('./helpers/harness');

let h;
let adminId;
let backupName;
let backupDir;
before(async () => {
  h = await start();
  adminId = await h.setupStore();
  await h.login(adminId, '1234');
  backupDir = path.join(h.tmpDir, 'backups');
});
after(() => h.close());

const db = () => h.req('src/main/database').getDb();
const productNames = (conn = db()) => conn.prepare('SELECT name FROM products ORDER BY name').all().map(r => r.name);

test('a backup can be created and is listed', async () => {
  await h.addProduct({ name: 'Before Backup', price: 1000 });
  const res = await h.invoke('backup:create');
  assert.equal(res.success, true, res.error);
  backupName = res.backup.fileName;
  const status = await h.invoke('backup:status');
  assert.ok(status.backups.some(b => b.fileName === backupName));
});

test('restore refuses bad file names and damaged backups without staging anything', async () => {
  const pending = path.join(h.tmpDir, 'restore-pending.db');
  for (const fileName of ['../batpos.db', 'batsos-x.db', 'batsos-missing.db.gz']) {
    const res = await h.invoke('backup:restore', { pin: '1234', fileName });
    assert.equal(res.success, false, fileName);
  }
  fs.writeFileSync(path.join(backupDir, 'batsos-garbage.db.gz'), Buffer.from('not a backup'));
  fs.writeFileSync(path.join(backupDir, 'batsos-notsqlite.db.gz'), zlib.gzipSync(Buffer.from('hello world, definitely not sqlite')));
  for (const fileName of ['batsos-garbage.db.gz', 'batsos-notsqlite.db.gz']) {
    const res = await h.invoke('backup:restore', { pin: '1234', fileName });
    assert.equal(res.success, false, fileName);
    assert.match(res.error, /damaged|not a/);
  }
  assert.equal(fs.existsSync(pending), false);
  assert.equal(fs.existsSync(pending + '.tmp'), false);
  assert.equal(db().open, true, 'a refused restore must leave the database open');
});

test('restore needs the admin PIN', async () => {
  const res = await h.invoke('backup:restore', { pin: '0000', fileName: backupName });
  assert.equal(res.success, false);
  assert.equal(fs.existsSync(path.join(h.tmpDir, 'restore-pending.db')), false);
});

test('a restore brings back the backed-up data and keeps a safety copy of the current data', async () => {
  await h.login(adminId, '1234');
  await h.addProduct({ name: 'After Backup', price: 2000 });
  assert.deepEqual(productNames(), ['After Backup', 'Before Backup']);

  const res = await h.invoke('backup:restore', { pin: '1234', fileName: backupName });
  assert.equal(res.success, true, res.error);

  // What the app does on the restart that follows
  const database = h.req('src/main/database');
  database.closeDatabase();
  await database.initDatabase();

  assert.deepEqual(productNames(), ['Before Backup']);
  assert.equal(fs.existsSync(path.join(h.tmpDir, 'restore-pending.db')), false);

  const safety = fs.readdirSync(backupDir).find(f => f.startsWith('batsos-before-restore-'));
  assert.ok(safety, 'safety copy of the pre-restore data');
  const unpacked = path.join(h.tmpDir, 'safety-check.db');
  fs.writeFileSync(unpacked, zlib.gunzipSync(fs.readFileSync(path.join(backupDir, safety))));
  const Database = require('better-sqlite3');
  const check = new Database(unpacked, { readonly: true });
  try {
    assert.deepEqual(productNames(check), ['After Backup', 'Before Backup']);
  } finally {
    check.close();
  }
});
