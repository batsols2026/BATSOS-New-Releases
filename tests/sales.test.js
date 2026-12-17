const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('./helpers/harness');

let h;
let adminId;
let soap;   // 120.00, 20 in stock
let rice;   // sold by kg, 250.00 per kg
let customerId;

before(async () => {
  h = await start();
  adminId = await h.setupStore({ allowCredit: true });
  await h.login(adminId, '1234');
  soap = await h.addProduct({ name: 'Soap', price: 12000, cost: 8000, stock: 20 });
  rice = await h.addProduct({ name: 'Rice', price: 25000, cost: 20000, stock: 50, unit: 'kg', allowDecimal: true });
  customerId = (await h.invoke('pos:createCustomer', { name: 'Ali', phone: '0300' })).data.id;
});
after(() => h.close());

const stockOf = (p) => h.db.prepare('SELECT stock_qty FROM variants WHERE id = ?').get(p.variantId).stock_qty;

test('a cash sale is priced from the database and stock is deducted', async () => {
  const before = stockOf(soap);
  const res = await h.invoke('pos:submitSale', {
    cart: [h.cartLine(soap, 2)], taxRate: 10, discount: 4000, total: 22000, paymentMethod: 'cash', amountTendered: 25000,
  });
  assert.equal(res.success, true, res.error);
  const sale = h.db.prepare('SELECT * FROM sales WHERE id = ?').get(res.data.saleId);
  // 2 x 120.00 = 240.00, less 40.00 discount = 200.00, +10% tax = 220.00
  assert.equal(sale.subtotal, 24000);
  assert.equal(sale.discount, 4000);
  assert.equal(sale.tax_amount, 2000);
  assert.equal(sale.total, 22000);
  assert.equal(sale.amount_tendered, 25000);
  assert.equal(sale.change_given, 3000);
  assert.equal(stockOf(soap), before - 2);
  const item = h.db.prepare('SELECT * FROM sale_items WHERE sale_id = ?').get(sale.id);
  assert.equal(item.unit_price, 12000);
  assert.equal(item.cost_price, 8000);
  assert.equal(item.line_total, 24000);
});

test('a tampered unit price is refused and nothing is written', async () => {
  const sales = h.count('sales');
  const stock = stockOf(soap);
  const res = await h.invoke('pos:submitSale', {
    cart: [h.cartLine(soap, 1, { price: 100 })], taxRate: 0, discount: 0, total: 100, paymentMethod: 'cash',
  });
  assert.equal(res.success, false);
  assert.match(res.error, /price of Soap has changed/);
  assert.equal(h.count('sales'), sales);
  assert.equal(stockOf(soap), stock);
});

test('a tampered total is refused', async () => {
  const res = await h.invoke('pos:submitSale', {
    cart: [h.cartLine(soap, 1)], taxRate: 0, discount: 0, total: 1, paymentMethod: 'card',
  });
  assert.equal(res.success, false);
  assert.match(res.error, /total is out of date/);
});

test('discounts above the subtotal, negative or fractional are refused', async () => {
  for (const discount of [12001, -500, 10.5]) {
    const res = await h.invoke('pos:submitSale', {
      cart: [h.cartLine(soap, 1)], taxRate: 0, discount, paymentMethod: 'card',
    });
    assert.equal(res.success, false, `discount ${discount} should be refused`);
  }
});

test('tax rate outside 0-100 is refused', async () => {
  const res = await h.invoke('pos:submitSale', { cart: [h.cartLine(soap, 1)], taxRate: 150, discount: 0, paymentMethod: 'card' });
  assert.equal(res.success, false);
});

test('fractional quantities only for products sold by weight or length', async () => {
  const bad = await h.invoke('pos:submitSale', { cart: [h.cartLine(soap, 1.5)], taxRate: 0, discount: 0, paymentMethod: 'card' });
  assert.equal(bad.success, false);
  assert.match(bad.error, /whole units/);
  const ok = await h.invoke('pos:submitSale', { cart: [h.cartLine(rice, 1.25)], taxRate: 0, discount: 0, total: 31250, paymentMethod: 'card' });
  assert.equal(ok.success, true, ok.error);
  assert.equal(h.db.prepare('SELECT total FROM sales WHERE id = ?').get(ok.data.saleId).total, 31250);
});

test('zero, negative and duplicate lines are refused', async () => {
  for (const cart of [[h.cartLine(soap, 0)], [h.cartLine(soap, -1)], [h.cartLine(soap, 1), h.cartLine(soap, 1)], []]) {
    const res = await h.invoke('pos:submitSale', { cart, taxRate: 0, discount: 0, paymentMethod: 'card' });
    assert.equal(res.success, false);
  }
});

test('cash received below the total is refused', async () => {
  const res = await h.invoke('pos:submitSale', {
    cart: [h.cartLine(soap, 1)], taxRate: 0, discount: 0, paymentMethod: 'cash', amountTendered: 5000,
  });
  assert.equal(res.success, false);
});

test('a credit sale needs a real customer and raises their balance', async () => {
  const noCustomer = await h.invoke('pos:submitSale', { cart: [h.cartLine(soap, 1)], taxRate: 0, discount: 0, paymentMethod: 'khata', customerId: 9999 });
  assert.equal(noCustomer.success, false);
  const res = await h.invoke('pos:submitSale', { cart: [h.cartLine(soap, 1)], taxRate: 0, discount: 0, total: 12000, paymentMethod: 'khata', customerId });
  assert.equal(res.success, true, res.error);
  assert.equal(h.db.prepare('SELECT balance FROM customers WHERE id = ?').get(customerId).balance, 12000);
});

test('split payment parts must add up to the total', async () => {
  const sales = h.count('sales');
  const res = await h.invoke('pos:recordPartialSale', {
    cart: [h.cartLine(soap, 2)], taxRate: 0, discount: 0, totalAmount: 24000,
    cashAmount: 10000, cardAmount: 0, creditAmount: 1000, customerId,
  });
  assert.equal(res.success, false);
  assert.match(res.error, /add up to the total/);
  assert.equal(h.count('sales'), sales);
});

test('split payment rejects negative or fractional parts', async () => {
  const res = await h.invoke('pos:recordPartialSale', {
    cart: [h.cartLine(soap, 1)], taxRate: 0, discount: 0,
    cashAmount: 13000, cardAmount: 0, creditAmount: -1000, customerId,
  });
  assert.equal(res.success, false);
});

test('a valid split payment records cash, card and credit correctly', async () => {
  const balanceBefore = h.db.prepare('SELECT balance FROM customers WHERE id = ?').get(customerId).balance;
  const res = await h.invoke('pos:recordPartialSale', {
    cart: [h.cartLine(soap, 2)], taxRate: 0, discount: 0, totalAmount: 24000,
    cashAmount: 10000, cardAmount: 4000, creditAmount: 10000, customerId,
  });
  assert.equal(res.success, true, res.error);
  const sale = h.db.prepare('SELECT * FROM sales WHERE id = ?').get(res.data.saleId);
  assert.equal(sale.total, 24000);
  assert.equal(sale.amount_tendered, 14000);
  assert.equal(h.db.prepare('SELECT balance FROM customers WHERE id = ?').get(customerId).balance, balanceBefore + 10000);
  const cashIn = h.db.prepare("SELECT SUM(amount) AS s FROM cash_flow_entries WHERE notes = ? AND type = 'incoming'").get(sale.invoice_number).s;
  assert.equal(cashIn, 14000);
});

test('a product deleted after it was added to the cart cannot be sold', async () => {
  const pen = await h.addProduct({ name: 'Pen', price: 3000, stock: 5 });
  await h.invoke('pos:deleteProduct', pen.productId);
  const res = await h.invoke('pos:submitSale', { cart: [h.cartLine(pen, 1)], taxRate: 0, discount: 0, paymentMethod: 'card' });
  assert.equal(res.success, false);
  assert.match(res.error, /no longer available/);
});

test('a cashier without the discount permission cannot give one', async () => {
  const cashierId = await h.addUser('Cashier B', '1357', 'cashier');
  const perms = JSON.parse(h.db.prepare('SELECT role_permissions FROM store_settings WHERE id = 1').get().role_permissions);
  perms.cashier = perms.cashier.filter(k => k !== 'discount');
  h.db.prepare('UPDATE store_settings SET role_permissions = ? WHERE id = 1').run(JSON.stringify(perms));
  await h.login(cashierId, '1357');
  const res = await h.invoke('pos:submitSale', { cart: [h.cartLine(soap, 1)], taxRate: 0, discount: 1000, total: 11000, paymentMethod: 'card' });
  assert.equal(res.success, false);
  assert.match(res.error, /not allowed to give discounts/);
  await h.login(adminId, '1234');
});

test('only staff with Settings access can change the tax rate at the register', async () => {
  h.db.prepare('UPDATE store_settings SET cash_tax_rate = 5, card_tax_rate = 17 WHERE id = 1').run();
  try {
    const cashierId = await h.addUser('Cashier T', '2468', 'cashier');
    await h.login(cashierId, '2468');
    const sell = (taxRate, paymentMethod, total) => h.invoke('pos:submitSale', { cart: [h.cartLine(soap, 1)], taxRate, discount: 0, total, paymentMethod });

    const zero = await sell(0, 'cash', 12000);
    assert.equal(zero.success, false);
    assert.match(zero.error, /tax rate for this sale is 5%/);
    const wrongMethod = await sell(5, 'card', 12600);
    assert.equal(wrongMethod.success, false, 'card sales use the card rate');

    assert.equal((await sell(5, 'cash', 12600)).success, true);
    assert.equal((await sell(17, 'card', 14040)).success, true);

    const split = await h.invoke('pos:recordPartialSale', {
      cart: [h.cartLine(soap, 1)], cashAmount: 12000, cardAmount: 0, creditAmount: 0, taxRate: 0, discount: 0, totalAmount: 12000,
    });
    assert.equal(split.success, false, 'split sales use the cash rate');

    await h.login(adminId, '1234');
    assert.equal((await sell(0, 'cash', 12000)).success, true, 'admin may override');
  } finally {
    h.db.prepare('UPDATE store_settings SET cash_tax_rate = 0, card_tax_rate = 0 WHERE id = 1').run();
    await h.login(adminId, '1234');
  }
});

test('voiding a sale needs a reason and an authorised PIN, and restores stock', async () => {
  const sale = await h.invoke('pos:submitSale', { cart: [h.cartLine(soap, 3)], taxRate: 0, discount: 0, total: 36000, paymentMethod: 'cash' });
  const stockAfterSale = stockOf(soap);
  assert.equal((await h.invoke('sales:void', { sale_id: sale.data.saleId, reason: '', admin_pin: '1234' })).success, false);
  assert.equal((await h.invoke('sales:void', { sale_id: sale.data.saleId, reason: 'Wrong item', admin_pin: '9999' })).success, false);
  const ok = await h.invoke('sales:void', { sale_id: sale.data.saleId, reason: 'Wrong item', admin_pin: '1234' });
  assert.equal(ok.success, true, ok.error);
  assert.equal(stockOf(soap), stockAfterSale + 3);
  assert.equal(h.db.prepare('SELECT status FROM sales WHERE id = ?').get(sale.data.saleId).status, 'voided');
});
