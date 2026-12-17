// Test harness: runs the real main-process code under Electron's Node with a fake
// 'electron' module and a throwaway userData folder. Never touches the live shop data.
const Module = require('module');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'batsos-test-'));
const handlers = new Map();
const state = { isPackaged: false };

const electronMock = {
  app: {
    getPath: (name) => (name === 'downloads' ? path.join(tmpDir, 'downloads') : tmpDir),
    get isPackaged() { return state.isPackaged; },
    getVersion: () => '0.0.0-test',
    relaunch() {},
    exit() {},
    on() {},
    whenReady: () => Promise.resolve(),
  },
  ipcMain: {
    handle(channel, fn) {
      if (handlers.has(channel)) throw new Error(`Handler registered twice: ${channel}`);
      handlers.set(channel, fn);
    },
    removeHandler(channel) { handlers.delete(channel); },
    on() {},
  },
  dialog: {
    showSaveDialog: async () => ({ canceled: true }),
    showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
    showMessageBox: async () => ({ response: 0 }),
  },
  shell: { openPath: async () => '', openExternal: async () => {} },
  BrowserWindow: class { static fromWebContents() { return null; } static getAllWindows() { return []; } },
  Menu: { setApplicationMenu() {}, buildFromTemplate: () => ({}) },
  session: { defaultSession: null },
};

const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === 'electron') return electronMock;
  return originalLoad.call(this, request, ...rest);
};

// Keep handler logging out of the test output.
for (const k of ['log', 'info', 'warn', 'error']) console[k] = () => {};

const ROOT = path.join(__dirname, '..', '..');
const req = (p) => require(path.join(ROOT, p));

const TRUSTED = { senderFrame: { url: 'file:///C:/BATSOS/resources/app.asar/dist/index.html' }, sender: {} };

async function start() {
  const { initDatabase, getDb, closeDatabase } = req('src/main/database');
  await initDatabase();
  const { registerAllHandlers } = req('src/main/ipc/index');
  const { failed } = registerAllHandlers({}, { withUpdater: false });
  if (failed.length) throw new Error(`Handlers failed to register: ${failed.join(', ')}`);

  const invoke = async (channel, payload, event = TRUSTED) => {
    const fn = handlers.get(channel);
    if (!fn) throw new Error(`No handler for ${channel}`);
    return fn(event, payload);
  };

  const h = {
    tmpDir, handlers, state, invoke, db: getDb(), req,
    async setupStore(overrides = {}) {
      const res = await invoke('setup:complete', {
        storeName: 'Test Shop', adminName: 'Owner', adminPin: '1234', categories: ['General'], ...overrides,
      });
      if (!res.success) throw new Error('setup failed: ' + res.error);
      return h.db.prepare("SELECT id FROM users WHERE role = 'admin'").get().id;
    },
    async login(userId, pin) {
      const res = await invoke('auth:login', { userId, pin });
      if (!res.success) throw new Error(`login failed for ${userId}: ${res.error}`);
      return res.user;
    },
    async addUser(name, pin, role) {
      const res = await invoke('auth:create-user', { name, pin, role });
      if (!res.success) throw new Error('create user failed: ' + res.error);
      return h.db.prepare('SELECT id FROM users WHERE name = ?').get(name).id;
    },
    // Adds a product with one variant; prices in minor units.
    async addProduct({ name, price, cost = 0, stock = 10, unit = 'pcs', allowDecimal = false }) {
      const res = await invoke('pos:saveProduct', {
        product: { name, unit, allow_decimal: allowDecimal },
        variants: [{ size: 'Default', color: 'Default', cost_price: cost, sale_price: price, stock_qty: stock }],
      });
      if (!res.success) throw new Error('save product failed: ' + res.error);
      const v = h.db.prepare('SELECT v.id, v.product_id FROM variants v WHERE v.product_id = ?').get(res.data.productId);
      return { productId: v.product_id, variantId: v.id, price, name };
    },
    cartLine(p, quantity = 1, overrides = {}) {
      return { product_id: p.productId, variant_id: p.variantId, product_name: p.name, variant_desc: '', price: p.price, quantity, ...overrides };
    },
    count(table, where = '1=1', ...args) {
      return h.db.prepare(`SELECT COUNT(*) AS c FROM ${table} WHERE ${where}`).get(...args).c;
    },
    close() {
      try { closeDatabase(); } catch (e) { /* already closed */ }
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e) { /* Windows may hold the file briefly */ }
    },
  };
  return h;
}

module.exports = { start, TRUSTED, ROOT };
