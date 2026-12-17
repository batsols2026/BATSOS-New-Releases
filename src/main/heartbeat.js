const https = require('https');
const http = require('http');
const config = require('./config-loader');
const { getOrCreateDeviceId, getDeviceName } = require('./deviceId');

const ADMIN_PANEL_URL = config.licensing.adminPanelUrl;
const HEARTBEAT_INTERVAL_HOURS = 6;

let lastHeartbeatTime = null;
let db = null;

function setDatabase(database) {
  db = database;
}

function getDeviceId() {
  try {
    return getOrCreateDeviceId();
  } catch (err) {
    return null;
  }
}

function getStoreName() {
  try {
    if (!db) return 'Unknown Store';
    const result = db.prepare('SELECT name FROM store_settings LIMIT 1').get();
    return result?.name || 'Unknown Store';
  } catch (err) {
    return 'Unknown Store';
  }
}

function getSalesMetrics() {
  try {
    if (!db) return { totalSalesCount: 0, thisMonthSalesCount: 0 };

    const now = new Date();
    const monthStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;

    const totalResult = db.prepare('SELECT COUNT(*) as count FROM sales').get();
    const monthResult = db.prepare(
      `SELECT COUNT(*) as count FROM sales WHERE DATE(created_at, 'localtime') >= ?`
    ).get(monthStart);

    return {
      totalSalesCount: totalResult?.count || 0,
      thisMonthSalesCount: monthResult?.count || 0,
    };
  } catch (err) {
    return { totalSalesCount: 0, thisMonthSalesCount: 0 };
  }
}

function getLastLoginTime() {
  try {
    if (!db) return null;
    const result = db.prepare(
      'SELECT attempted_at FROM login_attempts WHERE success = 1 ORDER BY id DESC LIMIT 1'
    ).get();
    return result?.attempted_at || null;
  } catch (err) {
    return null;
  }
}

function getLicenseKey() {
  try {
    if (!db) return null;
    const fs = require('fs');
    const path = require('path');
    const { app } = require('electron');

    const licensePath = path.join(app.getPath('userData'), 'license.json');
    if (fs.existsSync(licensePath)) {
      const data = JSON.parse(fs.readFileSync(licensePath, 'utf8'));
      return data.key ? String(data.key).replace(/-/g, '').toUpperCase() : null;
    }
  } catch (err) {
  }
  return null;
}

function shouldSendHeartbeat() {
  if (!lastHeartbeatTime) return true;

  const now = new Date();
  const hoursPassed = (now - lastHeartbeatTime) / (1000 * 60 * 60);
  return hoursPassed >= HEARTBEAT_INTERVAL_HOURS;
}

function getAppVersion() {
  try { return require('electron').app.getVersion(); } catch (err) { return null; }
}

function sendHeartbeat(licenseKey, deviceId, storeName, metrics, lastLoginTime) {
  return new Promise((resolve) => {
    try {
      const payload = JSON.stringify({
        licenseKey,
        deviceId,
        deviceName: getDeviceName(),
        appVersion: getAppVersion(),
        storeName,
        lastHeartbeat: new Date().toISOString(),
        totalSalesCount: metrics.totalSalesCount,
        thisMonthSalesCount: metrics.thisMonthSalesCount,
        lastLoginTime,
      });

      const url = new URL(`${ADMIN_PANEL_URL}/api/stores/heartbeat`);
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

      const req = httpModule.request(options, (res) => {
        let data = '';

        res.on('data', (chunk) => {
          data += chunk;
        });

        res.on('end', () => {
          try {
            const response = JSON.parse(data);
            if (res.statusCode >= 400) {
              resolve({ success: false, error: response.error || `HTTP ${res.statusCode}` });
              return;
            }
            lastHeartbeatTime = new Date();

            // Log heartbeat activity to database
            if (db) {
              try {
                db.prepare(
                  'INSERT INTO activity_logs (licenseKey, storeName, action, timestamp, details) VALUES (?, ?, ?, ?, ?)'
                ).run(
                  licenseKey,
                  storeName,
                  'SYNC_HEARTBEAT',
                  new Date().toISOString(),
                  JSON.stringify({ success: true, salesCount: metrics.thisMonthSalesCount })
                );
              } catch (err) {
              }
            }

            resolve({ success: true, response });
          } catch (err) {
            resolve({ success: false, error: 'Parse error' });
          }
        });
      });

      req.on('error', (err) => {
        resolve({ success: false, error: err.message });
      });

      req.on('timeout', () => {
        req.destroy();
        resolve({ success: false, error: 'Timeout' });
      });

      req.write(payload);
      req.end();
    } catch (err) {
      resolve({ success: false, error: err.message });
    }
  });
}

async function triggerHeartbeat() {
  if (!shouldSendHeartbeat()) {
    return { sent: false, reason: 'Not enough time passed' };
  }

  const licenseKey = getLicenseKey();
  if (!licenseKey) {
    return { sent: false, reason: 'No license key found' };
  }

  const deviceId = getDeviceId() || 'unknown';
  const storeName = getStoreName();
  const metrics = getSalesMetrics();
  const lastLoginTime = getLastLoginTime();

  const result = await sendHeartbeat(licenseKey, deviceId, storeName, metrics, lastLoginTime);
  return { sent: result.success, ...result };
}

module.exports = {
  triggerHeartbeat,
  setDatabase,
  shouldSendHeartbeat,
};
