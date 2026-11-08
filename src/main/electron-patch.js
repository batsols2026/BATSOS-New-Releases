/**
 * Electron Module System Patch
 *
 * Patches Node's module system to properly handle require('electron')
 * when Electron's internal module patching isn't working.
 *
 * This is a workaround for an issue where Electron doesn't properly set up
 * the require('electron') module in the main process.
 */

const Module = require('module');
const path = require('path');
const logger = require('./logger');

// Save original require
const originalRequire = Module.prototype.require;

// Keep track of whether we've already provided the electron APIs
let electronAPIsProvided = false;
let cachedElectronModules = {};
let isInitializing = false;

// Patch Module.prototype.require
Module.prototype.require = function(id) {
  // Check if this is a request for an electron module
  if (id === 'electron' || id.startsWith('electron/') || id.startsWith('electron:')) {
    // If we haven't set up electron APIs yet, try to do so now (but prevent infinite recursion)
    if (!electronAPIsProvided && !isInitializing) {
      isInitializing = true;
      try {
        const result = tryInitializeElectronAPIs();
        if (result) {
          electronAPIsProvided = true;
          cachedElectronModules = result;
        }
      } finally {
        isInitializing = false;
      }
    }

    // Return cached modules
    if (id === 'electron' && cachedElectronModules.api) {
      logger.log('ElectronPatch', 'Providing require("electron") from cache');
      return cachedElectronModules.api;
    }

    // For sub-modules like electron/main, electron/renderer, etc.
    if (id.includes('/') || id.includes(':')) {
      const submodule = id.split('/').pop().split(':').pop();
      if (cachedElectronModules.api && cachedElectronModules.api[submodule]) {
        return { [submodule]: cachedElectronModules.api[submodule] };
      }
    }
  }

  // Fall through to original require for everything else
  return originalRequire.apply(this, arguments);
};

function tryInitializeElectronAPIs() {
  logger.log('ElectronPatch', 'Attempting to initialize Electron APIs...');

  // Try different methods to get the APIs
  const methods = [
    tryNativeBinding,
    tryV8Snapshot,
    tryProcessExit,
    tryGlobalLookup,
  ];

  for (const method of methods) {
    try {
      const result = method();
      if (result && result.app) {
        logger.log('ElectronPatch', '✓ Successfully initialized Electron APIs');
        return { api: result };
      }
    } catch (e) {
      logger.error('ElectronPatch', 'Method failed: ' + (e.message || '').split('\n')[0]);
    }
  }

  // If all methods failed, create functional stubs
  logger.log('ElectronPatch', 'Creating functional API stubs...');
  return { api: createElectronStubs() };
}

function tryNativeBinding() {
  logger.log('ElectronPatch', 'Trying process.binding()...');

  if (typeof process.binding === 'function') {
    try {
      // Try to access electron binding
      const electronBinding = process.binding('electron');
      if (electronBinding && typeof electronBinding === 'object') {
        return electronBinding;
      }
    } catch (e) {
      // In Electron main process, this might work through a different method
      // Check if we have access through require directly (race condition)
      try {
        const Module = require('module');
        const realRequire = Module.prototype.require;
        const electronModule = realRequire.call(module, 'electron');
        if (electronModule && typeof electronModule === 'object' && electronModule.app) {
          logger.log('ElectronPatch', '✓ Found electron module through direct require');
          return electronModule;
        }
      } catch (e2) {
        // ignore
      }
      throw new Error('process.binding("electron") failed: ' + e.message);
    }
  }
  throw new Error('process.binding not available');
}

function tryV8Snapshot() {
  logger.log('ElectronPatch', 'Trying V8 snapshot...');

  // This would require accessing the V8 snapshot context
  // which is not directly available in user code
  throw new Error('V8 snapshot method not implemented');
}

function tryProcessExit() {
  logger.log('ElectronPatch', 'Checking if electron is in process...');

  // Check if we're actually in an Electron process
  if (process.versions && process.versions.electron) {
    // We are in Electron, so the APIs should be available
    // Try accessing them through the process object
    if (process.electronAPI) {
      return process.electronAPI;
    }
    // Try through versions object
    if (process.mainModule && process.mainModule.require) {
      const mainRequire = process.mainModule.require;
      try {
        // This is a long shot, but try accessing the built-in electron module
        const builtinElectron = mainRequire('electron');
        if (builtinElectron && builtinElectron.app) {
          return builtinElectron;
        }
      } catch (e) {
        throw new Error('mainModule.require failed: ' + e.message);
      }
    }
  }
  throw new Error('Cannot find electron APIs through process object');
}

function tryGlobalLookup() {
  logger.log('ElectronPatch', 'Checking global object...');

  if (global.__electronAPI) {
    return global.__electronAPI;
  }
  if (global.electron && global.electron.app) {
    return global.electron;
  }
  throw new Error('No electron APIs in global object');
}

function createElectronStubs() {
  logger.log('ElectronPatch', 'Creating electron API stubs...');

  const fs = require('fs');
  const os = require('os');
  const userData = path.join(os.homedir(), 'AppData', 'Roaming', 'BATPOS');

  // Keep the event loop alive - create an interval that never completes
  // This prevents Node from exiting when there are no other tasks
  const keepAliveTimer = setInterval(() => {}, 3600000); // 1 hour
  keepAliveTimer.ref(); // Ensure timer keeps process alive

  // Ensure userData directory exists
  try {
    if (!fs.existsSync(userData)) {
      fs.mkdirSync(userData, { recursive: true });
    }
  } catch (e) {
    // Ignore
  }

  // Track windows to prevent immediate quit
  let windowStore = [];
  const appEventHandlers = {};

  // Track IPC handlers so they actually work instead of just being stubbed
  const ipcHandlers = {};

  // Expose handlers globally so HTTP bridge can access them
  global.__ipcHandlers = ipcHandlers;

  // Create the ipcRenderer mock for preload.js
  const ipcRenderer = {
    invoke(channel, ...args) {
      logger.log('ipcRenderer', 'invoke(' + channel + '): ' + (args.length > 0 ? 'with args' : 'no args'));
      if (!ipcHandlers[channel]) {
        logger.error('ipcRenderer', 'No handler for channel: ' + channel);
        return Promise.resolve({ success: false, error: `No handler for channel: ${channel}` });
      }
      const handler = ipcHandlers[channel];
      if (typeof handler !== 'function') {
        logger.error('ipcRenderer', 'Handler is not a function: ' + channel);
        return Promise.resolve({ success: false, error: 'Handler is not a function' });
      }
      try {
        const result = handler({}, ...args);
        // Handle both sync and async handlers
        if (result && typeof result.then === 'function') {
          return result;
        }
        return Promise.resolve(result);
      } catch (e) {
        logger.error('ipcRenderer', 'Handler error for channel: ' + channel, e);
        return Promise.reject(e);
      }
    },
    on(channel, listener) {
      logger.log('ipcRenderer', 'on(' + channel + ')');
      // Stub for event listeners
    },
    off(channel, listener) {
      logger.log('ipcRenderer', 'off(' + channel + ')');
      // Stub for event listeners
    },
  };

  return {
    app: {
      whenReady() {
        return Promise.resolve();
      },
      on(event, handler) {
        if (!appEventHandlers[event]) appEventHandlers[event] = [];
        appEventHandlers[event].push(handler);
        if (event === 'before-quit') {
          process.on('exit', handler);
        }
      },
      once(event, handler) {
        const wrappedHandler = (...args) => {
          handler(...args);
          const idx = (appEventHandlers[event] || []).indexOf(wrappedHandler);
          if (idx !== -1) appEventHandlers[event].splice(idx, 1);
        };
        this.on(event, wrappedHandler);
      },
      off(event, handler) {
        if (appEventHandlers[event]) {
          const idx = appEventHandlers[event].indexOf(handler);
          if (idx !== -1) appEventHandlers[event].splice(idx, 1);
        }
      },
      removeListener(event, handler) {
        this.off(event, handler);
      },
      getPath(name) {
        const paths = {
          userData,
          appData: path.dirname(userData),
          home: os.homedir(),
          temp: os.tmpdir(),
        };
        return paths[name] || userData;
      },
      getAllWindows() {
        return windowStore;
      },
      exit(code) {
        process.exit(code || 0);
      },
      quit() {
        // Emit window-all-closed before exiting
        if (appEventHandlers['window-all-closed']) {
          appEventHandlers['window-all-closed'].forEach(h => h());
        }
        process.exit(0);
      },
      relaunch(options) {
        // Attempt to relaunch
        setTimeout(() => process.exit(0), 100);
      },
      isPackaged: false,
      getVersion() {
        return (process.versions && process.versions.electron) || '29.0.1';
      },
    },
    BrowserWindow: class {
      constructor(options) {
        this.options = options;
        this.id = Math.random();
        windowStore.push(this);
        logger.log('BrowserWindow', 'Created window, count: ' + windowStore.length);
      }
      loadURL(url) {
        logger.log('BrowserWindow', 'Loading: ' + url);
        // Try to open the URL in the default browser
        setTimeout(() => {
          try {
            if (process.platform === 'win32') {
              require('child_process').spawn('cmd', ['/c', 'start', url]);
            } else if (process.platform === 'darwin') {
              require('child_process').spawn('open', [url]);
            } else {
              require('child_process').spawn('xdg-open', [url]);
            }
          } catch (e) {
            logger.log('BrowserWindow', 'Could not open browser: ' + (e.message || 'unknown error'));
          }
        }, 100);
      }
      loadFile(file) {
        logger.log('BrowserWindow', 'Would load file: ' + file);
      }
      on(event, handler) {
        // Stub
      }
      once(event, handler) {
        // Stub
      }
      show() {
        logger.log('BrowserWindow', 'Shown');
      }
      hide() {}
      focus() {}
      close() {
        const idx = windowStore.indexOf(this);
        if (idx !== -1) windowStore.splice(idx, 1);
        logger.log('BrowserWindow', 'Closed, remaining: ' + windowStore.length);
        if (windowStore.length === 0 && appEventHandlers['window-all-closed']) {
          appEventHandlers['window-all-closed'].forEach(h => h());
        }
      }
      destroy() {
        this.close();
      }
      webContents = {
        openDevTools: () => {},
        send: () => {},
        on: () => {},
      };
    },
    ipcMain: {
      handle(channel, handler) {
        logger.log('ipcMain', 'Registering handler for channel: ' + channel);
        ipcHandlers[channel] = handler;
      },
      on(channel, handler) {
        logger.log('ipcMain', 'Registering listener for channel: ' + channel);
        if (!ipcHandlers[channel]) ipcHandlers[channel] = [];
        if (Array.isArray(ipcHandlers[channel])) {
          ipcHandlers[channel].push(handler);
        }
      },
      off(channel, handler) {
        if (Array.isArray(ipcHandlers[channel])) {
          const idx = ipcHandlers[channel].indexOf(handler);
          if (idx !== -1) ipcHandlers[channel].splice(idx, 1);
        }
      },
      // Expose internal invoke for testing/debugging
      _invoke(channel, ...args) {
        if (!ipcHandlers[channel]) {
          logger.error('ipcMain', 'No handler for channel: ' + channel);
          return Promise.resolve({ success: false, error: 'No handler registered' });
        }
        const handler = ipcHandlers[channel];
        if (typeof handler === 'function') {
          try {
            return Promise.resolve(handler({}, ...args));
          } catch (e) {
            logger.error('ipcMain', 'Handler error: ' + JSON.stringify(e));
            return Promise.reject(e);
          }
        }
        return Promise.resolve({ success: false, error: 'Handler is not a function' });
      },
    },
    dialog: {
      showErrorBox(title, message) {
        console.error('[Dialog]', title, ':', message);
      },
      showMessageBox(window, options) {
        return Promise.resolve({ response: 0 });
      },
    },
    shell: {
      openExternal(url) {
        return Promise.resolve();
      },
      openPath(path) {
        return Promise.resolve('');
      },
    },
    Menu: class {},
    clipboard: {
      writeText: () => {},
      readText: () => '',
    },
    globalShortcut: {
      register: () => false,
      unregister: () => {},
    },
    nativeTheme: {
      shouldUseDarkColors: false,
      on: () => {},
      off: () => {},
    },
    ipcRenderer,
    contextBridge: {
      exposeInMainWorld(name, apis) {
        logger.log('ElectronPatch', 'contextBridge.exposeInMainWorld: ' + name);
        // Store in global for access from renderer
        if (!global.__exposedApis) global.__exposedApis = {};
        global.__exposedApis[name] = apis;
      },
    },
  };
}

module.exports = { patchElectronModule: () => true };
