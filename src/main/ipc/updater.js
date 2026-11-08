const { autoUpdater } = require('electron-updater');
const { ipcMain } = require('electron');

let updateState = {
  status: 'idle',        // idle | checking | available | not-available | downloading | downloaded | error
  version: null,
  percent: 0,
  error: null,
};

function registerUpdaterHandlers(ipcHandlers = {}) {
  const registerHandler = (channel, handler) => {
    ipcMain.handle(channel, handler);
    if (ipcHandlers) ipcHandlers[channel] = handler;
  };

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.logger = null; // suppress verbose logging in production

  autoUpdater.on('checking-for-update', () => {
    updateState = { status: 'checking', version: null, percent: 0, error: null };
  });

  autoUpdater.on('update-available', (info) => {
    updateState = { status: 'available', version: info.version, percent: 0, error: null };
  });

  autoUpdater.on('update-not-available', () => {
    updateState = { status: 'not-available', version: null, percent: 0, error: null };
    // Reset to idle after a bit so UI doesn't permanently show "up to date"
    setTimeout(() => { if (updateState.status === 'not-available') updateState.status = 'idle'; }, 8000);
  });

  autoUpdater.on('download-progress', (progress) => {
    updateState = { status: 'downloading', version: updateState.version, percent: Math.round(progress.percent), error: null };
  });

  autoUpdater.on('update-downloaded', (info) => {
    updateState = { status: 'downloaded', version: info.version, percent: 100, error: null };
  });

  autoUpdater.on('error', (err) => {
    updateState = { status: 'error', version: null, percent: 0, error: err.message };
    setTimeout(() => { if (updateState.status === 'error') updateState.status = 'idle'; }, 8000);
  });

  registerHandler('app:get-update-status', () => updateState);

  registerHandler('app:check-update', async () => {
    try {
      await autoUpdater.checkForUpdates();
      return { success: true };
    } catch (e) {
      updateState = { status: 'error', version: null, percent: 0, error: e.message };
      return { success: false, error: e.message };
    }
  });

  registerHandler('app:download-update', async () => {
    try {
      await autoUpdater.downloadUpdate();
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  registerHandler('app:install-update', () => {
    autoUpdater.quitAndInstall(false, true);
  });
}

module.exports = { registerUpdaterHandlers };
