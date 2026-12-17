const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('./helpers/harness');

let h;
let adminId;
before(async () => {
  h = await start();
});
after(() => h.close());

test('setup rejects a bad PIN and a missing store name', async () => {
  let res = await h.invoke('setup:complete', { storeName: 'Shop', adminName: 'Owner', adminPin: '12' });
  assert.equal(res.success, false);
  res = await h.invoke('setup:complete', { storeName: '  ', adminName: 'Owner', adminPin: '1234' });
  assert.equal(res.success, false);
  assert.equal(h.count('users'), 0);
});

test('setup runs once and cannot be re-run to create another admin', async () => {
  adminId = await h.setupStore();
  const res = await h.invoke('setup:complete', { storeName: 'Takeover', adminName: 'Evil', adminPin: '0000', categories: [] });
  assert.equal(res.success, false);
  assert.match(res.error, /already been completed/);
  assert.equal(h.count('users'), 1);
  assert.equal(h.db.prepare('SELECT name FROM store_settings WHERE id = 1').get().name, 'Test Shop');
  assert.equal(h.count('categories'), 1, 'categories must not be wiped');
});

test('login for an unknown user fails cleanly (no foreign key error)', async () => {
  const res = await h.invoke('auth:login', { userId: 999, pin: '1234' });
  assert.equal(res.success, false);
  assert.equal(res.error, 'User not found.');
  assert.equal(h.count('login_attempts', 'user_id = 999'), 0);
});

test('five wrong PINs lock the account, even for the right PIN', async () => {
  for (let i = 0; i < 5; i++) {
    const res = await h.invoke('auth:login', { userId: adminId, pin: '0000' });
    assert.equal(res.success, false);
    assert.equal(res.error, 'Invalid PIN.');
  }
  const res = await h.invoke('auth:login', { userId: adminId, pin: '1234' });
  assert.equal(res.success, false);
  assert.match(res.error, /Too many wrong PINs\. Try again in [1-5] minutes?\./);
});

test('the lock expires after the lockout window', async () => {
  // Age the failures past the 5 minute window instead of waiting.
  h.db.prepare("UPDATE login_attempts SET attempted_at = datetime('now', '-6 minutes') WHERE user_id = ?").run(adminId);
  const res = await h.invoke('auth:login', { userId: adminId, pin: '1234' });
  assert.equal(res.success, true, res.error);
  assert.equal(res.user.pin_hash, undefined, 'PIN hash must never reach the renderer');
});

test('a successful login resets the failure count', async () => {
  for (let i = 0; i < 4; i++) await h.invoke('auth:login', { userId: adminId, pin: '0000' });
  const ok = await h.invoke('auth:login', { userId: adminId, pin: '1234' });
  assert.equal(ok.success, true);
  for (let i = 0; i < 4; i++) await h.invoke('auth:login', { userId: adminId, pin: '0000' });
  const again = await h.invoke('auth:login', { userId: adminId, pin: '1234' });
  assert.equal(again.success, true, 'only 4 failures since the last success, so not locked');
});

test('logout ends the session for protected channels', async () => {
  await h.login(adminId, '1234');
  assert.equal((await h.invoke('pos:getCatalog')).success, true);
  await h.invoke('auth:logout');
  assert.equal((await h.invoke('pos:getCatalog')).denied, true);
});

test('a failed login attempt also ends the previous session', async () => {
  await h.login(adminId, '1234');
  await h.invoke('auth:login', { userId: adminId, pin: '0000' });
  assert.equal((await h.invoke('pos:getCatalog')).denied, true);
});

test('admin can manage users; PIN rules are enforced', async () => {
  await h.login(adminId, '1234');
  const bad = await h.invoke('auth:create-user', { name: 'Short', pin: '12', role: 'cashier' });
  assert.equal(bad.success, false);
  const id = await h.addUser('Cashier A', '2468', 'cashier');
  const login = await h.invoke('auth:login', { userId: id, pin: '2468' });
  assert.equal(login.success, true);
  assert.equal(login.user.role, 'cashier');
});
