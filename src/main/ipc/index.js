// Registers every IPC handler behind the access guard. Used by main.js and the test suite.
const { app, ipcMain } = require('electron');
const { installIpcGuard } = require('../ipc-guard');
const { registerReportHandlers } = require('./reports');
const { registerExportHandlers } = require('./exports');
const { registerPosHandlers } = require('./pos');
const { registerAuthHandlers } = require('./auth');
const { registerPrintHandlers } = require('./print');
const { registerSetupHandlers } = require('./setup');
const { registerCloudHandlers } = require('./cloud');
const { registerStaffHandlers } = require('./staff');
const { registerReturnHandlers } = require('./returns');
const { registerShiftHandlers } = require('./shifts');
const { registerBillingHandlers } = require('./billing');
const { registerBackupHandlers } = require('./backups');

function registerAllHandlers(ipcHandlers = {}, { devOrigin = null, withUpdater = true } = {}) {
  installIpcGuard(ipcMain, { isPackaged: app.isPackaged, devOrigin });

  const modules = [
    ['Setup', registerSetupHandlers],
    ['Reports', registerReportHandlers],
    ['Exports', registerExportHandlers],
    ['POS', registerPosHandlers],
    ['Auth', registerAuthHandlers],
    ['Print', registerPrintHandlers],
    ['Cloud', registerCloudHandlers],
    ['Staff', registerStaffHandlers],
    ['Returns', registerReturnHandlers],
    ['Shift', registerShiftHandlers],
    ['Billing', registerBillingHandlers],
    ['Backup', registerBackupHandlers],
  ];
  // Loaded lazily: it starts timers and needs a real packaged app to do anything useful.
  if (withUpdater) modules.push(['Updater', (h) => require('./updater').registerUpdaterHandlers(h)]);

  const failed = [];
  for (const [label, register] of modules) {
    try {
      register(ipcHandlers);
    } catch (err) {
      failed.push(label);
      console.error(`[IPC] ${label} handlers failed to register:`, err);
    }
  }

  // Relaunch after a factory reset or restore so the setup wizard / restored data loads fresh.
  ipcMain.handle('app:relaunch', () => {
    app.relaunch();
    app.exit(0);
  });
  ipcMain.handle('app:get-version', () => app.getVersion());

  return { failed };
}

module.exports = { registerAllHandlers };
