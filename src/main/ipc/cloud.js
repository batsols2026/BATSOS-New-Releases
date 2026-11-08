const { ipcMain, app, dialog } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');
const { createBackup, listBackups, deleteBackup, getBackupPath } = require('../backup');
const config = require('../config-loader');
const { getOrCreateDeviceId, getDeviceName } = require('../deviceId');

const ADMIN_PANEL_URL = config.licensing.adminPanelUrl;
const GRACE_PERIOD_DAYS = 7;
let LICENSE_CACHE_FILE = null;

let licenseStatus = {
  active: false,
  hasLicense: false,
  message: '',
  key: null,
  storeName: null,
  plan: 'Unknown',
  expiresAt: null,
  daysRemaining: 0,
  requires_cloud_backup: false,
  validatedAt: null
};
let gracePeriodStatus = { inGracePeriod: false, daysRemaining: 0 };
let db = null;

function getLicenseCachePath() {
  if (!LICENSE_CACHE_FILE) {
    LICENSE_CACHE_FILE = path.join(app.getPath('userData'), 'license.json');
  }
  return LICENSE_CACHE_FILE;
}

function setDatabase(database) {
  db = database;
}

function getCachedLicense(forceRefresh = false) {
  try {
    const cachePath = getLicenseCachePath();
    console.log('[CLOUD] getCachedLicense() called, path:', cachePath);

    if (fs.existsSync(cachePath)) {
      console.log('[CLOUD] ✅ Cache file EXISTS');
      const fileContent = fs.readFileSync(cachePath, 'utf8');
      console.log('[CLOUD] Cache file content (first 200 chars):', fileContent.substring(0, 200));

      const data = JSON.parse(fileContent);
      console.log('[CLOUD] Parsed cache data:', {
        hasKey: !!data.key,
        active: data.active,
        plan: data.plan,
        hasValidatedAt: !!data.validatedAt
      });

      // Check if cache is still valid (4 hours max - more frequent for suspension detection)
      const CACHE_EXPIRY_MS = 4 * 60 * 60 * 1000;
      if (data.validatedAt) {
        const validatedTime = new Date(data.validatedAt).getTime();
        const now = new Date().getTime();
        const ageMs = now - validatedTime;
        console.log('[CLOUD] Cache age:', Math.round(ageMs / 1000), 'seconds, expires in:', Math.round((CACHE_EXPIRY_MS - ageMs) / 1000), 'seconds');

        if (ageMs > CACHE_EXPIRY_MS || forceRefresh) {
          console.log('[CLOUD] ⏰ Cache expired or force refresh, returning null');
          return null;
        }
      }

      console.log('[CLOUD] ✅ Cache valid, returning data');
      return data;
    } else {
      console.log('[CLOUD] ❌ Cache file does NOT exist at:', cachePath);
    }
  } catch (err) {
    console.error('[CLOUD] ❌ ERROR in getCachedLicense:', err.message);
    console.error('[CLOUD] Stack:', err.stack);
  }
  console.log('[CLOUD] Returning null from getCachedLicense');
  return null;
}

function saveLicenseCache(licenseData) {
  try {
    const cachePath = getLicenseCachePath();
    console.log('[CLOUD] Saving license to cache:', cachePath);
    console.log('[CLOUD] Cache data:', licenseData);
    fs.writeFileSync(cachePath, JSON.stringify(licenseData, null, 2), 'utf8');
    console.log('[CLOUD] ✅ License cached successfully');
  } catch (err) {
    console.error('[CLOUD] ❌ Error saving license cache:', err);
  }
}

function validateLicenseOnline(key) {
  return new Promise((resolve) => {
    try {
      const deviceId = getOrCreateDeviceId();
      const deviceName = getDeviceName();
      const payload = JSON.stringify({ key, deviceId, deviceName });
      const url = new URL(`${ADMIN_PANEL_URL}/api/licenses/validate`);

      const options = {
        hostname: url.hostname,
        port: url.port || (url.protocol === 'https:' ? 443 : 80),
        path: url.pathname + url.search,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
        },
        timeout: 5000,
      };

      const httpModule = url.protocol === 'https:' ? https : http;

      console.log('[CLOUD] Making HTTP request...');
      const req = httpModule.request(options, (res) => {
        console.log('[CLOUD] Response received! Status:', res.statusCode);
        console.log('[CLOUD] Response headers:', JSON.stringify(res.headers, null, 2));
        let data = '';

        res.on('data', (chunk) => {
          console.log('[CLOUD] Data chunk received:', chunk.length, 'bytes');
          data += chunk;
        });

        res.on('end', () => {
          console.log('[CLOUD] Response complete. Total data:', data.length, 'bytes');
          console.log('[CLOUD] Raw response text:', data.substring(0, 500));
          try {
            const response = JSON.parse(data);
            console.log('[CLOUD] ========== ADMIN PANEL RESPONSE ==========');
            console.log('[CLOUD] Full response:', JSON.stringify(response, null, 2));
            console.log('[CLOUD] Response keys:', Object.keys(response));
            if (response.license) console.log('[CLOUD] License keys:', Object.keys(response.license));
            console.log('[CLOUD] ==========================================');

            if (response.success) {
              // Handle different response formats from admin panel
              const licenseData = response.license || response;

              console.log('[CLOUD] Extracted license data:', {
                status: licenseData.status,
                planName: licenseData.planName,
                expiresAt: licenseData.expiresAt,
                daysRemaining: licenseData.daysRemaining,
              });

              // Determine license state based on admin panel status field
              // status can be: 'active', 'suspended', 'revoked', 'expired'
              const licenseStatus_value = licenseData.status || 'unknown';
              const isLicenseActive = licenseStatus_value === 'active';
              const isLicenseSuspended = licenseStatus_value === 'suspended';
              const isLicenseRevoked = licenseStatus_value === 'revoked';

              const planName = licenseData.planName || 'Unknown Plan';
              const cloudBackupFlag = licenseData.requires_cloud_backup === true || licenseData.cloudBackupEnabled === true;

              // Calculate days remaining properly
              let daysRemaining = 0;
              let daysUntilSuspension = null;
              const expiresAt = licenseData.expiresAt ? new Date(licenseData.expiresAt) : null;

              if (expiresAt && !isNaN(expiresAt.getTime())) {
                const today = new Date();
                const diffTime = expiresAt - today;
                daysRemaining = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

                // Auto-suspension logic: 3 days after expiry
                if (daysRemaining < 0 && daysRemaining >= -3) {
                  daysUntilSuspension = 3 + daysRemaining; // e.g., -1 day means 2 days until suspension
                  if (!isLicenseSuspended) {
                    console.log('[CLOUD] License should be auto-suspended (within 3 days of expiry)');
                  }
                } else if (daysRemaining < -3) {
                  console.log('[CLOUD] License should be auto-revoked (more than 7 days expired)');
                }
              }

              licenseStatus = {
                active: isLicenseActive,
                hasLicense: true,
                key: licenseData.key || response.key || '',
                storeName: licenseData.storeName || 'Unknown Store',
                plan: String(licenseData.plan || 'unknown').toLowerCase(),
                planName: planName,
                expiresAt: licenseData.expiresAt || null,
                daysRemaining: Math.max(0, daysRemaining),
                requires_cloud_backup: cloudBackupFlag,
                status: licenseStatus_value,
                isSuspended: isLicenseSuspended,
                isRevoked: isLicenseRevoked,
                daysUntilSuspension: daysUntilSuspension,
                validatedAt: new Date().toISOString(),
                message: isLicenseActive ? 'License active' : (response.reason || `License ${licenseStatus_value}`),
              };

              console.log('[CLOUD] ✅ License status:', licenseStatus_value);
              console.log('[CLOUD] Final license data:', {
                active: licenseStatus.active,
                suspended: licenseStatus.isSuspended,
                revoked: licenseStatus.isRevoked,
                planName: licenseStatus.planName,
                daysRemaining: licenseStatus.daysRemaining,
                daysUntilSuspension: licenseStatus.daysUntilSuspension
              });

              saveLicenseCache(licenseStatus);
              resolve(licenseStatus);
            } else {
              // License validation failed - not valid or doesn't exist
              licenseStatus = {
                active: false,
                hasLicense: false,
                key: null,
                storeName: null,
                plan: 'unknown',
                planName: 'No License',
                expiresAt: null,
                daysRemaining: 0,
                requires_cloud_backup: false,
                status: 'invalid',
                isSuspended: false,
                isRevoked: false,
                daysUntilSuspension: null,
                validatedAt: new Date().toISOString(),
                message: response.reason || 'License invalid or not found',
              };

              console.log('[CLOUD] License validation failed:', {
                reason: response.reason
              });

              resolve(licenseStatus);
            }
          } catch (err) {
            resolve({ active: false, hasLicense: false, message: 'Network error' });
          }
        });
      });

      req.on('error', (err) => {
        console.error('[CLOUD] ❌ REQUEST ERROR:', {
          name: err.name,
          message: err.message,
          code: err.code,
          fullError: err.toString()
        });
        console.error('[CLOUD] Stack:', err.stack);
        resolve({ active: false, hasLicense: false, message: `Network error: ${err.message}` });
      });

      req.on('timeout', () => {
        console.error('[CLOUD] ❌ REQUEST TIMEOUT after 5 seconds');
        req.destroy();
        resolve({ active: false, hasLicense: false, message: 'Network timeout - admin panel not responding' });
      });

      console.log('[CLOUD] Writing payload...');
      req.write(payload);
      console.log('[CLOUD] Ending request...');
      req.end();
      console.log('[CLOUD] Request sent.');
    } catch (err) {
      console.error('[CLOUD] ❌ EXCEPTION in validateLicenseOnline:', {
        name: err.name,
        message: err.message,
        stack: err.stack
      });
      resolve({ active: false, hasLicense: false, message: `Error: ${err.message}` });
    }
  });
}

async function validateLicenseOnStartup() {
  const cached = getCachedLicense();

  // Always try to re-validate online to catch revocations/suspensions
  if (cached && cached.key) {
    console.log('[CLOUD] Re-validating license on startup to catch revocations...');
    const result = await validateLicenseOnline(cached.key);

    // If the online check failed due to a network/timeout error (not a real rejection
    // from the server), fall back to the cached license rather than locking the user out.
    const isNetworkFailure = !result.hasLicense &&
      /network|timeout|error:/i.test(result.message || '');

    if (isNetworkFailure && cached.expiresAt) {
      const expiresAt = new Date(cached.expiresAt);
      const now = new Date();
      const daysSinceExpiry = (now - expiresAt) / (1000 * 60 * 60 * 24);
      if (expiresAt > now || daysSinceExpiry <= GRACE_PERIOD_DAYS) {
        console.log('[CLOUD] Network error at startup - using cached license as fallback');
        const daysRemaining = Math.max(0, Math.ceil((expiresAt - now) / (1000 * 60 * 60 * 24)));
        licenseStatus = { ...cached, daysRemaining, needsVerification: true };
        return licenseStatus;
      }
    }

    return result;
  }

  // Check cached license if online validation fails
  if (cached && cached.expiresAt) {
    const expiresAt = new Date(cached.expiresAt);
    const validatedAt = new Date(cached.validatedAt || 0);
    const now = new Date();
    const isExpired = expiresAt < now;
    const cacheAge = (now - validatedAt) / (1000 * 60 * 60); // hours

    if (!isExpired && cacheAge < 24) {
      console.log('[CLOUD] Using cached license (validation was within 24 hours)');

      // Recalculate daysRemaining to ensure it's current
      const daysRemaining = Math.ceil((expiresAt - now) / (1000 * 60 * 60 * 24));

      licenseStatus = {
        ...cached,
        daysRemaining: Math.max(0, daysRemaining),
        plan: cached.plan || 'Unknown'
      };

      console.log('[CLOUD] License info:', {
        active: licenseStatus.active,
        plan: licenseStatus.plan,
        daysRemaining: licenseStatus.daysRemaining
      });

      return licenseStatus;
    }

    // If cached license expired, check grace period
    if (isExpired) {
      calculateGracePeriod();
    }
  }

  // No cached license
  licenseStatus = { active: false, hasLicense: false, message: 'No license found' };
  return licenseStatus;
}

function getCachedLicenseStatus() {
  return licenseStatus;
}

function calculateGracePeriod() {
  if (!db) return { inGracePeriod: false, daysRemaining: 0 };

  try {
    const result = db.prepare('SELECT gracePeriodStartedAt FROM store_settings LIMIT 1').get();

    if (!result || !result.gracePeriodStartedAt) {
      return { inGracePeriod: false, daysRemaining: 0 };
    }

    const startDate = new Date(result.gracePeriodStartedAt);
    const now = new Date();
    const daysPassed = Math.floor((now - startDate) / (1000 * 60 * 60 * 24));
    const daysRemaining = Math.max(0, GRACE_PERIOD_DAYS - daysPassed);
    const inGracePeriod = daysRemaining > 0;

    gracePeriodStatus = { inGracePeriod, daysRemaining };
    return gracePeriodStatus;
  } catch (err) {
    return { inGracePeriod: false, daysRemaining: 0 };
  }
}

function initializeGracePeriodIfNeeded() {
  if (!db) return;

  try {
    const result = db.prepare('SELECT gracePeriodStartedAt FROM store_settings LIMIT 1').get();

    if (!result || !result.gracePeriodStartedAt) {
      db.prepare('UPDATE store_settings SET gracePeriodStartedAt = ?, gracePeriodWarningsSent = 0')
        .run(new Date().toISOString());
    }
  } catch (err) {
  }
}

function getGracePeriodStatus() {
  return gracePeriodStatus;
}

async function triggerAutoBackup() {
  if (!licenseStatus.active || !db) return;

  try {
    const tempPath = path.join(app.getPath('userData'), 'backup-temp.db');
    const dbPath = path.join(app.getPath('userData'), 'batpos.db');

    // Close DB for backup
    if (db && db.close) {
      try {
        db.close();
      } catch (err) {
      }
    }

    // Copy DB file
    fs.copyFileSync(dbPath, tempPath);

    // Only upload to cloud if cloud backup is enabled for this license
    if (licenseStatus.requires_cloud_backup) {
      console.log('[CLOUD] Cloud backup enabled - encrypting and uploading...');

      // Encrypt and upload to cloud
      const key = deriveKey(licenseStatus.key, licenseStatus.storeName);
      const buffer = fs.readFileSync(tempPath);
      const encrypted = encrypt(buffer, key);

      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      await uploadToSupabase(
        encrypted,
        `backups/${licenseStatus.storeName}/${timestamp}.db.enc`
      );

      console.log('[CLOUD] Backup uploaded to cloud successfully');
    } else {
      console.log('[CLOUD] Cloud backup disabled for this license - backup stored locally only');
    }

    fs.unlinkSync(tempPath);
  } catch (err) {
    console.error('[CLOUD] Auto backup error:', err);
  }
}

function deriveKey(licenseKey, storeName) {
  return crypto.pbkdf2Sync(licenseKey + storeName, 'batpos-salt', 100000, 32, 'sha256');
}

function encrypt(buffer, key) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(buffer), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]);
}

async function uploadToSupabase(encryptedBuffer, filePath) {
  return new Promise((resolve) => {
    try {
      const payload = encryptedBuffer;
      const url = new URL(`${ADMIN_PANEL_URL}/api/backups/upload`);

      const options = {
        hostname: url.hostname,
        port: url.port || (url.protocol === 'https:' ? 443 : 80),
        path: url.pathname + url.search,
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'X-File-Path': filePath,
          'X-License-Key': licenseStatus.key || '',
          'X-Store-Name': licenseStatus.storeName || '',
          'Content-Length': payload.length,
        },
        timeout: 30000,
      };

      const httpModule = url.protocol === 'https:' ? https : http;

      const req = httpModule.request(options, (res) => {
        let data = '';
        res.on('data', (chunk) => { data += chunk; });
        res.on('end', () => {
          try {
            const response = JSON.parse(data);
            if (response.success) {
              console.log('[CLOUD] Backup uploaded to cloud:', filePath);
              resolve(true);
            } else {
              console.error('[CLOUD] Upload failed:', response.error);
              resolve(false);
            }
          } catch (err) {
            resolve(false);
          }
        });
      });

      req.on('error', (err) => {
        console.error('[CLOUD] Upload error:', err.message);
        resolve(false);
      });

      req.on('timeout', () => {
        req.destroy();
        resolve(false);
      });

      req.write(payload);
      req.end();
    } catch (err) {
      console.error('[CLOUD] Upload exception:', err);
      resolve(false);
    }
  });
}

async function uploadBackupToCloud(backupInfo) {
  try {
    if (!licenseStatus.active || !licenseStatus.requires_cloud_backup) {
      console.warn('[CLOUD] Cloud backup not enabled for this license');
      return false;
    }

    const backupPath = backupInfo.backupPath;
    if (!fs.existsSync(backupPath)) {
      console.error('[CLOUD] Backup file not found:', backupPath);
      return false;
    }

    // Read backup file
    const fileBuffer = fs.readFileSync(backupPath);
    console.log('[CLOUD] Read backup file:', backupInfo.fileName, 'Size:', fileBuffer.length);

    // Encrypt with AES-256-GCM
    const encryptionKey = crypto.pbkdf2Sync(
      licenseStatus.key || 'batpos-backup',
      'batpos-salt-2026',
      100000,
      32,
      'sha256'
    );
    const encryptedBuffer = encryptBuffer(fileBuffer, encryptionKey);
    console.log('[CLOUD] Encrypted backup:', encryptedBuffer.length, 'bytes');

    // Upload to cloud
    const uploadSuccess = await uploadToSupabase(encryptedBuffer, backupInfo.fileName);
    return uploadSuccess;
  } catch (err) {
    console.error('[CLOUD] Backup upload error:', err);
    return false;
  }
}

function registerCloudHandlers() {
  console.log('[CLOUD] ========== REGISTERING CLOUD HANDLERS ==========');

  ipcMain.handle('cloud:get-status', async () => {
    console.log('[CLOUD] Handler: cloud:get-status called');
    // CRITICAL FIX: Don't just return cached status
    // Always re-validate to detect suspension/revocation changes from admin panel
    if (licenseStatus && licenseStatus.key) {
      console.log('[CLOUD] Re-validating license status on get-status request');
      const validated = await validateLicenseOnline(licenseStatus.key);
      return validated;
    }
    // No license to validate
    return licenseStatus;
  });

  ipcMain.handle('cloud:validate-on-startup', async () => {
    const result = await validateLicenseOnStartup();
    return result;
  });

  ipcMain.handle('cloud:get-grace-period', () => gracePeriodStatus);

  ipcMain.handle('cloud:activate-license', async (event, key) => {
    const result = await validateLicenseOnline(key);
    return result;
  });

  ipcMain.handle('cloud:backup-now', async () => {
    try {
      // Check if cloud backup is enabled
      if (!licenseStatus.active || !licenseStatus.requires_cloud_backup) {
        return {
          success: false,
          message: 'Cloud backup is not enabled for your license'
        };
      }

      // Create local backup
      const localBackup = await createBackup();
      console.log('[CLOUD] Local backup created:', localBackup.fileName);

      // Upload to Supabase if license has cloud backup enabled
      const uploadResult = await uploadBackupToCloud(localBackup);

      if (uploadResult) {
        console.log('[CLOUD] Backup uploaded to cloud successfully');
        return {
          success: true,
          message: 'Backup completed and uploaded to cloud',
          backup: localBackup,
          uploadedToCloud: true
        };
      } else {
        console.warn('[CLOUD] Local backup created but cloud upload failed');
        return {
          success: true,
          message: 'Local backup created (cloud upload pending)',
          backup: localBackup,
          uploadedToCloud: false
        };
      }
    } catch (err) {
      console.error('[CLOUD] Backup error:', err);
      return {
        success: false,
        message: 'Backup failed: ' + err.message
      };
    }
  });

  ipcMain.handle('cloud:list-backups', async () => {
    try {
      const backups = listBackups();
      return {
        success: true,
        backups: backups.map(b => ({
          ...b,
          sizeKB: Math.round(b.size / 1024),
        }))
      };
    } catch (err) {
      return {
        success: false,
        backups: [],
        message: err.message
      };
    }
  });

  ipcMain.handle('cloud:delete-backup', async (event, fileName) => {
    try {
      const success = deleteBackup(fileName);
      return {
        success,
        message: success ? 'Backup deleted' : 'Failed to delete backup'
      };
    } catch (err) {
      return {
        success: false,
        message: err.message
      };
    }
  });

  ipcMain.handle('cloud:open-backup-folder', async () => {
    try {
      const backupPath = getBackupPath();
      require('electron').shell.openPath(backupPath);
      return { success: true };
    } catch (err) {
      return {
        success: false,
        message: err.message
      };
    }
  });

  ipcMain.handle('cloud:get-license-info', () => {
    if (!licenseStatus.active) {
      return null;
    }
    const expiresAt = new Date(licenseStatus.expiresAt);
    const now = new Date();
    const daysRemaining = Math.ceil((expiresAt - now) / (1000 * 60 * 60 * 24));
    return {
      key: licenseStatus.key,
      storeName: licenseStatus.storeName,
      plan: licenseStatus.plan,
      expiresAt: licenseStatus.expiresAt,
      daysRemaining: Math.max(0, daysRemaining),
    };
  });

  console.log('[CLOUD] Registering handler: cloud:get-license-status-simple');
  ipcMain.handle('cloud:get-license-status-simple', async () => {
    try {
      console.log('[CLOUD] ============ Handler CALLED: cloud:get-license-status-simple ============');

      // SIMPLE: Just read from cache file that was written by validation
      // The validation already fetched and saved the complete license info
      const cached = getCachedLicense();

      if (cached && cached.key && cached.active) {
        console.log('[CLOUD] ✅ Found valid cached license, returning to Settings');
        return cached;
      }

      // No valid license in cache
      console.log('[CLOUD] ⚠️ No valid license found in cache');
      return { active: false, hasLicense: false };
    } catch (err) {
      console.error('[CLOUD] ❌ ERROR getting license status:', err);
      return { active: false, hasLicense: false };
    }
  });

  console.log('[CLOUD] ========== ALL CLOUD HANDLERS REGISTERED ==========');
}

module.exports = {
  registerCloudHandlers,
  validateLicenseOnStartup,
  getCachedLicenseStatus,
  getGracePeriodStatus,
  calculateGracePeriod,
  initializeGracePeriodIfNeeded,
  triggerAutoBackup,
  setDatabase,
};
