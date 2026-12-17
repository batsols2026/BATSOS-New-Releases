const path = require('path');
const http = require('http');

// Patch module system before requiring electron
require('./electron-patch');

const { app, BrowserWindow, Menu, session } = require('electron');
const config = require('./config-loader');

// The app was renamed BATPOS -> BATSOS. Keep using the original data folder so
// existing shops keep their database, license and device binding after updating.
// BATSOS_USER_DATA_DIR points a run at a separate folder (QA / support), never at shop data.
try {
  if (process.env.BATSOS_USER_DATA_DIR) app.setPath('userData', path.resolve(process.env.BATSOS_USER_DATA_DIR));
  else if (app.isPackaged) app.setPath('userData', path.join(app.getPath('appData'), 'BATPOS'));
} catch (e) {
  console.error('[MAIN] Could not pin userData path:', e.message);
}

// One running copy only (two copies would write to the same shop database).
// A second launch just brings the open window to the front.
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
}

const { registerAllHandlers } = require('./ipc');
const { setDatabase, validateLicenseOnStartup } = require('./ipc/cloud');
const { startBackupSchedule } = require('./ipc/backups');
const { initDatabase, closeDatabase } = require('./database');
const { triggerHeartbeat, setDatabase: setHeartbeatDb } = require('./heartbeat');

// Only an unpackaged run is dev. An env var must not turn DevTools back on in an installed copy.
const isDev = !app.isPackaged;
const devOrigin = `http://localhost:${config.ports.vite}`;

let mainWindow;
let ipcHandlers = {}; // raw handlers, used only by the dev HTTP bridge

// Development only: lets the renderer run in a normal browser (vite) and still reach
// the main-process handlers. Never started in the installed app, where the preload
// provides window.api - an open local endpoint would let any website call the handlers.
function setupHttpBridge() {
  const server = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', devOrigin);
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    // A JSON content type forces a CORS preflight, and the origin must be the dev server,
    // so other websites open in the developer's browser cannot drive the handlers.
    const isJson = /^application\/json\b/i.test(req.headers['content-type'] || '');
    if (req.url !== '/api/ipc' || req.method !== 'POST' || !isJson || req.headers.origin !== devOrigin) {
      res.writeHead(403);
      res.end();
      return;
    }

    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const { channel, args } = JSON.parse(body);
        const handler = ipcHandlers[channel];
        if (typeof handler !== 'function') {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'No handler for channel: ' + channel }));
          return;
        }
        Promise.resolve(handler({}, ...(args || [])))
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
  });

  server.on('error', (err) => {
    console.error(`[HTTP Bridge] Not started (${err.code || err.message}). Browser dev mode will not reach the main process.`);
  });

  server.listen(config.ports.httpBridge, '127.0.0.1', () => {
    console.log(`[HTTP Bridge] Dev IPC bridge listening on http://127.0.0.1:${config.ports.httpBridge}`);
  });
}

function createWindow() {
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
      sandbox: true,
      webviewTag: false,
      devTools: isDev,
    },
  });

  if (isDev) {
    mainWindow.loadURL(devOrigin);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../../dist/index.html'));
  }

  // The app window only ever shows the app. Links to websites open in the browser;
  // blank pop-ups (barcode label printing) are still allowed.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (!url || url === 'about:blank') {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: { webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, devTools: isDev } },
      };
    }
    if (/^https?:\/\//i.test(url)) require('electron').shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const allowed = isDev ? url.startsWith(devOrigin) : url.startsWith('file://');
    if (allowed) return;
    event.preventDefault();
    if (/^https?:\/\//i.test(url)) require('electron').shell.openExternal(url);
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.focus();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// The default Electron menu includes Reload and Toggle Developer Tools. Shops get no
// menu on Windows; macOS keeps the standard app + edit menus (Quit, copy/paste shortcuts).
function setApplicationMenu() {
  if (isDev) return;
  if (process.platform === 'darwin') {
    Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }]));
  } else {
    Menu.setApplicationMenu(null);
  }
}

app.whenReady().then(async () => {
  if (!gotSingleInstanceLock) return;

  const db = await initDatabase();
  setDatabase(db);
  setHeartbeatDb(db);

  // Only the clipboard is ever needed (copying bank details on the billing screen).
  session?.defaultSession?.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(permission === 'clipboard-sanitized-write');
  });

  const { failed } = registerAllHandlers(ipcHandlers, { devOrigin: isDev ? devOrigin : null });
  if (failed.length) console.error('[MAIN] Some features failed to start:', failed.join(', '));
  if (!app.isPackaged) setupHttpBridge();

  // Check the licence here too, so the guard enforces it even if the renderer never asks.
  validateLicenseOnStartup().catch(() => {});

  setApplicationMenu();

  // Daily automatic backups (local, plus cloud when the licence has Cloud Backup)
  startBackupSchedule();

  setTimeout(() => { triggerHeartbeat().catch(() => {}); }, 2000);
  // Re-check hourly; triggerHeartbeat itself only sends once per interval
  setInterval(() => { triggerHeartbeat().catch(() => {}); }, 60 * 60 * 1000);

  // Dev-only fallback (Electron running as plain Node): the stub keeps handlers here
  if (global.__ipcHandlers) ipcHandlers = global.__ipcHandlers;

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// Checkpoint the WAL and close cleanly so the database file is complete on disk.
app.on('will-quit', () => {
  closeDatabase();
});
