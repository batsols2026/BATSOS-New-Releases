const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const { execSync } = require('child_process');
const { app } = require('electron');

let cachedLegacyId = null;
let cachedHardwareId = null;

function getDeviceIdFilePath() {
  return path.join(app.getPath('userData'), 'device-id.json');
}

// Random per-installation id (pre-3.0 behaviour). Still sent to the server so
// licenses bound to it can be migrated to the hardware id.
function getLegacyDeviceId() {
  if (cachedLegacyId) return cachedLegacyId;

  const filePath = getDeviceIdFilePath();
  try {
    if (fs.existsSync(filePath)) {
      const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (data && data.deviceId) {
        cachedLegacyId = data.deviceId;
        return cachedLegacyId;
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
  cachedLegacyId = deviceId;
  return cachedLegacyId;
}

function readMachineId() {
  try {
    if (process.platform === 'win32') {
      const out = execSync('reg query "HKLM\\SOFTWARE\\Microsoft\\Cryptography" /v MachineGuid', { encoding: 'utf8', windowsHide: true, timeout: 5000 });
      const match = out.match(/MachineGuid\s+REG_SZ\s+([0-9a-fA-F-]+)/);
      return match ? match[1] : null;
    }
    if (process.platform === 'darwin') {
      const out = execSync('ioreg -rd1 -c IOPlatformExpertDevice', { encoding: 'utf8', timeout: 5000 });
      const match = out.match(/"IOPlatformUUID"\s*=\s*"([^"]+)"/);
      return match ? match[1] : null;
    }
    for (const p of ['/etc/machine-id', '/var/lib/dbus/machine-id']) {
      if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8').trim() || null;
    }
  } catch (err) {
    // fall through
  }
  return null;
}

// Stable per-machine id: survives reinstalls and cannot be cloned by copying
// the app data folder to another computer.
function getOrCreateDeviceId() {
  if (cachedHardwareId) return cachedHardwareId;
  const machineId = readMachineId();
  cachedHardwareId = machineId
    ? 'hw-' + crypto.createHash('sha256').update(machineId + ':batsos').digest('hex').slice(0, 40)
    : getLegacyDeviceId();
  return cachedHardwareId;
}

function getDeviceName() {
  try {
    return `${os.hostname()} (${os.platform()})`;
  } catch (err) {
    return 'Unknown Device';
  }
}

module.exports = { getOrCreateDeviceId, getLegacyDeviceId, getDeviceName };
