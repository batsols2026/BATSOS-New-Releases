const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { start } = require('./helpers/harness');

let h;
let adminId;
const settings = () => h.db.prepare('SELECT * FROM store_settings WHERE id = 1').get();

before(async () => {
  h = await start();
  adminId = await h.setupStore({ address: '12 Main Bazar', phone: '042-111', ntn: 'NTN-1', receiptFooter: 'Thank you' });
  await h.login(adminId, '1234');
});
after(() => h.close());

test('saving one setting leaves every other setting alone (onboarding bug)', async () => {
  const res = await h.invoke('settings:save-store', { onboarding_completed: 1 });
  assert.equal(res.success, true);
  const s = settings();
  assert.equal(s.onboarding_completed, 1);
  assert.equal(s.name, 'Test Shop');
  assert.equal(s.address, '12 Main Bazar');
  assert.equal(s.phone, '042-111');
  assert.equal(s.ntn, 'NTN-1');
  assert.equal(s.receipt_footer, 'Thank you');
});

test('a logo can be set and removed', async () => {
  const logo = 'data:image/png;base64,iVBORw0KGgo=';
  assert.equal((await h.invoke('settings:save-store', { logo_base64: logo })).success, true);
  assert.equal(settings().logo_base64, logo);
  assert.equal((await h.invoke('settings:save-store', { logo_base64: null })).success, true);
  assert.equal(settings().logo_base64, null);
});

test('invalid values are refused and nothing is changed', async () => {
  for (const bad of [{ logo_base64: 'javascript:alert(1)' }, { cash_tax_rate: 250 }, { currency_code: 'RUPEES' }]) {
    const res = await h.invoke('settings:save-store', { name: 'Changed', ...bad });
    assert.equal(res.success, false, JSON.stringify(bad));
  }
  assert.equal(settings().name, 'Test Shop');
});

test('unknown columns in the payload are ignored', async () => {
  const res = await h.invoke('settings:save-store', { setup_complete: 0, role_permissions: '{"cashier":["settings"]}' });
  assert.equal(res.success, true);
  assert.equal(settings().setup_complete, 1);
  assert.notEqual(settings().role_permissions, '{"cashier":["settings"]}');
});

test('a cashier cannot be given the settings permission', async () => {
  const res = await h.invoke('settings:save-permissions', { permissions: { manager: ['reports'], cashier: ['settings', 'ledger'] } });
  assert.equal(res.success, true, res.error);
  assert.deepEqual(res.permissions.cashier, ['ledger']);
});

test('reset with a wrong PIN deletes nothing; it takes a backup and wipes atomically with the right one', async () => {
  const p = await h.addProduct({ name: 'Tea', price: 5000, stock: 10 });
  await h.invoke('pos:submitSale', { cart: [h.cartLine(p, 1)], taxRate: 0, discount: 0, total: 5000, paymentMethod: 'cash' });
  assert.equal(h.count('sales'), 1);

  const wrong = await h.invoke('settings:reset-database', { adminPin: '0000' });
  assert.equal(wrong.success, false);
  assert.equal(h.count('sales'), 1);

  const ok = await h.invoke('settings:reset-database', { adminPin: '1234' });
  assert.equal(ok.success, true, ok.error);
  assert.match(ok.backupFile, /^batsos-before-reset/);
  assert.equal(h.count('sales'), 0);
  assert.equal(h.count('products'), 1, 'products are kept by the sales reset');
  assert.equal(settings().name, 'Test Shop');

  const backupDir = path.join(h.tmpDir, 'backups');
  const files = fs.existsSync(backupDir) ? fs.readdirSync(backupDir) : [];
  assert.ok(files.some(f => f.startsWith('batsos-before-reset')), `backup file missing; found ${files.join(', ')}`);
});

test('admin PIN prompts lock after five wrong PINs, across void, restore and reset', async () => {
  for (let i = 0; i < 2; i++) await h.invoke('settings:reset-database', { adminPin: '0000' });
  for (let i = 0; i < 2; i++) await h.invoke('backup:delete', { pin: '0000', fileName: 'nope.db' });
  await h.invoke('sales:void', { sale_id: 1, reason: 'x', admin_pin: '0000' });
  const locked = await h.invoke('settings:reset-database', { adminPin: '1234' });
  assert.equal(locked.success, false);
  assert.match(locked.error, /Too many wrong PINs/);
  const lockedRestore = await h.invoke('backup:restore', { pin: '1234', fileName: 'x.db' });
  assert.match(lockedRestore.error, /Too many wrong PINs/);
});
