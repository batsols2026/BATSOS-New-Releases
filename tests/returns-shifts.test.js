const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('./helpers/harness');

let h;
let adminId;
let cashierId;
let soap;
let shiftId;
let cashSale;

const stockOf = (p) => h.db.prepare('SELECT stock_qty FROM variants WHERE id = ?').get(p.variantId).stock_qty;
const sell = (qty, paymentMethod, extra = {}) => h.invoke('pos:submitSale', {
  cart: [h.cartLine(soap, qty)], taxRate: 0, discount: 0, total: 12000 * qty, paymentMethod, ...extra,
});
const saleItemId = (saleId) => h.db.prepare('SELECT id FROM sale_items WHERE sale_id = ?').get(saleId).id;

before(async () => {
  h = await start();
  adminId = await h.setupStore();
  await h.login(adminId, '1234');
  cashierId = await h.addUser('Cashier S', '4321', 'cashier');
  soap = await h.addProduct({ name: 'Soap', price: 12000, cost: 8000, stock: 50 });
  await h.invoke('settings:save-store', { require_shift: 1 });
});
after(() => h.close());

test('with "require shift" on, selling without an open shift is refused', async () => {
  const res = await sell(1, 'cash');
  assert.equal(res.success, false);
  assert.match(res.error, /Open a shift/);
});

test('a shift is opened for the logged-in user, whatever id the screen sends', async () => {
  await h.login(cashierId, '4321');
  const res = await h.invoke('shifts:open', { userId: adminId, openingFloat: 5000 });
  assert.equal(res.success, true, res.error);
  shiftId = res.data.shift.id;
  assert.equal(res.data.shift.user_id, cashierId);
  assert.equal((await h.invoke('shifts:open', { openingFloat: 0 })).success, false, 'second open shift refused');
});

test('sales made in the shift are attributed to it', async () => {
  cashSale = await sell(2, 'cash');
  assert.equal(cashSale.success, true, cashSale.error);
  assert.equal((await sell(1, 'card')).success, true);
  const sum = (await h.invoke('shifts:summary', { shiftId })).data;
  assert.equal(sum.sale_count, 2);
  assert.equal(sum.cash_sales, 24000);
  assert.equal(sum.card_sales, 12000);
});

test('a cashier without the refund permission cannot process a return', async () => {
  const res = await h.invoke('returns:create', {
    saleId: cashSale.data.saleId, refundMethod: 'cash', items: [{ saleItemId: saleItemId(cashSale.data.saleId), quantity: 1 }],
  });
  assert.equal(res.success, false);
});

test('a return refunds the right amount, puts stock back, and cannot exceed what was sold', async () => {
  await h.login(adminId, '1234');
  await h.invoke('shifts:open', { openingFloat: 0 });
  const stockBefore = stockOf(soap);
  const itemId = saleItemId(cashSale.data.saleId);

  const tooMany = await h.invoke('returns:create', { saleId: cashSale.data.saleId, refundMethod: 'cash', items: [{ saleItemId: itemId, quantity: 3 }] });
  assert.equal(tooMany.success, false);

  const ok = await h.invoke('returns:create', { saleId: cashSale.data.saleId, refundMethod: 'cash', reason: 'Damaged', items: [{ saleItemId: itemId, quantity: 1 }] });
  assert.equal(ok.success, true, ok.error);
  assert.equal(ok.data.total, 12000);
  assert.equal(stockOf(soap), stockBefore + 1);

  const again = await h.invoke('returns:create', { saleId: cashSale.data.saleId, refundMethod: 'cash', items: [{ saleItemId: itemId, quantity: 2 }] });
  assert.equal(again.success, false, 'only 1 left to return');

  const credit = await h.invoke('returns:create', { saleId: cashSale.data.saleId, refundMethod: 'credit', items: [{ saleItemId: itemId, quantity: 1 }] });
  assert.equal(credit.success, false, 'credit refund needs a customer on the sale');
});

test('a sale with returns cannot be voided', async () => {
  const res = await h.invoke('sales:void', { sale_id: cashSale.data.saleId, reason: 'Mistake', admin_pin: '1234' });
  assert.equal(res.success, false);
  assert.match(res.error, /returns recorded/);
});

test('a voided sale cannot be returned', async () => {
  const sale = await sell(1, 'cash');
  await h.invoke('sales:void', { sale_id: sale.data.saleId, reason: 'Mistake', admin_pin: '1234' });
  const res = await h.invoke('returns:create', { saleId: sale.data.saleId, refundMethod: 'cash', items: [{ saleItemId: saleItemId(sale.data.saleId), quantity: 1 }] });
  assert.equal(res.success, false);
  assert.match(res.error, /voided/);
});

test('closing the shift: a cashier cannot close it for the owner; expected cash and variance are right', async () => {
  await h.login(cashierId, '4321');
  const adminShift = h.db.prepare("SELECT id FROM shifts WHERE user_id = ? AND status = 'open'").get(adminId).id;
  const notMine = await h.invoke('shifts:close', { shiftId: adminShift, countedCash: 0 });
  assert.equal(notMine.success, false);

  // Cashier shift: float 50.00 + cash sales 240.00 (the cash refund was made in the admin's shift)
  const res = await h.invoke('shifts:close', { shiftId, countedCash: 28500 });
  assert.equal(res.success, true, res.error);
  assert.equal(res.data.expected_cash, 29000);
  assert.equal(res.data.shift.variance, -500);
  assert.equal(res.data.shift.status, 'closed');
  assert.equal((await h.invoke('shifts:close', { shiftId, countedCash: 0 })).success, false, 'already closed');
});
