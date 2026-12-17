const { ipcMain, app, dialog } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');
const config = require('../config-loader');
const { getOrCreateDeviceId, getLegacyDeviceId, getDeviceName } = require('../deviceId');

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
// Last licence answer in this run (null until the first check finishes). The IPC guard
// reads it, so a changed renderer cannot skip the suspension screen.
let licenceVerdict = null;

function recordVerdict(status) {
  licenceVerdict = status || null;
  return status;
}

// Same rule as App.jsx applyLicenseStatus: allowed when active, or when a cached licence
// is in use because the server could not be reached.
function isLicenceBlocking() {
  if (!licenceVerdict) return false;
  return !(licenceVerdict.active === true || licenceVerdict.needsVerification === true);
}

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
      const legacyDeviceId = getLegacyDeviceId();
      const deviceName = getDeviceName();
      let appVersion = null;
      try { appVersion = app.getVersion(); } catch (e) {}
      const payload = JSON.stringify({ key, deviceId, legacyDeviceId, deviceName, appVersion });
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
        let data = '';

        res.on('data', (chunk) => {
          console.log('[CLOUD] Data chunk received:', chunk.length, 'bytes');
          data += chunk;
        });

        res.on('end', () => {
          console.log('[CLOUD] Response complete. Total data:', data.length, 'bytes');
          if (res.statusCode >= 500) {
            // Server-side failure is not a verdict on the license - treat like a network error
            resolve({ active: false, hasLicense: false, message: `Network error: server returned ${res.statusCode}` });
            return;
          }
          try {
            const response = JSON.parse(data);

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
              const isDeviceMismatch = licenseStatus_value === 'device_mismatch';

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
                isDeviceMismatch: isDeviceMismatch,
                deviceName: getDeviceName(),
                isExpired: licenseStatus_value === 'expired',
                inGrace: !!licenseData.inGrace,
                graceDaysLeft: Number(licenseData.graceDaysLeft) || 0,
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

function isNetworkFailure(result) {
  return !result.hasLicense && /network|timeout|error/i.test(result.message || '');
}

// Read the license cache regardless of its age (used only as an offline fallback).
function readLicenseCacheFile() {
  try {
    const cachePath = getLicenseCachePath();
    if (fs.existsSync(cachePath)) return JSON.parse(fs.readFileSync(cachePath, 'utf8'));
  } catch (err) {}
  return null;
}

// When the admin panel can't be reached, keep a previously-active license working
// (until expiry + grace period) instead of locking the shop out.
function fallbackToCache(cached) {
  if (!cached || !cached.active || !cached.expiresAt) return null;
  const expiresAt = new Date(cached.expiresAt);
  const now = new Date();
  const daysSinceExpiry = (now - expiresAt) / (1000 * 60 * 60 * 24);
  if (expiresAt > now || daysSinceExpiry <= GRACE_PERIOD_DAYS) {
    const daysRemaining = Math.max(0, Math.ceil((expiresAt - now) / (1000 * 60 * 60 * 24)));
    licenseStatus = { ...cached, daysRemaining, needsVerification: true };
    return licenseStatus;
  }
  return null;
}

async function validateKeyWithFallback(key) {
  const result = await validateLicenseOnline(key);
  if (isNetworkFailure(result)) {
    const fallback = fallbackToCache(readLicenseCacheFile());
    if (fallback) {
      console.log('[CLOUD] Network error - using cached license as fallback');
      return recordVerdict(fallback);
    }
  }
  return recordVerdict(result);
}

async function validateLicenseOnStartup() {
  return recordVerdict(await checkLicenseOnStartup());
}

async function checkLicenseOnStartup() {
  const cached = readLicenseCacheFile();

  // Always try to re-validate online to catch revocations/suspensions
  if (cached && cached.key) {
    console.log('[CLOUD] Re-validating license on startup to catch revocations...');
    return validateKeyWithFallback(cached.key);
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

function registerCloudHandlers() {
  console.log('[CLOUD] ========== REGISTERING CLOUD HANDLERS ==========');

  ipcMain.handle('cloud:get-status', async () => {
    console.log('[CLOUD] Handler: cloud:get-status called');
    // CRITICAL FIX: Don't just return cached status
    // Always re-validate to detect suspension/revocation changes from admin panel
    const key = (licenseStatus && licenseStatus.key) || readLicenseCacheFile()?.key;
    if (key) {
      console.log('[CLOUD] Re-validating license status on get-status request');
      return validateKeyWithFallback(key);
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
    // A failed attempt (wrong key, offline) must not lock out a shop whose licence is fine.
    if (result.active === true) recordVerdict(result);
    return result;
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

// Licence key currently in use (in memory or from the on-disk cache), for billing requests.
function getActiveLicenseKey() {
  return (licenseStatus && licenseStatus.key) || readLicenseCacheFile()?.key || null;
}

module.exports = {
  registerCloudHandlers,
  getActiveLicenseKey,
  validateLicenseOnStartup,
  isLicenceBlocking,
  recordVerdict,
  getCachedLicenseStatus,
  getGracePeriodStatus,
  calculateGracePeriod,
  initializeGracePeriodIfNeeded,
  setDatabase,
};
