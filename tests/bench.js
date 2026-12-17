// Timing check at a realistic shop size (not part of `npm test`).
// Run: node tests/run-bench.js   (uses a throwaway database)
const { start } = require('./helpers/harness');

const PRODUCTS = 3000;
const SALES = 20000;

const time = async (label, fn, runs = 5) => {
  const ms = [];
  let out;
  for (let i = 0; i < runs; i++) {
    const t = process.hrtime.bigint();
    out = await fn();
    ms.push(Number(process.hrtime.bigint() - t) / 1e6);
  }
  ms.sort((a, b) => a - b);
  process.stdout.write(`${label.padEnd(48)} median ${ms[Math.floor(runs / 2)].toFixed(1)} ms   max ${ms[runs - 1].toFixed(1)} ms\n`);
  return out;
};

(async () => {
  const h = await start();
  const adminId = await h.setupStore();
  await h.login(adminId, '1234');
  const db = h.db;

  const t0 = Date.now();
  db.transaction(() => {
    const p = db.prepare("INSERT INTO products (name, category, variant_schema, unit, active) VALUES (?, 'General', '{}', 'pcs', 1)");
    const v = db.prepare("INSERT INTO variants (product_id, size, color, barcode, cost_price, sale_price, stock_qty) VALUES (?, 'Default', 'Default', ?, 8000, 12000, 1000000)");
    for (let i = 0; i < PRODUCTS; i++) v.run(p.run(`Product ${i}`).lastInsertRowid, `BC${100000 + i}`);
  })();

  const catalog = (await h.invoke('pos:getCatalog')).data;
  const line = (i, qty = 1) => {
    const prod = catalog[i % catalog.length];
    return { product_id: prod.id, variant_id: prod.variants[0].id, product_name: prod.name, variant_desc: '', price: prod.variants[0].price, quantity: qty };
  };

  // Bulk history: SALES sales of 3 lines spread over the last 365 days, written directly.
  db.transaction(() => {
    const s = db.prepare("INSERT INTO sales (invoice_number, cashier_id, subtotal, tax_amount, tax_rate, discount, total, payment_method, amount_tendered, change_given, status, created_at) VALUES (?, ?, 36000, 0, 0, 0, 36000, 'cash', 36000, 0, 'completed', datetime('now', ?))");
    const it = db.prepare('INSERT INTO sale_items (sale_id, product_id, variant_id, product_name, variant_desc, quantity, unit_price, cost_price, tax_rate, line_total) VALUES (?, ?, ?, ?, \'\', 1, 12000, 8000, 0, 12000)');
    const cf = db.prepare("INSERT INTO cash_flow_entries (type, amount, source, notes, created_at) VALUES ('incoming', 36000, 'Cash Sale', ?, datetime('now', ?))");
    for (let i = 0; i < SALES; i++) {
      const ago = `-${Math.floor((i / SALES) * 365 * 24 * 60)} minutes`;
      const id = s.run(`B-${i}`, adminId, ago).lastInsertRowid;
      for (let k = 0; k < 3; k++) { const l = line(i * 3 + k); it.run(id, l.product_id, l.variant_id, l.product_name); }
      cf.run(`B-${i}`, ago);
    }
  })();
  process.stdout.write(`seeded ${PRODUCTS} products, ${SALES} sales (${SALES * 3} lines) in ${Date.now() - t0} ms\n\n`);

  const today = new Date();
  const d = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  const yearAgo = new Date(today); yearAgo.setFullYear(today.getFullYear() - 1);

  await time('pos:getCatalog (3000 products)', () => h.invoke('pos:getCatalog'));
  let n = 0;
  await time('pos:submitSale, 5-line cart (incl. stock + audit)', () => h.invoke('pos:submitSale', {
    cart: [0, 1, 2, 3, 4].map(k => line(n * 5 + k)), taxRate: 0, discount: 0, paymentMethod: 'card', total: 60000, n: n++,
  }), 20);
  await time('pos:submitSale, 50-line cart', () => h.invoke('pos:submitSale', {
    cart: Array.from({ length: 50 }, (_, k) => line(1000 + k)), taxRate: 17, discount: 0, paymentMethod: 'card',
  }), 10);
  await time('reports:daily-summary (today)', () => h.invoke('reports:daily-summary', { start: d(today), end: d(today) }));
  await time('reports:daily-summary (365 days)', () => h.invoke('reports:daily-summary', { start: d(yearAgo), end: d(today) }));
  await time('reports:sales-history page 1 (365 days)', () => h.invoke('reports:sales-history', { start: d(yearAgo), end: d(today) }));
  await time('reports:top-products (365 days)', () => h.invoke('reports:top-products', { start: d(yearAgo), end: d(today) }));
  await time('pos:getLedgerOverviewFiltered (365 days)', () => h.invoke('pos:getLedgerOverviewFiltered', { start: d(yearAgo), end: d(today) }));
  await time('backup:create (gzip, verified)', () => h.invoke('backup:create'), 3);

  const size = db.prepare('SELECT page_count * page_size AS b FROM pragma_page_count, pragma_page_size').get().b;
  process.stdout.write(`\ndatabase size: ${(size / 1024 / 1024).toFixed(1)} MB\n`);
  h.close();
})().catch((e) => { process.stderr.write(e.stack + '\n'); process.exit(1); });
