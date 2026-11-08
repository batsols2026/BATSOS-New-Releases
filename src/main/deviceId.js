const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const { app } = require('electron');

let cachedDeviceId = null;

function getDeviceIdFilePath() {
  return path.join(app.getPath('userData'), 'device-id.json');
}

// Persistent per-installation device id. Generated once and stored in
// userData so it survives app updates but not full reinstalls/OS resets.
function getOrCreateDeviceId() {
  if (cachedDeviceId) return cachedDeviceId;

  const filePath = getDeviceIdFilePath();
  try {
    if (fs.existsSync(filePath)) {
      const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (data && data.deviceId) {
        cachedDeviceId = data.deviceId;
        return cachedDeviceId;
      }
    }
  } catch (err) {
    // fall through to generate a new one
  }

  const deviceId = crypto.randomUUID();
  try {
    fs.writeFileSync(filePath, JSON.stringify({ deviceId, createdAt: new Date().toISOString() }, null, 2), 'utf8');
  } catch (err) {
    // if we can't persist, still use it for this session
  }
  cachedDeviceId = deviceId;
  return cachedDeviceId;
}

function getDeviceName() {
  try {
    return `${os.hostname()} (${os.platform()})`;
  } catch (err) {
    return 'Unknown Device';
  }
}

module.exports = { getOrCreateDeviceId, getDeviceName };
