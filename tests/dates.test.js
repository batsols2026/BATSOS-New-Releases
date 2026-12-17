// Sales are stored in UTC; reports must group them by the shop's local day.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { start } = require('./helpers/harness');

let h;
let saleId;
const pad = (n) => String(n).padStart(2, '0');
const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const sqliteUtc = (d) => d.toISOString().slice(0, 19).replace('T', ' ');

// 00:30 local time on 10 March 2026: just after midnight, where UTC and local days differ
// for any timezone east of UTC (Pakistan is UTC+5, so this is 19:30 UTC on 9 March).
const justAfterMidnight = new Date(2026, 2, 10, 0, 30, 0);

before(async () => {
  h = await start();
  const adminId = await h.setupStore();
  await h.login(adminId, '1234');
  const p = await h.addProduct({ name: 'Milk', price: 20000, stock: 10 });
  const res = await h.invoke('pos:submitSale', { cart: [h.cartLine(p, 1)], taxRate: 0, discount: 0, total: 20000, paymentMethod: 'cash' });
  saleId = res.data.saleId;
  h.db.prepare('UPDATE sales SET created_at = ? WHERE id = ?').run(sqliteUtc(justAfterMidnight), saleId);
  h.db.prepare("UPDATE cash_flow_entries SET created_at = ? WHERE type = 'incoming'").run(sqliteUtc(justAfterMidnight));
});
after(() => h.close());

test('daily summary counts a just-after-midnight sale on the local day', async () => {
  const day = localDate(justAfterMidnight);
  const res = await h.invoke('reports:daily-summary', { start: day, end: day });
  assert.equal(res.transaction_count, 1);
  assert.equal(res.total_revenue, 20000);
});

test('the previous local day does not include it', async () => {
  const prev = new Date(justAfterMidnight);
  prev.setDate(prev.getDate() - 1);
  const day = localDate(prev);
  const res = await h.invoke('reports:daily-summary', { start: day, end: day });
  assert.equal(res.transaction_count, 0);
});

test('sales history and cash flow filters use the local day too', async () => {
  const day = localDate(justAfterMidnight);
  const history = await h.invoke('reports:sales-history', { start: day, end: day });
  assert.ok(history.rows.some(r => r.id === saleId));
  const summary = await h.invoke('pos:getLedgerOverviewFiltered', { start: day, end: day });
  assert.equal(summary.data.cashIn, 20000);
});

test('environment note: timezone offset used for this run', (t) => {
  // Recorded so the test report shows whether the midnight case was really exercised.
  const offsetMin = -justAfterMidnight.getTimezoneOffset();
  t.diagnostic(`local UTC offset: ${offsetMin} minutes`);
  assert.ok(Number.isFinite(offsetMin));
});
