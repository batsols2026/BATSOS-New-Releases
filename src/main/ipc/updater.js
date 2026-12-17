const { autoUpdater } = require('electron-updater');
const { ipcMain, app, shell } = require('electron');
const https = require('https');
const http = require('http');
const config = require('../config-loader');

const FIRST_CHECK_DELAY_MS = 15 * 1000;
const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;
// Unsigned macOS builds cannot self-install; send users to the download instead.
const CAN_AUTO_INSTALL = process.platform === 'win32';
const PLATFORM = process.platform === 'darwin' ? 'mac' : 'win';
const FEED_URL = `${config.licensing.adminPanelUrl}/api/updates/${PLATFORM}`;

let updateState = {
  status: 'idle',        // idle | checking | available | not-available | downloading | downloaded | error
  version: null,
  percent: 0,
  error: null,
  notes: null,
  mandatory: false,
  manualDownloadUrl: null,
  lastCheckedAt: null,
};

function setState(patch) {
  updateState = { ...updateState, ...patch };
}

// The raw electron-updater errors are long stack traces; shops only need to know what to do.
function applyUpdateError(err) {
  const msg = String(err?.message || err || '');
  if (/\b404\b/.test(msg)) {
    // Feed reachable but no version published yet
    setState({ status: 'not-available', version: null, percent: 0, error: null });
  } else if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|net::ERR_/i.test(msg)) {
    setState({ status: 'error', error: 'Could not reach the update server. Check the internet connection and try again.' });
  } else if (/sha512|checksum/i.test(msg)) {
    setState({ status: 'error', error: 'The downloaded update was damaged and has been discarded. It will be downloaded again.' });
  } else {
    setState({ status: 'error', error: 'Update check failed. Please try again later.' });
  }
  if (msg) console.error('[UPDATER]', msg.split('\n')[0]);
}

function fetchJson(url) {
  return new Promise((resolve) => {
    try {
      const mod = url.startsWith('https:') ? https : http;
      const req = mod.get(url, { timeout: 8000 }, (res) => {
        let data = '';
        res.on('data', (c) => { data += c; });
        res.on('end', () => {
          try { resolve(res.statusCode < 400 ? JSON.parse(data) : null); } catch (e) { resolve(null); }
        });
      });
      req.on('timeout', () => { req.destroy(); resolve(null); });
      req.on('error', () => resolve(null));
    } catch (e) {
      resolve(null);
    }
  });
}

// Mac installers are built per CPU: BATSOS-<v>-x64.dmg / BATSOS-<v>-arm64.dmg
function macDownloadUrl(url) {
  if (!url) return null;
  return url.replace(/-(x64|arm64)\.dmg$/i, `-${process.arch === 'arm64' ? 'arm64' : 'x64'}.dmg`);
}

// Release notes / mandatory flag / direct download link from the admin panel.
async function loadReleaseInfo() {
  const info = await fetchJson(`${FEED_URL}/info`);
  if (info && info.version) {
    setState({
      notes: info.notes || null,
      mandatory: !!info.mandatory,
      manualDownloadUrl: CAN_AUTO_INSTALL ? null : macDownloadUrl(info.url),
    });
  }
}

async function checkForUpdates() {
  if (!app.isPackaged) {
    setState({ status: 'not-available', error: null, lastCheckedAt: new Date().toISOString() });
    return { success: true, devMode: true };
  }
  try {
    setState({ lastCheckedAt: new Date().toISOString() });
    await autoUpdater.checkForUpdates();
    return { success: true };
  } catch (e) {
    if (updateState.status === 'downloaded') return { success: true };
    applyUpdateError(e);
    return { success: updateState.status !== 'error', error: updateState.error };
  }
}

function registerUpdaterHandlers(ipcHandlers = {}) {
  const registerHandler = (channel, handler) => {
    ipcMain.handle(channel, handler);
    if (ipcHandlers) ipcHandlers[channel] = handler;
  };

  autoUpdater.setFeedURL({ provider: 'generic', url: FEED_URL });
  autoUpdater.autoDownload = CAN_AUTO_INSTALL;
  autoUpdater.autoInstallOnAppQuit = CAN_AUTO_INSTALL;
  autoUpdater.logger = null;

  autoUpdater.on('checking-for-update', () => {
    setState({ status: 'checking', error: null });
  });

  autoUpdater.on('update-available', (info) => {
    setState({ status: CAN_AUTO_INSTALL ? 'downloading' : 'available', version: info.version, percent: 0, error: null });
    loadReleaseInfo();
  });

  autoUpdater.on('update-not-available', () => {
    setState({ status: 'not-available', version: null, percent: 0, error: null, notes: null, mandatory: false });
  });

  autoUpdater.on('download-progress', (progress) => {
    setState({ status: 'downloading', percent: Math.round(progress.percent) });
  });

  autoUpdater.on('update-downloaded', (info) => {
    setState({ status: 'downloaded', version: info.version, percent: 100, error: null });
  });

  autoUpdater.on('error', (err) => {
    // Keep a finished download installable even if a later check fails
    if (updateState.status === 'downloaded') return;
    applyUpdateError(err);
  });

  registerHandler('app:get-update-status', () => updateState);
  registerHandler('app:check-update', () => checkForUpdates());

  registerHandler('app:download-update', async () => {
    try {
      if (!CAN_AUTO_INSTALL) {
        if (updateState.manualDownloadUrl) await shell.openExternal(updateState.manualDownloadUrl);
        return { success: true, manual: true };
      }
      await autoUpdater.downloadUpdate();
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  registerHandler('app:install-update', () => {
    if (updateState.status === 'downloaded') autoUpdater.quitAndInstall(false, true);
  });

  registerHandler('app:open-external', async (_, url) => {
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return { success: false };
    await shell.openExternal(url);
    return { success: true };
  });

  setTimeout(() => { checkForUpdates(); }, FIRST_CHECK_DELAY_MS);
  setInterval(() => {
    if (updateState.status !== 'downloading' && updateState.status !== 'downloaded') checkForUpdates();
  }, CHECK_INTERVAL_MS);
}

module.exports = { registerUpdaterHandlers };
