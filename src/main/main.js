const path = require('path');
const http = require('http');

// Patch module system before requiring electron
require('./electron-patch');

const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const config = require('./config-loader');

// Import IPC handlers
const { registerReportHandlers } = require('./ipc/reports');
const { registerExportHandlers } = require('./ipc/exports');
const { registerPosHandlers } = require('./ipc/pos');
const { registerAuthHandlers } = require('./ipc/auth');
const { registerPrintHandlers } = require('./ipc/print');
const { registerSetupHandlers } = require('./ipc/setup');
const { registerCloudHandlers, setDatabase, calculateGracePeriod } = require('./ipc/cloud');
const { registerUpdaterHandlers } = require('./ipc/updater');
const { initDatabase } = require('./database');
const { triggerHeartbeat, setDatabase: setHeartbeatDb } = require('./heartbeat');

// CRITICAL: Log at startup to verify app is launching
console.log('');
console.log('═════════════════════════════════════════════════════');
console.log('🚀 BATPOS APP STARTING - Main process loaded');
console.log('═════════════════════════════════════════════════════');
console.log('');

// Get the internal ipcMain reference for HTTP bridge
let ipcMainInternal = null;

let mainWindow;
let ipcHandlers = {}; // Will be populated from electron-patch

// Set up HTTP bridge for IPC communication from web renderer
function setupHttpBridge() {
  const server = http.createServer((req, res) => {
    // Enable CORS
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
      res.writeHead(200);
      res.end();
      return;
    }

    if (req.url === '/api/ipc' && req.method === 'POST') {
      let body = '';
      req.on('data', chunk => body += chunk);
      req.on('end', () => {
        try {
          const { channel, args } = JSON.parse(body);

          // Get the handler from ipcHandlers
          const handler = ipcHandlers[channel];
          if (!handler || typeof handler !== 'function') {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'No handler for channel: ' + channel }));
            return;
          }

          // Execute the handler
          Promise.resolve(handler({}, ...args))
            .then(result => {
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: true, data: result }));
            })
            .catch(err => {
              res.writeHead(500, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: err.message }));
            });
        } catch (err) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Invalid request: ' + err.message }));
        }
      });
    } else {
      res.writeHead(404);
      res.end();
    }
  });

  server.listen(config.ports.httpBridge, () => {
    console.log(`[HTTP Bridge] IPC bridge listening on http://localhost:${config.ports.httpBridge}`);
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`[HTTP Bridge] Port ${config.ports.httpBridge} is already in use`);
      console.error('[HTTP Bridge] Killing previous process and retrying in 2 seconds...');

      // Try to kill the process using the port (Windows)
      if (process.platform === 'win32') {
        const { execSync } = require('child_process');
        try {
          execSync(`netstat -ano | findstr :${config.ports.httpBridge}`, { stdio: 'pipe' });
          execSync(`taskkill /F /IM BATPOS.exe 2>nul || true`, { stdio: 'pipe' });
        } catch (e) {
          // Ignore errors
        }
      }

      // Retry listening after 2 seconds
      setTimeout(() => {
        server.listen(config.ports.httpBridge, () => {
          console.log(`[HTTP Bridge] IPC bridge listening on http://localhost:${config.ports.httpBridge}`);
        });
      }, 2000);
    } else {
      console.error('[HTTP Bridge] Server error:', err);
    }
  });
}

function createWindow() {
  const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;
  const winConfig = config.windows.checkout;

  mainWindow = new BrowserWindow({
    width: winConfig.width,
    height: winConfig.height,
    minWidth: winConfig.minWidth,
    minHeight: winConfig.minHeight,
    backgroundColor: '#0f172a',
    titleBarStyle: 'hiddenInset',
    frame: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (isDev) {
    const devUrl = `http://localhost:${config.ports.vite}`;
    mainWindow.loadURL(devUrl);
    // mainWindow.webContents.openDevTools();
  } else {
    mainWindow.loadFile(path.join(__dirname, '../../dist/index.html'));
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.focus();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  // Initialize database
  const db = await initDatabase();

  // Set up HTTP bridge for web renderer
  setupHttpBridge();

  // Set database reference for cloud and heartbeat modules
  setDatabase(db);
  setHeartbeatDb(db);

  // Register all IPC handlers
  console.log('');
  console.log('═════════════════════════════════════════════════════');
  console.log('📋 REGISTERING ALL IPC HANDLERS');
  console.log('═════════════════════════════════════════════════════');

  try {
    registerSetupHandlers(ipcHandlers);
    console.log('✅ Setup handlers registered');
  } catch (err) {
    console.error('❌ Setup handlers error:', err);
  }

  try {
    registerReportHandlers(ipcHandlers);
    console.log('✅ Report handlers registered');
  } catch (err) {
    console.error('❌ Report handlers error:', err);
  }

  try {
    registerExportHandlers(ipcHandlers);
    console.log('✅ Export handlers registered');
  } catch (err) {
    console.error('❌ Export handlers error:', err);
  }

  try {
    registerPosHandlers(ipcHandlers);
    console.log('✅ POS handlers registered');
  } catch (err) {
    console.error('❌ POS handlers error:', err);
  }

  try {
    registerAuthHandlers(ipcHandlers);
    console.log('✅ Auth handlers registered');
  } catch (err) {
    console.error('❌ Auth handlers error:', err);
  }

  try {
    registerPrintHandlers(ipcHandlers);
    console.log('✅ Print handlers registered');
  } catch (err) {
    console.error('❌ Print handlers error:', err);
  }

  try {
    console.log('⏳ ABOUT TO REGISTER CLOUD HANDLERS...');
    registerCloudHandlers();
    console.log('🟢 ✅ CLOUD HANDLERS REGISTERED SUCCESSFULLY!');
  } catch (err) {
    console.error('🔴 ❌ CRITICAL: CLOUD HANDLERS ERROR:', err);
    console.error('Stack:', err.stack);
  }

  try {
    registerUpdaterHandlers(ipcHandlers);
    console.log('✅ Updater handlers registered');
  } catch (err) {
    console.error('❌ Updater handlers error:', err);
  }

  console.log('═════════════════════════════════════════════════════');
  console.log('');

  // Trigger heartbeat on app launch
  setTimeout(() => {
    triggerHeartbeat().catch(err => {
    });
  }, 2000);

  // Capture handlers from ipcMain for HTTP bridge access
  // The handlers are stored in the stub's ipcHandlers object
  if (global.__ipcHandlers) {
    ipcHandlers = global.__ipcHandlers;
  }

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// Relaunch the app (called after factory reset so setup wizard appears fresh)
ipcMain.handle('app:relaunch', () => {
  app.relaunch();
  app.exit(0);
});

ipcMain.handle('app:get-version', () => app.getVersion());
