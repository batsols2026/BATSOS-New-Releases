const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { start, ROOT } = require('./helpers/harness');

let h;
let adminId;
let cashierId;
before(async () => {
  h = await start();
  adminId = await h.setupStore();
  await h.login(adminId, '1234');
  cashierId = await h.addUser('Cashier One', '1111', 'cashier');
  await h.invoke('auth:logout');
});
after(() => h.close());

const channelsIn = (file) => [...fs.readFileSync(path.join(ROOT, file), 'utf8').matchAll(/(?:invoke|handle|registerHandler)\(\s*'([a-z]+:[A-Za-z-]+)'/g)].map(m => m[1]);

test('every registered channel has an access policy, and every policy is registered', () => {
  const { POLICY } = h.req('src/main/ipc-guard');
  const updaterChannels = new Set(channelsIn('src/main/ipc/updater.js'));
  const registered = [...h.handlers.keys()];
  assert.deepEqual(registered.filter(c => !POLICY[c]), [], 'registered without policy');
  const missing = Object.keys(POLICY).filter(c => !h.handlers.has(c) && !updaterChannels.has(c));
  assert.deepEqual(missing, [], 'policy without handler');
});

test('every channel the preload exposes is registered (updater channels excepted)', () => {
  const updaterChannels = new Set(channelsIn('src/main/ipc/updater.js'));
  const exposed = [...new Set(channelsIn('src/main/preload.js'))];
  const dangling = exposed.filter(c => !h.handlers.has(c) && !updaterChannels.has(c));
  assert.deepEqual(dangling, []);
});

test('the removed raw ledger write and debug channels are gone', () => {
  assert.equal(h.handlers.has('pos:createLedgerTransaction'), false);
  assert.equal(h.handlers.has('auth:check-db'), false);
});

test('logged-out callers cannot create users or read reports', async () => {
  await h.invoke('auth:logout');
  const before = h.count('users');
  const res = await h.invoke('auth:create-user', { name: 'Intruder', pin: '9999', role: 'admin' });
  assert.equal(res.success, false);
  assert.equal(res.denied, true);
  assert.equal(h.count('users'), before);
  const rep = await h.invoke('reports:daily-summary', { start: '2000-01-01', end: '2100-01-01' });
  assert.equal(rep.denied, true);
});

test('public channels work while logged out', async () => {
  await h.invoke('auth:logout');
  const users = await h.invoke('auth:get-users');
  assert.equal(users.success, true);
  assert.ok(users.users.some(u => u.id === adminId));
  const settings = await h.invoke('reports:store-settings');
  assert.equal(settings.name, 'Test Shop');
});

test('a cashier is refused admin and settings channels but can sell', async () => {
  await h.login(cashierId, '1111');
  for (const [channel, payload] of [
    ['auth:create-user', { name: 'X', pin: '2222', role: 'admin' }],
    ['auth:delete-user', { userId: adminId }],
    ['settings:save-store', { name: 'Hacked' }],
    ['settings:reset-database', { adminPin: '1234' }],
    ['backup:restore', { pin: '1234', fileName: 'x.db' }],
    ['settings:save-permissions', { userId: adminId, permissions: { manager: [], cashier: ['settings'] } }],
  ]) {
    const res = await h.invoke(channel, payload);
    assert.equal(res.denied, true, `${channel} should be denied for a cashier`);
  }
  assert.equal(h.db.prepare('SELECT name FROM store_settings WHERE id = 1').get().name, 'Test Shop');
  const catalog = await h.invoke('pos:getCatalog');
  assert.equal(catalog.success, true);
});

test('the actor id comes from the session, not the payload', async () => {
  await h.login(adminId, '1234');
  const p = await h.addProduct({ name: 'Pen', price: 5000, stock: 5 });
  await h.login(cashierId, '1111');
  const res = await h.invoke('pos:submitSale', {
    cart: [h.cartLine(p, 1)], taxRate: 0, discount: 0, total: 5000, paymentMethod: 'cash', cashierId: adminId,
  });
  assert.equal(res.success, true, res.error);
  const sale = h.db.prepare('SELECT cashier_id FROM sales WHERE id = ?').get(res.data.saleId);
  assert.equal(sale.cashier_id, cashierId);
});

test('a deactivated user loses access immediately', async () => {
  await h.login(adminId, '1234');
  const tempId = await h.addUser('Temp Manager', '3333', 'manager');
  await h.login(tempId, '3333');
  h.db.prepare('UPDATE users SET active = 0 WHERE id = ?').run(tempId);
  const res = await h.invoke('pos:getCatalog');
  assert.equal(res.denied, true);
});

test('calls from untrusted pages are refused, even for public channels', async () => {
  const evil = { senderFrame: { url: 'https://evil.example/' }, sender: {} };
  const res = await h.invoke('setup:getStatus', undefined, evil);
  assert.equal(res.denied, true);
});

test('the installed app only trusts its own file:// pages', () => {
  const { isTrustedSender } = h.req('src/main/ipc-guard');
  const packaged = { isPackaged: true, devOrigin: 'http://localhost:5173' };
  assert.equal(isTrustedSender({ senderFrame: { url: 'file:///C:/app/index.html' } }, packaged), true);
  assert.equal(isTrustedSender({ senderFrame: { url: 'http://localhost:5173/' } }, packaged), false);
  assert.equal(isTrustedSender({}, packaged), false, 'no frame (HTTP bridge) must be refused when packaged');
  const dev = { isPackaged: false, devOrigin: 'http://localhost:5173' };
  assert.equal(isTrustedSender({ senderFrame: { url: 'http://localhost:5173/#/checkout' } }, dev), true);
  assert.equal(isTrustedSender({ senderFrame: { url: 'http://localhost:5174/' } }, dev), false);
});

test('a suspended or missing licence blocks business actions in the main process', async () => {
  const cloud = h.req('src/main/ipc/cloud');
  await h.login(adminId, '1234');
  const p = await h.addProduct({ name: 'Lic Pen', price: 1000, stock: 5 });
  try {
    for (const verdict of [
      { active: false, hasLicense: true, key: 'K', isSuspended: true },
      { active: false, hasLicense: true, key: 'K', isRevoked: true },
      { active: false, hasLicense: false, message: 'No license found' },
    ]) {
      cloud.recordVerdict(verdict);
      await h.login(cashierId, '1111');
      const sale = await h.invoke('pos:submitSale', { cart: [h.cartLine(p, 1)], taxRate: 0, discount: 0, total: 1000, paymentMethod: 'cash' });
      assert.equal(sale.denied, true, 'sale must be refused');
      assert.equal((await h.invoke('pos:getCatalog')).denied, true);
      // Still reachable: licence screen, logout, login
      assert.notEqual((await h.invoke('cloud:get-grace-period'))?.denied, true);
      await h.login(adminId, '1234');
      assert.notEqual((await h.invoke('backup:status'))?.denied, true, 'backups stay available');
      assert.equal((await h.invoke('settings:save-store', { name: 'X' })).denied, true);
    }

    // Offline with a valid cached licence: allowed, as on screen
    cloud.recordVerdict({ active: true, needsVerification: true });
    await h.login(cashierId, '1111');
    assert.equal((await h.invoke('pos:getCatalog')).success, true);
  } finally {
    cloud.recordVerdict(null);
  }
});

test('unknown channels are refused', () => {
  const { authorize } = h.req('src/main/ipc-guard');
  const res = authorize('pos:doesNotExist', { senderFrame: { url: 'file:///x' } }, {}, { isPackaged: true });
  assert.equal(res.denied, true);
});
