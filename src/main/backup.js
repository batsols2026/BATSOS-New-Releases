const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { pipeline } = require('stream/promises');
const { app } = require('electron');

const USER_DATA = app.getPath('userData');
const BACKUP_DIR = path.join(USER_DATA, 'backups');
const DB_PATH = path.join(USER_DATA, 'batpos.db');
const PENDING_RESTORE = path.join(USER_DATA, 'restore-pending.db');
const KEEP_LOCAL = 14;
const NAME_RE = /^(batsos|batpos)-[A-Za-z0-9._-]+\.db\.gz$/;
const SQLITE_HEADER = Buffer.from('SQLite format 3\0', 'latin1');

if (!fs.existsSync(BACKUP_DIR)) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');

function backupFile(fileName) {
  if (!NAME_RE.test(String(fileName || ''))) throw new Error('Invalid backup file name.');
  const full = path.join(BACKUP_DIR, fileName);
  if (path.dirname(full) !== BACKUP_DIR) throw new Error('Invalid backup file name.');
  return full;
}

// Consistent snapshot even while the shop is selling (SQLite online backup API), then gzip.
async function createBackup(db, prefix = 'batsos') {
  const fileName = `${prefix}-${stamp()}.db.gz`;
  const backupPath = path.join(BACKUP_DIR, fileName);
  const snapshot = path.join(BACKUP_DIR, `.snapshot-${process.pid}-${Date.now()}.db`);
  try {
    if (db && typeof db.backup === 'function') await db.backup(snapshot);
    else fs.copyFileSync(DB_PATH, snapshot);
    await pipeline(fs.createReadStream(snapshot), zlib.createGzip(), fs.createWriteStream(backupPath));
  } catch (err) {
    try { fs.unlinkSync(backupPath); } catch (e) { /* not created */ }
    throw err;
  } finally {
    try { fs.unlinkSync(snapshot); } catch (e) { /* already gone */ }
  }
  pruneBackups();
  return { backupPath, fileName, size: fs.statSync(backupPath).size, timestamp: new Date() };
}

function listBackups() {
  try {
    return fs.readdirSync(BACKUP_DIR)
      .filter(f => NAME_RE.test(f))
      .map(f => {
        const stat = fs.statSync(path.join(BACKUP_DIR, f));
        return { fileName: f, size: stat.size, created: stat.mtime };
      })
      .sort((a, b) => b.created - a.created);
  } catch (err) {
    return [];
  }
}

function pruneBackups(keep = KEEP_LOCAL) {
  listBackups().slice(keep).forEach(b => {
    try { fs.unlinkSync(path.join(BACKUP_DIR, b.fileName)); } catch (e) { /* in use */ }
  });
}

function deleteBackup(fileName) {
  try {
    const full = backupFile(fileName);
    if (!fs.existsSync(full)) return false;
    fs.unlinkSync(full);
    return true;
  } catch (err) {
    return false;
  }
}

function lastBackupAt() {
  const newest = listBackups()[0];
  return newest ? newest.created : null;
}

function getBackupPath() {
  return BACKUP_DIR;
}

// Checks that a file is a readable SQLite database that belongs to this app.
function verifyDatabaseFile(file) {
  const fd = fs.openSync(file, 'r');
  const header = Buffer.alloc(16);
  fs.readSync(fd, header, 0, 16, 0);
  fs.closeSync(fd);
  if (!header.equals(SQLITE_HEADER)) throw new Error('This backup is damaged (not a database).');
  const Database = require('better-sqlite3');
  const check = new Database(file, { readonly: true, fileMustExist: true });
  try {
    if (check.pragma('quick_check', { simple: true }) !== 'ok') throw new Error('This backup is damaged and cannot be restored.');
    const hasStore = check.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'store_settings'").get();
    if (!hasStore) throw new Error('This file is not a BATSOS backup.');
  } finally {
    check.close();
  }
}

// Step 1 of a restore: unpack + verify the backup next to the live database.
// The swap happens on the next start (applyPendingRestore), before the database is opened.
async function stageRestore(fileName) {
  const source = backupFile(fileName);
  if (!fs.existsSync(source)) throw new Error('Backup file not found.');
  const tmp = `${PENDING_RESTORE}.tmp`;
  try {
    await pipeline(fs.createReadStream(source), zlib.createGunzip(), fs.createWriteStream(tmp));
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch (e) { /* not created */ }
    throw new Error('This backup is damaged and cannot be restored.');
  }
  try {
    verifyDatabaseFile(tmp);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch (e) { /* gone */ }
    throw err;
  }
  fs.renameSync(tmp, PENDING_RESTORE);
}

// Step 2: called by initDatabase before opening. Keeps a safety copy of the current data.
function applyPendingRestore(dbPath = DB_PATH) {
  if (!fs.existsSync(PENDING_RESTORE)) return false;
  try {
    if (fs.existsSync(dbPath)) {
      const Database = require('better-sqlite3');
      try {
        const current = new Database(dbPath);
        current.pragma('wal_checkpoint(TRUNCATE)');
        current.close();
      } catch (e) { /* unreadable current db: still keep the raw file below */ }
      const safety = path.join(BACKUP_DIR, `batsos-before-restore-${stamp()}.db.gz`);
      fs.writeFileSync(safety, zlib.gzipSync(fs.readFileSync(dbPath)));
    }
    for (const ext of ['-wal', '-shm']) {
      try { fs.unlinkSync(dbPath + ext); } catch (e) { /* none */ }
    }
    fs.copyFileSync(PENDING_RESTORE, dbPath);
    fs.unlinkSync(PENDING_RESTORE);
    console.log('[BACKUP] Restore applied');
    return true;
  } catch (err) {
    console.error('[BACKUP] Restore could not be applied:', err.message);
    try { fs.unlinkSync(PENDING_RESTORE); } catch (e) { /* gone */ }
    return false;
  }
}

// Writes a backup that came from the cloud into the local list (verified first).
async function importBackup(buffer, fileName) {
  const safeName = NAME_RE.test(fileName) ? fileName : `batsos-cloud-${stamp()}.db.gz`;
  let target = path.join(BACKUP_DIR, safeName);
  if (fs.existsSync(target)) target = path.join(BACKUP_DIR, safeName.replace(/\.db\.gz$/, `-cloud-${Date.now()}.db.gz`));
  let raw;
  try { raw = zlib.gunzipSync(buffer); } catch (e) { throw new Error('The cloud backup is damaged.'); }
  const tmp = path.join(BACKUP_DIR, `.verify-${Date.now()}.db`);
  fs.writeFileSync(tmp, raw);
  try { verifyDatabaseFile(tmp); } finally { try { fs.unlinkSync(tmp); } catch (e) { /* gone */ } }
  fs.writeFileSync(target, buffer);
  return path.basename(target);
}

module.exports = {
  createBackup,
  listBackups,
  deleteBackup,
  lastBackupAt,
  getBackupPath,
  stageRestore,
  applyPendingRestore,
  importBackup,
  BACKUP_DIR,
};
