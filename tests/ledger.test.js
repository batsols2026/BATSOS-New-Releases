const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('./helpers/harness');

let h;
let supplierId;
let flour;

before(async () => {
  h = await start();
  const adminId = await h.setupStore();
  await h.login(adminId, '1234');
  supplierId = (await h.invoke('pos:createSupplier', { name: 'Wholesale Co', contact: '0321-1234567' })).data.id;
  flour = await h.addProduct({ name: 'Flour', price: 15000, cost: 10000, stock: 0 });
});
after(() => h.close());

const supplierBalance = () => h.db.prepare('SELECT balance FROM suppliers WHERE id = ?').get(supplierId).balance;

test('bulk purchase total is computed from the items, not taken from the screen', async () => {
  const res = await h.invoke('pos:recordBulkPurchase', {
    supplierId, paymentType: 'full', totalAmount: 1,
    items: [{ variantId: flour.variantId, quantity: 10, costPrice: 9000 }],
  });
  assert.equal(res.success, true, res.error);
  assert.equal(supplierBalance(), 90000);
  assert.equal(h.db.prepare('SELECT total_amount FROM purchases ORDER BY id DESC').get().total_amount, 90000);
  assert.equal(h.db.prepare('SELECT stock_qty FROM variants WHERE id = ?').get(flour.variantId).stock_qty, 10);
});

test('bulk purchase validation', async () => {
  const cases = [
    { supplierId: 9999, paymentType: 'full', items: [{ variantId: flour.variantId, quantity: 1, costPrice: 100 }] },
    { supplierId, paymentType: 'full', items: [] },
    { supplierId, paymentType: 'full', items: [{ variantId: flour.variantId, quantity: -2, costPrice: 100 }] },
    { supplierId, paymentType: 'full', items: [{ variantId: flour.variantId, quantity: 1, costPrice: -100 }] },
    { supplierId, paymentType: 'partial', paidAmount: 5000, items: [{ variantId: flour.variantId, quantity: 1, costPrice: 100 }] },
    { supplierId, paymentType: 'bogus', items: [{ variantId: flour.variantId, quantity: 1, costPrice: 100 }] },
  ];
  const before = h.count('purchases');
  for (const c of cases) {
    const res = await h.invoke('pos:recordBulkPurchase', c);
    assert.equal(res.success, false, JSON.stringify(c));
  }
  assert.equal(h.count('purchases'), before);
});

test('a partial upfront payment only adds the unpaid part to the balance', async () => {
  const before = supplierBalance();
  const res = await h.invoke('pos:recordBulkPurchase', {
    supplierId, paymentType: 'partial', paidAmount: 3000,
    items: [{ variantId: flour.variantId, quantity: 1, costPrice: 10000 }],
  });
  assert.equal(res.success, true, res.error);
  assert.equal(supplierBalance(), before + 7000);
});

test('supplier payments must be positive whole amounts within the balance', async () => {
  for (const amount of [0, -100, 10.5, '500', supplierBalance() + 1]) {
    const res = await h.invoke('pos:recordSupplierPayment', { supplierId, amount });
    assert.equal(res.success, false, `amount ${amount} should be refused`);
  }
  assert.equal((await h.invoke('pos:recordSupplierPayment', { supplierId: 9999, amount: 100 })).success, false);
});

test('a supplier payment lowers the balance and keeps the note sent by the screen', async () => {
  const before = supplierBalance();
  const res = await h.invoke('pos:recordSupplierPayment', { supplierId, amount: 20000, details: 'Payment to Wholesale Co' });
  assert.equal(res.success, true, res.error);
  assert.equal(supplierBalance(), before - 20000);
  const tx = h.db.prepare("SELECT details FROM supplier_transactions WHERE type = 'payment' ORDER BY id DESC").get();
  assert.equal(tx.details, 'Payment to Wholesale Co');
});

test('expenses: invalid amounts refused, valid ones return success', async () => {
  for (const amount of [0, -1, 1.5, 'abc', undefined]) {
    const res = await h.invoke('pos:recordExpense', { amount, source: 'Rent' });
    assert.equal(res.success, false, `amount ${amount} should be refused`);
  }
  const ok = await h.invoke('pos:recordExpense', { amount: 50000, source: 'Rent', notes: 'December' });
  assert.equal(ok.success, true);
  const list = await h.invoke('pos:getCashFlowEntries', {});
  assert.equal(list.success, true);
  assert.ok(list.data.some(e => e.source === 'Rent' && e.amount === 50000));
  const summary = await h.invoke('pos:getCashFlowSummary', {});
  assert.equal(summary.success, true);
  assert.ok(summary.data.outgoing >= 50000);
});

test('ledger overview returns the standard result shape', async () => {
  const res = await h.invoke('pos:getLedgerOverviewFiltered', {});
  assert.equal(res.success, true);
  assert.equal(typeof res.data.totalPayables, 'number');
  assert.equal(res.data.totalPayables, supplierBalance());
});

test('payables report works and shows the supplier contact', async () => {
  const res = await h.invoke('pos:getPayablesDetail', {});
  assert.equal(res.success, true, res.error);
  assert.equal(res.data[0].phone, '0321-1234567');
});

test('khata payment cannot exceed what the customer owes', async () => {
  const customerId = (await h.invoke('pos:createCustomer', { name: 'Sara' })).data.id;
  h.db.prepare('UPDATE customers SET balance = 5000 WHERE id = ?').run(customerId);
  assert.equal((await h.invoke('pos:receiveKhataPayment', { customerId, amount: 6000 })).success, false);
  assert.equal((await h.invoke('pos:receiveKhataPayment', { customerId, amount: 5000 })).success, true);
  assert.equal(h.db.prepare('SELECT balance FROM customers WHERE id = ?').get(customerId).balance, 0);
});
