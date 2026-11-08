const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const zlib = require('zlib');
const crypto = require('crypto');

const BACKUP_DIR = path.join(app.getPath('userData'), 'backups');
const DB_PATH = path.join(app.getPath('userData'), 'batpos.db');

// Ensure backup directory exists
if (!fs.existsSync(BACKUP_DIR)) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

function createBackup(dbPath = DB_PATH) {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(dbPath)) {
      return reject(new Error('Database file not found'));
    }

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupPath = path.join(BACKUP_DIR, `batpos-${timestamp}.db.gz`);

    const gzip = zlib.createGzip();
    const source = fs.createReadStream(dbPath);
    const destination = fs.createWriteStream(backupPath);

    source
      .pipe(gzip)
      .pipe(destination)
      .on('finish', () => {
        resolve({
          backupPath,
          fileName: path.basename(backupPath),
          size: fs.statSync(backupPath).size,
          timestamp: new Date(),
        });
      })
      .on('error', reject);
  });
}

function listBackups() {
  try {
    const files = fs.readdirSync(BACKUP_DIR)
      .filter(f => f.startsWith('batpos-') && f.endsWith('.db.gz'))
      .map(f => {
        const fullPath = path.join(BACKUP_DIR, f);
        const stat = fs.statSync(fullPath);
        return {
          fileName: f,
          path: fullPath,
          size: stat.size,
          created: stat.mtime,
        };
      })
      .sort((a, b) => b.created - a.created);

    return files;
  } catch (err) {
    return [];
  }
}

function deleteBackup(fileName) {
  try {
    const fullPath = path.join(BACKUP_DIR, fileName);
    if (fullPath.startsWith(BACKUP_DIR) && fs.existsSync(fullPath)) {
      fs.unlinkSync(fullPath);
      return true;
    }
    return false;
  } catch (err) {
    return false;
  }
}

function getBackupPath() {
  return BACKUP_DIR;
}

module.exports = {
  createBackup,
  listBackups,
  deleteBackup,
  getBackupPath,
};
