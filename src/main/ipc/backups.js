// Backup & restore: automatic daily local backups, optional encrypted cloud copies
// (Cloud Backup add-on), and restore. Cloud files go straight from the app to private
// storage through short-lived signed URLs handed out by the admin panel.
const { ipcMain, app, shell } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');
const bcrypt = require('bcryptjs');
const { getDb } = require('../database');
const {
  createBackup, listBackups, deleteBackup, getBackupPath, stageRestore, importBackup,
} = require('../backup');
const { getCachedLicenseStatus } = require('./cloud');
const { postJson, shopAuth } = require('./billing');
const { pinLockMessage, recordPinResult } = require('../session');

const DAY_MS = 24 * 60 * 60 * 1000;
const DUE_AFTER_MS = 20 * 60 * 60 * 1000;
const FIRST_CHECK_MS = 2 * 60 * 1000;
const CHECK_EVERY_MS = 60 * 60 * 1000;
const MAX_CLOUD_BYTES = 45 * 1024 * 1024;

let running = null;

const statePath = () => path.join(app.getPath('userData'), 'backup-state.json');
function readState() {
  try { return JSON.parse(fs.readFileSync(statePath(), 'utf8')); } catch (e) { return {}; }
}
function writeState(patch) {
  const next = { ...readState(), ...patch };
  try { fs.writeFileSync(statePath(), JSON.stringify(next, null, 2)); } catch (e) { /* read-only disk */ }
  return next;
}

const cloudEnabled = () => {
  const s = getCachedLicenseStatus() || {};
  return !!(s.active && s.requires_cloud_backup);
};

// Same key on any computer that uses this licence, so a backup can be restored after a PC change.
function cloudKey(licenseKey) {
  return crypto.pbkdf2Sync(String(licenseKey).replace(/-/g, '').toUpperCase(), 'batsos-cloud-backup-v1', 100000, 32, 'sha256');
}
function encrypt(buffer, key) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(buffer), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), enc]);
}
function decrypt(buffer, key) {
  const iv = buffer.subarray(0, 12);
  const tag = buffer.subarray(12, 28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(buffer.subarray(28)), decipher.final()]);
}

function rawRequest(method, url, body, headers = {}, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request({
      hostname: u.hostname, port: u.port || (u.protocol === 'https:' ? 443 : 80), path: u.pathname + u.search, method,
      headers: body ? { ...headers, 'Content-Length': body.length } : headers, timeout: timeoutMs,
    }, (res) => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks) }));
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

async function uploadToCloud(backup) {
  const creds = shopAuth();
  if (!creds) return { success: false, error: 'No licence on this computer.' };
  const file = path.join(getBackupPath(), backup.fileName);
  const encrypted = encrypt(fs.readFileSync(file), cloudKey(creds.key));
  if (encrypted.length > MAX_CLOUD_BYTES) return { success: false, error: 'The backup is too large for cloud storage (over 45 MB).' };

  const start = await postJson('backup', { ...creds, action: 'start', fileName: backup.fileName, size: encrypted.length }, 20000);
  if (!start.success) return { success: false, error: start.error };
  try {
    const put = await rawRequest('PUT', start.data.uploadUrl, encrypted, { 'Content-Type': 'application/octet-stream', 'x-upsert': 'false' });
    if (put.status < 200 || put.status >= 300) return { success: false, error: `Cloud upload failed (HTTP ${put.status}).` };
  } catch (err) {
    return { success: false, error: 'Cloud upload failed - check the internet connection.' };
  }
  const done = await postJson('backup', { ...creds, action: 'complete', path: start.data.path, fileName: backup.fileName, size: encrypted.length }, 20000);
  if (!done.success) return { success: false, error: done.error };
  writeState({ lastCloudAt: new Date().toISOString(), lastCloudError: null });
  return { success: true };
}

// One backup run at a time (manual button and the schedule share this).
function runBackup({ cloud = cloudEnabled() } = {}) {
  if (running) return running;
  running = (async () => {
    try {
      const backup = await createBackup(getDb());
      writeState({ lastLocalAt: new Date().toISOString() });
      let cloudResult = null;
      if (cloud) {
        cloudResult = await uploadToCloud(backup);
        if (!cloudResult.success) writeState({ lastCloudError: cloudResult.error });
      }
      return { success: true, backup: { fileName: backup.fileName, size: backup.size }, cloud: cloudResult };
    } catch (err) {
      console.error('[BACKUP] Failed:', err.message);
      return { success: false, error: 'Backup failed: ' + err.message };
    } finally {
      running = null;
    }
  })();
  return running;
}

async function scheduledCheck() {
  const state = readState();
  const now = Date.now();
  const localDue = !state.lastLocalAt || now - new Date(state.lastLocalAt).getTime() > DUE_AFTER_MS;
  const cloudDue = cloudEnabled() && (!state.lastCloudAt || now - new Date(state.lastCloudAt).getTime() > DUE_AFTER_MS);
  if (localDue || cloudDue) await runBackup({ cloud: cloudDue });
}

function startBackupSchedule() {
  setTimeout(() => { scheduledCheck().catch(() => {}); }, FIRST_CHECK_MS);
  setInterval(() => { scheduledCheck().catch(() => {}); }, CHECK_EVERY_MS);
}

// Returns an error message, or null when the PIN belongs to an active admin.
function checkAdminPin(pin) {
  const locked = pinLockMessage();
  if (locked) return locked;
  const admins = getDb().prepare("SELECT pin_hash FROM users WHERE role = 'admin' AND active = 1").all();
  const ok = admins.some(a => bcrypt.compareSync(String(pin ?? ''), a.pin_hash));
  recordPinResult(ok);
  return ok ? null : 'Admin PIN is incorrect.';
}

function registerBackupHandlers(ipcHandlers = {}) {
  const handle = (channel, fn) => {
    ipcMain.handle(channel, fn);
    if (ipcHandlers) ipcHandlers[channel] = fn;
  };

  handle('backup:status', () => {
    const state = readState();
    return {
      success: true,
      backups: listBackups().map(b => ({ fileName: b.fileName, size: b.size, created: b.created })),
      lastLocalAt: state.lastLocalAt || null,
      lastCloudAt: state.lastCloudAt || null,
      lastCloudError: state.lastCloudError || null,
      cloudEnabled: cloudEnabled(),
      folder: getBackupPath(),
      overdue: !state.lastLocalAt || Date.now() - new Date(state.lastLocalAt).getTime() > 2 * DAY_MS,
    };
  });

  handle('backup:create', () => runBackup());

  handle('backup:delete', (_, payload = {}) => {
    const pinError = checkAdminPin(payload.pin);
    if (pinError) return { success: false, error: pinError };
    return { success: deleteBackup(payload.fileName) };
  });

  handle('backup:open-folder', async () => {
    await shell.openPath(getBackupPath());
    return { success: true };
  });

  // Verifies the backup, then restarts; the swap happens before the database opens.
  handle('backup:restore', async (_, payload = {}) => {
    const pinError = checkAdminPin(payload.pin);
    if (pinError) return { success: false, error: pinError };
    try {
      await stageRestore(payload.fileName);
    } catch (err) {
      return { success: false, error: err.message };
    }
    try { getDb().close(); } catch (e) { /* already closed */ }
    setTimeout(() => { app.relaunch(); app.exit(0); }, 300);
    return { success: true };
  });

  handle('backup:cloud-list', async () => {
    const creds = shopAuth();
    if (!creds) return { success: false, error: 'No licence on this computer.' };
    const res = await postJson('backup', { ...creds, action: 'list' }, 15000);
    return res.success ? { success: true, backups: res.data.backups || [] } : res;
  });

  // Downloads one cloud backup into the local list, where it can be restored.
  handle('backup:cloud-download', async (_, payload = {}) => {
    const creds = shopAuth();
    if (!creds) return { success: false, error: 'No licence on this computer.' };
    const res = await postJson('backup', { ...creds, action: 'download', id: payload.id }, 15000);
    if (!res.success) return res;
    try {
      const file = await rawRequest('GET', res.data.url, null);
      if (file.status !== 200) return { success: false, error: `Download failed (HTTP ${file.status}).` };
      let plain;
      try { plain = decrypt(file.body, cloudKey(creds.key)); } catch (e) {
        return { success: false, error: 'This cloud backup was made with a different licence key and cannot be opened here.' };
      }
      const fileName = await importBackup(plain, res.data.file_name);
      return { success: true, fileName };
    } catch (err) {
      return { success: false, error: err.message || 'Download failed - check the internet connection.' };
    }
  });
}

module.exports = { registerBackupHandlers, startBackupSchedule, runBackup };
