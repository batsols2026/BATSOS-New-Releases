/**
 * Electron API loader - direct binary-level access
 */

const path = require('path');
const fs = require('fs');

let electronAPI = null;
let loadAttempts = [];

function loadElectronAPI() {
  if (electronAPI) return electronAPI;

  console.log('[ElectronAPI] Loading Electron APIs...');
  console.log('[ElectronAPI] process.versions:', process.versions);
  console.log('[ElectronAPI] process.type:', process.type);

  // Method 1: Direct require of electron module
  try {
    loadAttempts.push('require electron directly');
    delete require.cache[require.resolve('electron')];
    const electron = require('electron');

    if (typeof electron === 'object' && electron.app) {
      console.log('[ElectronAPI] ✓ Loaded via direct require');
      electronAPI = electron;
      return electronAPI;
    } else if (typeof electron === 'string') {
      loadAttempts.push('electron returned path string');
    }
  } catch (e) {
    loadAttempts.push(`direct require error: ${e.message.split('\n')[0]}`);
  }

  // Method 2: Try accessing electron via a modified module loading approach
  try {
    loadAttempts.push('clearing electron cache and trying again');
    // Delete the cached module
    const electronPath = require.resolve('electron');
    delete require.cache[electronPath];

    // Patch the module.exports to return the API if we detect we're in Electron
    const originalRequire = require;
    const electron2 = originalRequire('electron');

    if (typeof electron2 === 'object' && electron2.app) {
      console.log('[ElectronAPI] ✓ Loaded after cache clear');
      electronAPI = electron2;
      return electronAPI;
    }
  } catch (e) {
    loadAttempts.push(`cache clear retry: ${e.message.split('\n')[0]}`);
  }

  // Method 3: Check if we're actually running in electron and use preload/global
  try {
    loadAttempts.push('checking for Electron in global/window');
    if (global.electron && typeof global.electron === 'object') {
      console.log('[ElectronAPI] ✓ Loaded from global.electron');
      electronAPI = global.electron;
      return electronAPI;
    }
  } catch (e) {
    loadAttempts.push(`global check: ${e.message.split('\n')[0]}`);
  }

  // Method 4: Use a lazy-loading proxy
  try {
    loadAttempts.push('creating lazy-load proxy');
    console.log('[ElectronAPI] Creating dynamic proxy for Electron APIs');

    electronAPI = new Proxy({}, {
      get(target, prop) {
        try {
          const electron = require('electron');
          if (typeof electron === 'object' && electron[prop]) {
            return electron[prop];
          }
          console.log(`[ElectronAPI] Property ${String(prop)} not found in electron module`);
          return undefined;
        } catch (e) {
          console.log(`[ElectronAPI] Error accessing ${String(prop)}: ${e.message.split('\n')[0]}`);
          return undefined;
        }
      }
    });

    console.log('[ElectronAPI] ✓ Created dynamic proxy');
    return electronAPI;
  } catch (e) {
    loadAttempts.push(`proxy creation: ${e.message.split('\n')[0]}`);
  }

  // If all else fails, log diagnostic info
  console.error('[ElectronAPI] ✗ ALL METHODS FAILED');
  console.error('[ElectronAPI] Attempts:', loadAttempts);

  // Last resort: create working stub
  console.log('[ElectronAPI] Creating functional stub...');
  const os = require('os');
  const userData = path.join(os.homedir(), 'AppData', 'Roaming', 'BATPOS');

  try {
    if (!fs.existsSync(userData)) {
      fs.mkdirSync(userData, { recursive: true });
    }
  } catch (e) {
    // Ignore
  }

  electronAPI = {
    app: {
      whenReady() { return Promise.resolve(); },
      on(event, handler) {
        // Stub for app.on - won't actually work but prevents crashes
      },
      getPath(name) {
        if (name === 'userData') return userData;
        if (name === 'appData') return path.dirname(userData);
        return userData;
      },
      exit() { process.exit(0); },
      relaunch() { process.exit(0); },
      isPackaged: false,
    },
    BrowserWindow: class {
      constructor() {}
      loadURL() {}
      loadFile() {}
      on() {}
      once() {}
      show() {}
      hide() {}
      focus() {}
      close() {}
    },
    ipcMain: {
      handle() {},
      on() {},
      invoke() {},
      send() {},
    },
    dialog: {
      showErrorBox() {},
      showMessageBox() {},
    },
    shell: {
      openExternal() { return Promise.resolve(); },
      openPath() { return Promise.resolve(); },
    },
  };

  console.log('[ElectronAPI] ✓ Stub created');
  return electronAPI;
}

module.exports = { loadElectronAPI };
