const { ipcMain, dialog, app } = require('electron');
const { getDb } = require('../database');
const fs = require('fs');
const path = require('path');
const { applyStockChange, round3 } = require('../stock');
const { nextInvoiceNumber, getOpenShiftId, getUserRole, checkSaleAllowed, priceSale } = require('../sales-helpers');
const { roleHas } = require('../permissions');

// Inserts line items (already priced by priceSale) and deducts stock with an audit movement per line.
function insertSaleItems(db, saleId, invoiceNumber, lines, userId, taxRate) {
  const insertItem = db.prepare(`
    INSERT INTO sale_items
    (sale_id, product_id, variant_id, product_name, variant_desc, quantity, unit_price, cost_price, tax_rate, line_total)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const costOf = db.prepare('SELECT cost_price FROM variants WHERE id = ?');
  for (const line of lines) {
    insertItem.run(
      saleId,
      line.product_id,
      line.variant_id,
      line.product_name,
      line.variant_desc,
      line.quantity,
      line.price,
      costOf.get(line.variant_id)?.cost_price ?? 0,
      taxRate,
      line.line_total
    );
    applyStockChange(db, { variantId: line.variant_id, delta: -line.quantity, reason: 'sale', reference: invoiceNumber, userId, clampAtZero: true });
  }
}

const isAmount = (n) => Number.isInteger(n) && n > 0 && n <= 1e13;

// The renderer computes the same total; a mismatch means its cart is stale or was altered.
function checkClientTotal(priced, clientTotal) {
  if (clientTotal != null && Math.round(Number(clientTotal)) !== priced.total) {
    return 'The cart total is out of date. Remove the items and add them again.';
  }
  return null;
}

function registerPosHandlers(ipcHandlers = {}) {
  // Helper to register handler in both ipcMain and ipcHandlers dict
  const registerHandler = (channel, handler) => {
    ipcMain.handle(channel, handler);
    if (ipcHandlers) ipcHandlers[channel] = handler;
  };

  registerHandler('pos:getCatalog', () => {
    const db = getDb();
    try {
      // Fetch all active products and their variants
      const stmt = db.prepare(`
        SELECT
          p.id as product_id, p.name as product_name, p.sku as product_sku, p.tax_rate, p.category, p.variant_schema,
          p.unit, p.allow_decimal, p.reorder_level,
          v.id as variant_id, v.size, v.color, v.barcode, v.cost_price, v.sale_price, v.stock_qty
        FROM products p
        JOIN variants v ON p.id = v.product_id
        WHERE p.active = 1
        ORDER BY p.name ASC, v.size ASC
      `);

      const rows = stmt.all();

      // Group by product
      const catalog = [];
      const productMap = new Map();

      rows.forEach(row => {
        if (!productMap.has(row.product_id)) {
          const variantSchema = row.variant_schema ? JSON.parse(row.variant_schema) : { dimensions: ['color', 'size'], hasVariants: true };
          const product = {
            id: row.product_id,
            name: row.product_name,
            sku: row.product_sku,
            category: row.category,
            tax_rate: row.tax_rate,
            unit: row.unit || 'pcs',
            allow_decimal: !!row.allow_decimal,
            reorder_level: row.reorder_level ?? 5,
            variant_schema: variantSchema,
            variants: []
          };
          productMap.set(row.product_id, product);
          catalog.push(product);
        }

        productMap.get(row.product_id).variants.push({
          id: row.variant_id,
          size: row.size,
          color: row.color,
          barcode: row.barcode,
          cost_price: row.cost_price,
          price: row.sale_price,
          stock: round3(row.stock_qty)
        });
      });

      return { success: true, data: catalog };
    } catch (error) {
      return { success: false, error: error.message };
    }
  });

  registerHandler('pos:submitSale', (event, { cart, taxRate, discount, total: clientTotal, paymentMethod, amountTendered, cashierId, customerId } = {}) => {
    const db = getDb();

    if (!['cash', 'card', 'khata'].includes(paymentMethod)) {
      return { success: false, error: `Invalid payment method: ${paymentMethod}` };
    }
    if (paymentMethod === 'khata' && !(customerId && db.prepare('SELECT 1 FROM customers WHERE id = ?').get(customerId))) {
      return { success: false, error: 'Select a customer for credit sales.' };
    }

    const priced = priceSale(db, cart, { discount, taxRate });
    if (priced.error) return { success: false, error: priced.error };
    const stale = checkClientTotal(priced, clientTotal);
    if (stale) return { success: false, error: stale };
    const total = priced.total;

    let tendered = total;
    if (paymentMethod === 'cash' && amountTendered != null) {
      tendered = Math.round(Number(amountTendered));
      if (!Number.isFinite(tendered) || tendered < total) return { success: false, error: 'Cash received is less than the total.' };
    }

    const resolvedCashierId = cashierId;
    const blocked = checkSaleAllowed(db, { cashierId: resolvedCashierId, discount: priced.discount, usesCredit: paymentMethod === 'khata', taxRate: priced.taxRate, byCard: paymentMethod === 'card' });
    if (blocked) return { success: false, error: blocked };

    const submitTransaction = db.transaction(() => {
      const invoiceNumber = nextInvoiceNumber(db);
      const shiftId = getOpenShiftId(db, resolvedCashierId);

      const saleResult = db.prepare(`
        INSERT INTO sales
        (invoice_number, cashier_id, customer_id, subtotal, tax_amount, tax_rate, discount, total, payment_method, amount_tendered, change_given, status, shift_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?)
      `).run(
        invoiceNumber,
        resolvedCashierId,
        customerId || null,
        priced.subtotal,
        priced.taxAmount,
        priced.taxRate,
        priced.discount,
        total,
        paymentMethod,
        tendered,
        tendered - total,
        shiftId
      );

      if (paymentMethod === 'khata' && customerId) {
        db.prepare('UPDATE customers SET balance = balance + ? WHERE id = ?').run(total, customerId);
      }

      if (paymentMethod === 'cash') {
        db.prepare("INSERT INTO cash_flow_entries (type, amount, source, notes) VALUES ('incoming', ?, 'Cash Sale', ?)").run(total, invoiceNumber);
      } else if (paymentMethod === 'card') {
        db.prepare("INSERT INTO cash_flow_entries (type, amount, source, notes) VALUES ('incoming', ?, 'Card Sale', ?)").run(total, invoiceNumber);
      }

      const saleId = saleResult.lastInsertRowid;
      insertSaleItems(db, saleId, invoiceNumber, priced.lines, resolvedCashierId, priced.taxRate);

      return { saleId, invoiceNumber };
    });

    try {
      const result = submitTransaction();

      try {
        const storeName = db.prepare('SELECT name FROM store_settings LIMIT 1').get()?.name || 'Unknown';
        db.prepare(
          'INSERT INTO activity_logs (licenseKey, storeName, action, timestamp, details) VALUES (?, ?, ?, ?, ?)'
        ).run('local', storeName, 'SALE', new Date().toISOString(), JSON.stringify({ invoiceNumber: result.invoiceNumber, total, paymentMethod }));
      } catch (logErr) {
      }

      return { success: true, data: result };
    } catch (error) {
      return { success: false, error: error.message };
    }
  });

  // ─────────────────────────────────────────────
  // Customer & Khata Management
  // ─────────────────────────────────────────────

  registerHandler('pos:searchCustomers', (event, query) => {
    const db = getDb();
    try {
      let rows;
      if (query && query.trim()) {
        rows = db.prepare(`SELECT * FROM customers WHERE name LIKE ? OR phone LIKE ? ORDER BY name ASC LIMIT 20`)
          .all(`%${query}%`, `%${query}%`);
      } else {
        rows = db.prepare(`SELECT * FROM customers ORDER BY name ASC LIMIT 50`).all();
      }
      return { success: true, data: rows };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  registerHandler('pos:createCustomer', (event, { name, phone, address }) => {
    const db = getDb();
    try {
      const res = db.prepare(`INSERT INTO customers (name, phone, address, balance) VALUES (?, ?, ?, 0)`)
        .run(name, phone || '', address || '');
      return { success: true, data: { id: res.lastInsertRowid, name, phone, address, balance: 0 } };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  registerHandler('pos:receiveKhataPayment', (event, { customerId, amount, cashierId, notes }) => {
    const db = getDb();

    if (!Number.isInteger(amount) || amount <= 0) {
      return { success: false, error: 'Invalid amount: must be a whole number greater than zero' };
    }

    const customer = db.prepare('SELECT id, balance FROM customers WHERE id = ?').get(customerId);
    if (!customer) return { success: false, error: 'Customer not found' };

    if (amount > customer.balance) {
      return { success: false, error: 'Payment amount exceeds outstanding balance' };
    }

    const receiveTx = db.transaction(() => {
      db.prepare(`INSERT INTO khata_transactions (customer_id, amount, cashier_id, notes) VALUES (?, ?, ?, ?)`)
        .run(customerId, amount, cashierId, notes || '');
      db.prepare(`UPDATE customers SET balance = balance - ? WHERE id = ?`).run(amount, customerId);
      // Record as actual cash received (khata sale was credit, this is the real cash in)
      db.prepare(`INSERT INTO cash_flow_entries (type, amount, source, notes) VALUES ('incoming', ?, 'Khata Payment', ?)`)
        .run(amount, notes || `Payment from customer #${customerId}`);
    });

    try {
      receiveTx();
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  registerHandler('pos:getCustomerHistory', (event, customerId) => {
    const db = getDb();
    try {
      // Fetch khata sales only (cash/card sales don't affect the customer's credit balance)
      const sales = db.prepare(`
        SELECT s.id, s.invoice_number as reference, s.total as amount, s.created_at, 'sale' as type,
               GROUP_CONCAT(si.quantity || 'x ' || si.product_name, ', ') as details
        FROM sales s
        LEFT JOIN sale_items si ON s.id = si.sale_id
        WHERE s.customer_id = ? AND s.payment_method = 'khata' AND s.status != 'voided'
        GROUP BY s.id
        ORDER BY s.created_at DESC LIMIT 200
      `).all(customerId);

      // Fetch payments
      const payments = db.prepare(`
        SELECT id, 'Payment' as reference, amount, created_at, 'payment' as type, notes as details
        FROM khata_transactions
        WHERE customer_id = ?
        ORDER BY created_at DESC LIMIT 200
      `).all(customerId);

      // Merge and sort descending
      const history = [...sales, ...payments].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      
      return { success: true, data: history };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  // ─────────────────────────────────────────────
  // Inventory Management
  // ─────────────────────────────────────────────

  registerHandler('pos:saveProduct', async (_, { product, variants, userId }) => {
    const db = getDb();
    if (!product?.name || !String(product.name).trim()) return { success: false, error: 'Product name is required.' };
    if (!Array.isArray(variants) || variants.length === 0) return { success: false, error: 'Add at least one item row.' };

    const DECIMAL_UNITS = ['kg', 'g', 'l', 'ml', 'm', 'cm', 'ft'];
    const unit = String(product.unit || 'pcs').trim() || 'pcs';
    const allowDecimal = product.allow_decimal != null ? (product.allow_decimal ? 1 : 0) : (DECIMAL_UNITS.includes(unit.toLowerCase()) ? 1 : 0);
    const reorderLevel = Number.isFinite(Number(product.reorder_level)) ? Math.max(0, Number(product.reorder_level)) : 5;
    const sku = product.sku ? String(product.sku).trim() : null;

    // Friendly duplicate checks (UNIQUE constraints would otherwise abort with a cryptic error)
    if (sku) {
      const dupSku = db.prepare('SELECT id, name FROM products WHERE sku = ? AND id != ?').get(sku, product.id || 0);
      if (dupSku) return { success: false, error: `SKU "${sku}" is already used by "${dupSku.name}".` };
    }
    const seenBarcodes = new Set();
    for (const v of variants) {
      const bc = v.barcode ? String(v.barcode).trim() : '';
      if (!bc) continue;
      if (seenBarcodes.has(bc)) return { success: false, error: `Barcode "${bc}" is used twice in this product.` };
      seenBarcodes.add(bc);
      const dup = db.prepare('SELECT v.id, p.name FROM variants v JOIN products p ON p.id = v.product_id WHERE v.barcode = ? AND v.id != ?').get(bc, v.id || 0);
      if (dup) return { success: false, error: `Barcode "${bc}" is already used by "${dup.name}".` };
    }

    const saveTransaction = db.transaction(() => {
      let productId = product.id;
      const variantSchema = JSON.stringify(product.variant_schema || { dimensions: [], hasVariants: false });

      if (productId) {
        db.prepare(`
          UPDATE products
          SET name = ?, name_urdu = ?, sku = ?, category = ?, variant_schema = ?, unit = ?, allow_decimal = ?, reorder_level = ?
          WHERE id = ?
        `).run(product.name.trim(), product.name_urdu || '', sku, product.category || '', variantSchema, unit, allowDecimal, reorderLevel, productId);
      } else {
        const result = db.prepare(`
          INSERT INTO products (name, name_urdu, sku, category, tax_rate, variant_schema, unit, allow_decimal, reorder_level, active)
          VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, 1)
        `).run(product.name.trim(), product.name_urdu || '', sku, product.category || '', variantSchema, unit, allowDecimal, reorderLevel);
        productId = result.lastInsertRowid;
      }

      // Sync variants: delete removed ones that have no sales history
      const existingIds = db.prepare('SELECT id FROM variants WHERE product_id = ?').all(productId).map(v => v.id);
      const incomingIds = variants.map(v => v.id).filter(Boolean);
      for (const oldId of existingIds) {
        if (incomingIds.includes(oldId)) continue;
        const used = db.prepare('SELECT COUNT(*) as c FROM sale_items WHERE variant_id = ?').get(oldId).c;
        if (used === 0) {
          db.prepare('DELETE FROM stock_movements WHERE variant_id = ?').run(oldId);
          db.prepare('DELETE FROM variants WHERE id = ?').run(oldId);
        }
      }

      const insertVariant = db.prepare(`
        INSERT INTO variants (product_id, size, color, barcode, cost_price, sale_price, stock_qty)
        VALUES (?, ?, ?, ?, ?, ?, 0)
      `);
      const updateVariant = db.prepare(`
        UPDATE variants SET size = ?, color = ?, barcode = ?, cost_price = ?, sale_price = ? WHERE id = ?
      `);

      for (const v of variants) {
        const barcode = v.barcode ? String(v.barcode).trim() : null;
        const cost = Math.max(0, Math.round(Number(v.cost_price) || 0));
        const price = Math.max(0, Math.round(Number(v.sale_price) || 0));
        const desired = round3(v.stock_qty);

        if (v.id) {
          updateVariant.run(v.size || 'Default', v.color || 'Default', barcode, cost, price, v.id);
          // Apply only what the user changed, so sales made while the form was open are kept.
          const original = v.original_stock != null ? round3(v.original_stock) : round3(db.prepare('SELECT stock_qty FROM variants WHERE id = ?').get(v.id)?.stock_qty);
          const delta = round3(desired - original);
          if (delta !== 0) applyStockChange(db, { variantId: v.id, delta, reason: 'edit', reference: 'Product edit', userId, clampAtZero: true });
        } else {
          const res = insertVariant.run(productId, v.size || 'Default', v.color || 'Default', barcode, cost, price);
          if (desired > 0) applyStockChange(db, { variantId: res.lastInsertRowid, delta: desired, reason: 'opening', reference: 'Opening stock', userId });
        }
      }

      return { productId };
    });

    try {
      const result = saveTransaction();
      return { success: true, data: result };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  registerHandler('pos:adjustStock', (_, { variantId, delta, mode, quantity, reason, notes, userId }) => {
    const db = getDb();
    const role = getUserRole(db, userId);
    if (!role || !roleHas(db, role, 'adjust_stock')) return { success: false, error: 'You are not allowed to adjust stock.' };
    const variant = db.prepare('SELECT stock_qty FROM variants WHERE id = ?').get(variantId);
    if (!variant) return { success: false, error: 'Item not found.' };

    // mode 'set' = physical count (set to quantity), otherwise add/remove delta
    const change = mode === 'set' ? round3(Number(quantity) - round3(variant.stock_qty)) : round3(delta);
    if (!Number.isFinite(change) || change === 0) return { success: false, error: 'Nothing to change.' };
    if (round3(variant.stock_qty) + change < 0) return { success: false, error: 'Stock cannot go below zero.' };

    try {
      const balance = db.transaction(() =>
        applyStockChange(db, { variantId, delta: change, reason: 'adjustment', reference: reason || 'Adjustment', notes: notes || null, userId })
      )();
      return { success: true, data: { balance } };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  registerHandler('pos:getStockHistory', (_, { productId, variantId, limit = 200 } = {}) => {
    const db = getDb();
    try {
      const where = variantId ? 'sm.variant_id = ?' : 'sm.product_id = ?';
      const rows = db.prepare(`
        SELECT sm.*, v.size, v.color, u.name AS user_name
        FROM stock_movements sm
        LEFT JOIN variants v ON v.id = sm.variant_id
        LEFT JOIN users u ON u.id = sm.user_id
        WHERE ${where}
        ORDER BY sm.id DESC
        LIMIT ?
      `).all(variantId || productId, limit);
      return { success: true, data: rows };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  registerHandler('pos:deleteProduct', async (_, productId) => {
    const db = getDb();
    try {
      // Soft delete
      db.prepare('UPDATE products SET active = 0 WHERE id = ?').run(productId);
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  // ─────────────────────────────────────────────
  // Ledger: Customer, Supplier, Cashflow, Installments
  // ─────────────────────────────────────────────

  registerHandler('pos:getCustomerSummary', (event, customerId) => {
    const db = getDb();
    try {
      const customer = db.prepare('SELECT id, name, phone, address, balance, created_at FROM customers WHERE id = ?').get(customerId);
      if (!customer) return { success: false, error: 'Customer not found' };

      const totalPurchases = db.prepare('SELECT IFNULL(SUM(total),0) as total FROM sales WHERE customer_id = ?').get(customerId).total;
      const totalPayments = db.prepare('SELECT IFNULL(SUM(amount),0) as total FROM khata_transactions WHERE customer_id = ?').get(customerId).total;
      const lastPayment = db.prepare('SELECT created_at FROM khata_transactions WHERE customer_id = ? ORDER BY created_at DESC LIMIT 1').get(customerId)?.created_at || null;

      return { success: true, data: { customer, totalPurchases, totalPayments, lastPayment } };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  registerHandler('pos:getLedgerOverview', (_, { start, end } = {}) => {
    const db = getDb();
    try {
      const totalReceivables = db.prepare('SELECT IFNULL(SUM(balance),0) as total FROM customers WHERE balance > 0').get().total;
      const totalPayables = db.prepare('SELECT IFNULL(SUM(balance),0) as total FROM suppliers WHERE balance > 0').get().total;
      // Cash/card register sales today + khata payments received today
      const salesInToday = db.prepare("SELECT IFNULL(SUM(total),0) as total FROM sales WHERE payment_method IN ('cash','card') AND status='completed' AND DATE(created_at, 'localtime')=DATE('now', 'localtime')").get().total;
      const paymentsInToday = db.prepare("SELECT IFNULL(SUM(amount),0) as total FROM khata_transactions WHERE DATE(created_at, 'localtime')=DATE('now', 'localtime')").get().total;
      const cashInToday = salesInToday + paymentsInToday;
      const cashOutToday = db.prepare("SELECT IFNULL(SUM(amount),0) as total FROM cash_flow_entries WHERE type='outgoing' AND DATE(created_at, 'localtime')=DATE('now', 'localtime')").get().total;
      return { success: true, data: { totalReceivables, totalPayables, cashInToday, cashOutToday } };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  registerHandler('pos:setCreditLimit', (_, { customerId, limitAmount, enabled }) => {
    const db = getDb();
    try {
      const exists = db.prepare('SELECT id FROM credit_limits WHERE customer_id = ?').get(customerId);
      if (exists) {
        db.prepare('UPDATE credit_limits SET limit_amount = ?, enabled = ? WHERE customer_id = ?').run(limitAmount, enabled ? 1 : 0, customerId);
      } else {
        db.prepare('INSERT INTO credit_limits (customer_id, limit_amount, enabled) VALUES (?, ?, ?)').run(customerId, limitAmount, enabled ? 1 : 0);
      }
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  registerHandler('pos:createInstallment', (_, payload) => {
    const db = getDb();
    try {
      const res = db.prepare('INSERT INTO installments (customer_id, total_amount, paid_amount, installments, frequency, next_due_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(payload.customerId, payload.totalAmount, 0, payload.installments, payload.frequency || 'monthly', payload.nextDueAt || null);
      return { success: true, data: { id: res.lastInsertRowid } };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  registerHandler('pos:getInstallments', (_, customerId) => {
    const db = getDb();
    try {
      const rows = db.prepare('SELECT * FROM installments WHERE customer_id = ? ORDER BY created_at DESC').all(customerId);
      return { success: true, data: rows };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  registerHandler('pos:createSupplier', (_, { name, contact, address }) => {
    const db = getDb();
    try {
      const res = db.prepare('INSERT INTO suppliers (name, contact, address, balance) VALUES (?, ?, ?, 0)').run(name, contact || '', address || '');
      return { success: true, data: { id: res.lastInsertRowid } };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  registerHandler('pos:getSupplierLedger', (_, supplierId) => {
    const db = getDb();
    try {
      const supplier = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(supplierId);
      const txs = db.prepare('SELECT * FROM supplier_transactions WHERE supplier_id = ? ORDER BY created_at DESC').all(supplierId);
      return { success: true, data: { supplier, transactions: txs } };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  registerHandler('pos:getAgingReport', () => {
    const db = getDb();
    try {
      // Aging buckets by days since last PAYMENT received (correct receivables aging).
      // Falls back to days since the customer account was created if they have never paid.
      // "Days since last sale" was the old (wrong) metric — a recent purchase doesn't mean
      // the debt is new; what matters is how long since money was last received.
      const rows = db.prepare(`
        SELECT
          c.id,
          c.name,
          c.balance,
          COALESCE(
            CAST(JULIANDAY('now') - JULIANDAY(MAX(kt.created_at)) AS INTEGER),
            CAST(JULIANDAY('now') - JULIANDAY(c.created_at) AS INTEGER),
            9999
          ) AS days_since_last_payment
        FROM customers c
        LEFT JOIN khata_transactions kt
          ON kt.customer_id = c.id
        WHERE c.balance > 0
        GROUP BY c.id
        ORDER BY days_since_last_payment DESC
      `).all();

      const buckets = { '0-30': [], '31-60': [], '61-90': [], '90+': [] };
      for (const r of rows) {
        const d = Math.floor(r.days_since_last_payment ?? 9999);
        if (d <= 30) buckets['0-30'].push({ ...r, days_since_last_sale: d });
        else if (d <= 60) buckets['31-60'].push({ ...r, days_since_last_sale: d });
        else if (d <= 90) buckets['61-90'].push({ ...r, days_since_last_sale: d });
        else buckets['90+'].push({ ...r, days_since_last_sale: d });
      }
      return { success: true, data: buckets };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  registerHandler('pos:generateCustomerStatement', (_, { customerId, start, end }) => {
    const db = getDb();
    try {
      const customer = db.prepare('SELECT id, name, phone, address, balance FROM customers WHERE id = ?').get(customerId);
      if (!customer) return { success: false, error: 'Customer not found' };

      const startDate = start || '2000-01-01';
      const endDate = end || db.prepare("SELECT DATE('now', 'localtime') AS d").get().d;
      const sales = db.prepare(`SELECT invoice_number AS reference, total AS amount, created_at, 'sale' AS type FROM sales WHERE customer_id = ? AND status != 'voided' AND DATE(created_at, 'localtime') BETWEEN ? AND ?`).all(customerId, startDate, endDate);
      const payments = db.prepare(`SELECT id AS reference, amount, created_at, 'payment' AS type FROM khata_transactions WHERE customer_id = ? AND DATE(created_at, 'localtime') BETWEEN ? AND ?`).all(customerId, startDate, endDate);

      const transactions = [...sales, ...payments].sort((a,b) => new Date(a.created_at) - new Date(b.created_at));

      return { success: true, data: { customer, transactions } };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  // ─────────────────────────────────────────────
  // NEW: Ledger Module — Full Supplier + BulkBuy + CashFlow
  // ─────────────────────────────────────────────

  registerHandler('pos:getSuppliers', () => {
    const db = getDb();
    try {
      const rows = db.prepare('SELECT * FROM suppliers ORDER BY name ASC').all();
      return { success: true, data: rows };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  registerHandler('pos:getRecentLedgerActivity', () => {
    const db = getDb();
    try {
      const rows = db.prepare(`
        SELECT
          id,
          notes AS reference,
          amount,
          CASE
            WHEN type = 'incoming' AND source = 'Cash Sale'    THEN 'cash_sale'
            WHEN type = 'incoming' AND source = 'Card Sale'    THEN 'card_sale'
            WHEN type = 'incoming' AND source = 'Khata Payment' THEN 'full_payment'
            WHEN type = 'outgoing' AND source = 'Supplier Payment' THEN 'supplier_payment'
            WHEN type = 'outgoing' AND source = 'Void Reversal'   THEN 'void'
            WHEN type = 'outgoing' THEN 'expense'
            ELSE 'cash_sale'
          END AS type,
          source AS customer_name,
          created_at
        FROM cash_flow_entries cfe
        WHERE source != 'Void Reversal'
          AND NOT EXISTS (
            SELECT 1 FROM sales s WHERE s.invoice_number = cfe.notes AND s.status = 'voided'
          )
        ORDER BY created_at DESC
        LIMIT 20
      `).all();
      return { success: true, data: rows };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  registerHandler('pos:getInventoryValue', () => {
    const db = getDb();
    try {
      const r = db.prepare(`
        SELECT
          COALESCE(SUM(CASE WHEN v.stock_qty > 0 THEN v.cost_price * v.stock_qty END), 0) AS costValue,
          COALESCE(SUM(CASE WHEN v.stock_qty > 0 THEN v.sale_price * v.stock_qty END), 0) AS retailValue,
          COALESCE(SUM(CASE WHEN v.stock_qty > 0 THEN v.stock_qty END), 0)                 AS totalItems,
          COUNT(DISTINCT p.id)                                                             AS totalProducts,
          COUNT(v.id)                                                                      AS totalVariants,
          COUNT(CASE WHEN v.stock_qty > 0 AND v.cost_price <= 0 THEN 1 END)                AS missingCost
        FROM variants v
        JOIN products p ON p.id = v.product_id
        WHERE p.active = 1
      `).get();

      const costValue = Math.round(r.costValue);
      const retailValue = Math.round(r.retailValue);
      return {
        success: true,
        data: {
          totalValue: costValue,
          costValue,
          retailValue,
          potentialProfit: retailValue - costValue,
          totalItems: round3(r.totalItems),
          totalProducts: r.totalProducts,
          totalVariants: r.totalVariants,
          missingCost: r.missingCost,
          totalValueRupees: (costValue / 100).toFixed(2),
        }
      };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  registerHandler('pos:getSupplierAging', () => {
    const db = getDb();
    try {
      const suppliers = db.prepare(`
        SELECT
          s.id,
          s.name,
          s.payment_terms_days,
          s.last_payment_date,
          s.balance as outstandingBalance,
          CAST(julianday('now') - julianday(COALESCE(s.last_payment_date, s.created_at)) AS INTEGER) as daysSincePayment
        FROM suppliers s
        WHERE s.balance > 0
        ORDER BY daysSincePayment DESC
      `).all();

      // Group by aging bucket
      const buckets = { '0-30': [], '31-60': [], '61-90': [], '90+': [] };
      suppliers.forEach(supplier => {
        const daysOverdue = Math.max(0, supplier.daysSincePayment - (supplier.payment_terms_days || 30));
        let bucket;
        if (daysOverdue <= 30) bucket = '0-30';
        else if (daysOverdue <= 60) bucket = '31-60';
        else if (daysOverdue <= 90) bucket = '61-90';
        else bucket = '90+';
        buckets[bucket].push(supplier);
      });

      return { success: true, data: buckets };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  registerHandler('pos:recordBulkPurchase', (_, { supplierId, items, notes, cashierId, paymentType, paidAmount } = {}) => {
    const db = getDb();
    if (!db.prepare('SELECT 1 FROM suppliers WHERE id = ?').get(supplierId)) return { success: false, error: 'Select a supplier.' };
    if (!Array.isArray(items) || items.length === 0) return { success: false, error: 'Add at least one item.' };
    if (!['spot', 'partial', 'full'].includes(paymentType)) return { success: false, error: 'Choose how this purchase is paid.' };
    const findVariant = db.prepare('SELECT 1 FROM variants WHERE id = ?');
    let totalAmount = 0;
    for (const item of items) {
      const qty = round3(item?.quantity);
      const cost = Number(item?.costPrice);
      if (!findVariant.get(item?.variantId)) return { success: false, error: 'An item in this purchase no longer exists.' };
      if (!(qty > 0)) return { success: false, error: 'Every item needs a quantity above zero.' };
      if (!Number.isInteger(cost) || cost < 0) return { success: false, error: 'Every item needs a valid cost price.' };
      totalAmount += Math.round(qty * cost);
    }
    if (paymentType === 'partial' && !(Number.isInteger(paidAmount) && paidAmount >= 0 && paidAmount <= totalAmount)) {
      return { success: false, error: 'Amount paid now must be between zero and the purchase total.' };
    }
    const tx = db.transaction(() => {
      // Determine actual amounts based on payment type
      // 'spot': paid full amount now → net balance increase = 0
      // 'partial': paid some now → net balance increase = totalAmount - paidAmount
      // 'full' (credit): paid nothing now → net balance increase = totalAmount
      const effectivePaid = paymentType === 'spot' ? totalAmount :
                            (paymentType === 'partial' ? (paidAmount || 0) : 0);
      const netBalanceIncrease = totalAmount - effectivePaid;
      const payStatus = paymentType === 'spot' ? 'paid' :
                        (paymentType === 'partial' && effectivePaid > 0 ? 'partial' : 'pending');

      // 1. Create the purchases record
      const purchaseId = db.prepare(
        'INSERT INTO purchases (supplier_id, total_amount, notes, cashier_id, payment_status) VALUES (?, ?, ?, ?, ?)'
      ).run(supplierId, totalAmount, notes || null, cashierId || null, payStatus).lastInsertRowid;

      // 2. Update stock (audited) and weighted-average cost for each variant
      for (const item of items) {
        const qty = round3(item.quantity);
        if (!(qty > 0)) continue;
        const v = db.prepare('SELECT stock_qty, cost_price FROM variants WHERE id = ?').get(item.variantId);
        if (!v) continue;
        const onHand = Math.max(0, round3(v.stock_qty));
        const newCost = Math.round(Number(item.costPrice) || 0);
        const avgCost = onHand > 0 && v.cost_price > 0
          ? Math.round((onHand * v.cost_price + qty * newCost) / (onHand + qty))
          : newCost;
        db.prepare('UPDATE variants SET cost_price = ? WHERE id = ?').run(avgCost, item.variantId);
        applyStockChange(db, { variantId: item.variantId, delta: qty, reason: 'purchase', reference: `Purchase #${purchaseId}`, userId: cashierId });
      }

      // 3. Record purchase transaction
      db.prepare('INSERT INTO supplier_transactions (supplier_id, purchase_id, type, amount, details) VALUES (?, ?, ?, ?, ?)')
        .run(supplierId, purchaseId, 'purchase', totalAmount, notes || `Bulk purchase: ${items.length} items`);

      // 4. Update supplier balance by the net amount owed (may be 0 for spot payment)
      db.prepare('UPDATE suppliers SET balance = balance + ? WHERE id = ?')
        .run(netBalanceIncrease, supplierId);

      // 5. If payment was made upfront, record it in one atomic step
      if (effectivePaid > 0) {
        db.prepare('INSERT INTO supplier_transactions (supplier_id, purchase_id, type, amount, details) VALUES (?, ?, ?, ?, ?)')
          .run(supplierId, purchaseId, 'payment', effectivePaid, `Upfront payment for purchase (${paymentType})`);
        db.prepare("INSERT INTO cash_flow_entries (type, amount, source, notes) VALUES ('outgoing', ?, 'Supplier Payment', ?)")
          .run(effectivePaid, `Payment to supplier #${supplierId} for bulk purchase`);
        db.prepare("UPDATE suppliers SET last_payment_date = datetime('now') WHERE id = ?").run(supplierId);
      }

      // 6. Audit log
      db.prepare('INSERT INTO audit_logs (user_id, action, context) VALUES (?, ?, ?)')
        .run(cashierId || null, 'bulk_purchase', JSON.stringify({ supplierId, totalAmount, itemCount: items.length, paymentType, effectivePaid }));
    });

    try {
      tx();
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  registerHandler('pos:getBulkPurchaseHistory', (_, { limit = 30, supplierId } = {}) => {
    const db = getDb();
    try {
      const whereClauses = [];
      const params = [];
      if (supplierId) { whereClauses.push('p.supplier_id = ?'); params.push(supplierId); }
      const where = whereClauses.length ? 'WHERE ' + whereClauses.join(' AND ') : '';
      params.push(limit);

      const rows = db.prepare(`
        SELECT
          p.id,
          p.total_amount,
          p.notes,
          p.payment_status,
          p.created_at,
          s.name AS supplier_name,
          COALESCE(SUM(CASE WHEN st.type = 'payment' THEN st.amount ELSE 0 END), 0) AS paid_amount
        FROM purchases p
        LEFT JOIN suppliers s ON p.supplier_id = s.id
        LEFT JOIN supplier_transactions st ON st.purchase_id = p.id
        ${where}
        GROUP BY p.id
        ORDER BY p.created_at DESC
        LIMIT ?
      `).all(...params);
      return { success: true, data: rows };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  // Record a payment made to a supplier (creates actual cash outflow)
  registerHandler('pos:recordSupplierPayment', (_, { supplierId, amount, paymentMethod, notes, details, cashierId } = {}) => {
    const db = getDb();
    notes = notes || details;
    if (!isAmount(amount)) return { success: false, error: 'Enter an amount greater than zero.' };
    const supplier = db.prepare('SELECT balance FROM suppliers WHERE id = ?').get(supplierId);
    if (!supplier) return { success: false, error: 'Supplier not found.' };
    if (amount > supplier.balance) return { success: false, error: 'Payment is more than the amount owed to this supplier.' };

    try {
      const tx = db.transaction(() => {
        // 1. Decrease supplier balance (guarded against negative)
        db.prepare("UPDATE suppliers SET balance = CASE WHEN balance >= ? THEN balance - ? ELSE 0 END, last_payment_date = datetime('now') WHERE id = ?")
          .run(amount, amount, supplierId);

        // 2. Record supplier transaction as payment
        db.prepare('INSERT INTO supplier_transactions (supplier_id, type, amount, details) VALUES (?, ?, ?, ?)')
          .run(supplierId, 'payment', amount, notes || 'Supplier payment');

        // 3. Record ACTUAL cash outflow
        db.prepare("INSERT INTO cash_flow_entries (type, amount, source, notes) VALUES ('outgoing', ?, 'Supplier Payment', ?)")
          .run(amount, `Payment to supplier #${supplierId}: ${notes || ''}`);

        // 4. Audit log
        db.prepare('INSERT INTO audit_logs (user_id, action, context) VALUES (?, ?, ?)')
          .run(cashierId || null, 'supplier_payment', JSON.stringify({ supplierId, amount, paymentMethod }));
      });

      tx();
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  registerHandler('pos:getSupplierHistory', (_, supplierId) => {
    const db = getDb();
    try {
      const rows = db.prepare(`
        SELECT * FROM supplier_transactions
        WHERE supplier_id = ?
        ORDER BY created_at DESC
        LIMIT 50
      `).all(supplierId);
      return { success: true, data: rows };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  // ============ NEW HANDLERS FOR LEDGER REFACTOR ============

  // Get detailed receivables by customer
  registerHandler('pos:getReceivablesDetail', (_, { start, end } = {}) => {
    const db = getDb();
    try {
      const receivables = db.prepare(`
        SELECT
          c.id,
          c.name,
          c.phone,
          c.balance,
          COUNT(DISTINCT s.id) as transaction_count,
          MAX(s.created_at) as last_transaction
        FROM customers c
        LEFT JOIN sales s ON c.id = s.customer_id AND s.status = 'completed'
        WHERE c.balance > 0
        GROUP BY c.id
        ORDER BY c.balance DESC
      `).all();

      return { success: true, data: receivables };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  // Get detailed payables by supplier
  registerHandler('pos:getPayablesDetail', (_, { start, end } = {}) => {
    const db = getDb();
    try {
      const payables = db.prepare(`
        SELECT
          s.id,
          s.name,
          s.contact AS phone,
          COALESCE(s.balance, 0) as balance,
          0 as purchase_count,
          NULL as last_purchase
        FROM suppliers s
        WHERE COALESCE(s.balance, 0) > 0
        ORDER BY s.balance DESC
      `).all();

      return { success: true, data: payables };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  // Record a partial payment sale (payment split between cash/card/credit)
  registerHandler('pos:recordPartialSale', (_, {
    cart, cashAmount, cardAmount, creditAmount, customerId,
    taxRate, discount, totalAmount, cashierId
  } = {}) => {
    const db = getDb();
    const amounts = [cashAmount, cardAmount, creditAmount].map(a => Number(a || 0));
    if (amounts.some(a => !Number.isInteger(a) || a < 0)) return { success: false, error: 'Payment amounts must be whole, non-negative amounts.' };
    [cashAmount, cardAmount, creditAmount] = amounts;

    const priced = priceSale(db, cart, { discount, taxRate });
    if (priced.error) return { success: false, error: priced.error };
    const stale = checkClientTotal(priced, totalAmount);
    if (stale) return { success: false, error: stale };
    if (cashAmount + cardAmount + creditAmount !== priced.total) {
      return { success: false, error: 'Cash, card and credit must add up to the total.' };
    }
    if (creditAmount > 0 && !(customerId && db.prepare('SELECT 1 FROM customers WHERE id = ?').get(customerId))) {
      return { success: false, error: 'Select a customer for the credit portion.' };
    }

    const blocked = checkSaleAllowed(db, { cashierId, discount: priced.discount, usesCredit: creditAmount > 0, split: true, taxRate: priced.taxRate });
    if (blocked) return { success: false, error: blocked };

    try {
      const tx = db.transaction(() => {
        const invoiceNum = nextInvoiceNumber(db);
        const shiftId = getOpenShiftId(db, cashierId);
        const { subtotal, taxAmount, taxRate: rate, discount: disc, total: finalTotal } = priced;

        // payment_method must satisfy the CHECK constraint; mixed payments are recorded as 'cash'
        let paymentMethod = 'cash';
        if (cardAmount > 0 && cashAmount === 0 && creditAmount === 0) paymentMethod = 'card';
        else if (creditAmount > 0 && cashAmount === 0 && cardAmount === 0) paymentMethod = 'khata';

        // subtotal is stored pre-discount, same as pos:submitSale (reports subtract discount separately)
        const result = db.prepare(`
          INSERT INTO sales (
            invoice_number, cashier_id, customer_id,
            subtotal, tax_amount, tax_rate, discount,
            total, payment_method, amount_tendered, change_given, status, shift_id, notes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'completed', ?, ?)
        `).run(
          invoiceNum, cashierId, customerId || null,
          subtotal, taxAmount, rate, disc,
          finalTotal, paymentMethod, cashAmount + cardAmount, shiftId,
          `Split payment - cash ${cashAmount}, card ${cardAmount}, credit ${creditAmount}`
        );

        const saleId = result.lastInsertRowid;
        insertSaleItems(db, saleId, invoiceNum, priced.lines, cashierId, rate);

        const cashFlowStmt = db.prepare(`
          INSERT INTO cash_flow_entries (type, amount, source, notes, created_at)
          VALUES ('incoming', ?, ?, ?, datetime('now'))
        `);
        if (cashAmount > 0) cashFlowStmt.run(cashAmount, 'Cash Sale', invoiceNum);
        if (cardAmount > 0) cashFlowStmt.run(cardAmount, 'Card Sale', invoiceNum);

        if (creditAmount > 0 && customerId) {
          db.prepare('UPDATE customers SET balance = balance + ? WHERE id = ?').run(creditAmount, customerId);
        }

        return { saleId, invoiceNumber: invoiceNum };
      });

      const result = tx();
      return { success: true, data: result };
    } catch (e) {
      console.error('[POS] Error recording partial sale:', e);
      return { success: false, error: e.message };
    }
  });

  // CRITICAL MISSING HANDLERS

  // Record expense
  registerHandler('pos:recordExpense', (_, { amount, source, notes, cashierId } = {}) => {
    const db = getDb();
    if (!isAmount(amount)) return { success: false, error: 'Enter an amount greater than zero.' };
    try {
      db.transaction(() => {
        db.prepare("INSERT INTO cash_flow_entries (type, amount, source, notes, created_at) VALUES ('outgoing', ?, ?, ?, datetime('now'))")
          .run(amount, String(source || 'General').slice(0, 100), String(notes || '').slice(0, 500));
        db.prepare('INSERT INTO audit_logs (user_id, action, context) VALUES (?, ?, ?)')
          .run(cashierId || null, 'expense:recorded', JSON.stringify({ amount, source }));
      })();
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  // Get cash flow entries (expenses)
  registerHandler('pos:getCashFlowEntries', (_, { start, end } = {}) => {
    const db = getDb();
    try {
      let query = `SELECT id, type, amount, source, notes, created_at FROM cash_flow_entries WHERE type = 'outgoing' AND source NOT IN ('Supplier Purchase', 'Void Reversal', 'Cash Refund', 'Card Refund')`;
      const params = [];

      if (start && end) {
        query += ` AND DATE(created_at, 'localtime') BETWEEN DATE(?) AND DATE(?)`;
        params.push(start, end);
      }

      query += ` ORDER BY created_at DESC`;

      return { success: true, data: db.prepare(query).all(...params) };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  // Get cash flow summary
  registerHandler('pos:getCashFlowSummary', (_, { start, end } = {}) => {
    const db = getDb();
    try {
      let incomingQuery = `SELECT COALESCE(SUM(amount), 0) as total FROM cash_flow_entries WHERE type = 'incoming'`;
      let outgoingQuery = `SELECT COALESCE(SUM(amount), 0) as total FROM cash_flow_entries WHERE type = 'outgoing' AND source NOT IN ('Supplier Purchase', 'Void Reversal', 'Cash Refund', 'Card Refund')`;
      const params = [];

      if (start && end) {
        incomingQuery += ` AND DATE(created_at, 'localtime') BETWEEN DATE(?) AND DATE(?)`;
        outgoingQuery += ` AND DATE(created_at, 'localtime') BETWEEN DATE(?) AND DATE(?)`;
        params.push(start, end);
      }

      let reversalQuery = `SELECT COALESCE(SUM(amount), 0) as total FROM cash_flow_entries WHERE type = 'outgoing' AND source IN ('Void Reversal', 'Cash Refund', 'Card Refund')`;
      if (start && end) reversalQuery += ` AND DATE(created_at, 'localtime') BETWEEN DATE(?) AND DATE(?)`;
      const incoming = (db.prepare(incomingQuery).get(...params).total || 0) - (db.prepare(reversalQuery).get(...params).total || 0);
      const outgoing = db.prepare(outgoingQuery).get(...params).total || 0;

      return { success: true, data: { incoming, outgoing } };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  // Get ledger overview with filtered dates
  registerHandler('pos:getLedgerOverviewFiltered', (_, { start, end } = {}) => {
    const db = getDb();
    try {
      // Total receivables
      const totalReceivables = db.prepare(`SELECT COALESCE(SUM(balance), 0) as total FROM customers WHERE balance > 0`).get().total || 0;

      // Total payables
      const totalPayables = db.prepare(`SELECT COALESCE(SUM(balance), 0) as total FROM suppliers WHERE balance > 0`).get().total || 0;

      // Cash in = gross incoming minus void reversals (gives net actual cash received)
      let cashInQuery = `SELECT COALESCE(SUM(amount), 0) as total FROM cash_flow_entries WHERE type = 'incoming'`;
      let voidQuery = `SELECT COALESCE(SUM(amount), 0) as total FROM cash_flow_entries WHERE type = 'outgoing' AND source IN ('Void Reversal', 'Cash Refund', 'Card Refund')`;
      let cashInParams = [];
      if (start && end) {
        cashInQuery += ` AND DATE(created_at, 'localtime') BETWEEN DATE(?) AND DATE(?)`;
        voidQuery += ` AND DATE(created_at, 'localtime') BETWEEN DATE(?) AND DATE(?)`;
        cashInParams = [start, end];
      }
      const grossCashIn = db.prepare(cashInQuery).get(...cashInParams).total || 0;
      const voidReversals = db.prepare(voidQuery).get(...cashInParams).total || 0;
      const cashIn = grossCashIn - voidReversals;

      // Cash out (only outgoing expenses, not supplier purchases or void reversals)
      let cashOutQuery = `SELECT COALESCE(SUM(amount), 0) as total FROM cash_flow_entries WHERE type = 'outgoing' AND source NOT IN ('Supplier Purchase', 'Void Reversal', 'Cash Refund', 'Card Refund')`;
      let cashOutParams = [];
      if (start && end) {
        cashOutQuery += ` AND DATE(created_at, 'localtime') BETWEEN DATE(?) AND DATE(?)`;
        cashOutParams = [start, end];
      }
      const cashOut = db.prepare(cashOutQuery).get(...cashOutParams).total || 0;

      const netCashFlow = cashIn - cashOut;
      const netReceivables = totalReceivables - totalPayables;

      return { success: true, data: { totalReceivables, totalPayables, cashIn, cashOut, netCashFlow, netReceivables } };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  // ── Product Catalog Export ──────────────────────────────────────────────────
  registerHandler('pos:exportCatalog', async () => {
    const db = getDb();
    try {
      const { filePath, canceled } = await dialog.showSaveDialog({
        title: 'Export Product Catalog',
        defaultPath: path.join(app.getPath('downloads'), 'batsos-catalog.json'),
        filters: [{ name: 'BATSOS Catalog', extensions: ['json'] }],
      });
      if (canceled || !filePath) return { success: false, canceled: true };

      const rows = db.prepare(`
        SELECT p.id as pid, p.name, p.sku, p.category, p.tax_rate, p.variant_schema, p.unit, p.allow_decimal, p.reorder_level,
               v.size, v.color, v.barcode, v.cost_price, v.sale_price, v.stock_qty
        FROM products p
        JOIN variants v ON p.id = v.product_id
        WHERE p.active = 1
        ORDER BY p.name ASC
      `).all();

      const productMap = new Map();
      rows.forEach(r => {
        if (!productMap.has(r.pid)) {
          productMap.set(r.pid, {
            name: r.name,
            sku: r.sku,
            category: r.category,
            tax_rate: r.tax_rate,
            unit: r.unit || 'pcs',
            allow_decimal: !!r.allow_decimal,
            reorder_level: r.reorder_level ?? 5,
            variant_schema: r.variant_schema ? JSON.parse(r.variant_schema) : null,
            variants: [],
          });
        }
        productMap.get(r.pid).variants.push({
          size: r.size,
          color: r.color,
          barcode: r.barcode,
          cost_price: r.cost_price,
          sale_price: r.sale_price,
          stock_qty: r.stock_qty,
        });
      });

      const catalog = { version: 1, exportedAt: new Date().toISOString(), products: [...productMap.values()] };
      fs.writeFileSync(filePath, JSON.stringify(catalog, null, 2), 'utf8');
      return { success: true, count: productMap.size, filePath };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  // ── Product Catalog Import ──────────────────────────────────────────────────
  registerHandler('pos:importCatalog', async () => {
    const db = getDb();
    try {
      const { filePaths, canceled } = await dialog.showOpenDialog({
        title: 'Import Product Catalog',
        filters: [{ name: 'BATSOS Catalog', extensions: ['json'] }],
        properties: ['openFile'],
      });
      if (canceled || !filePaths.length) return { success: false, canceled: true };

      const raw = fs.readFileSync(filePaths[0], 'utf8');
      const catalog = JSON.parse(raw);
      if (!catalog.products || !Array.isArray(catalog.products)) {
        return { success: false, error: 'Invalid catalog file format.' };
      }

      let imported = 0;
      let skipped = 0;

      const insertProduct = db.prepare(
        'INSERT INTO products (name, sku, category, tax_rate, variant_schema, unit, allow_decimal, reorder_level, active) VALUES (?, ?, ?, 0, ?, ?, ?, ?, 1)'
      );
      const insertVariant = db.prepare(
        'INSERT INTO variants (product_id, size, color, barcode, cost_price, sale_price, stock_qty) VALUES (?, ?, ?, ?, ?, ?, 0)'
      );
      const findProduct = db.prepare('SELECT id FROM products WHERE name = ? AND category = ? AND active = 1 LIMIT 1');
      const skuTaken = db.prepare('SELECT 1 FROM products WHERE sku = ?');
      const barcodeTaken = db.prepare('SELECT 1 FROM variants WHERE barcode = ?');

      const doImport = db.transaction(() => {
        for (const p of catalog.products) {
          if (!p || !p.name) { skipped++; continue; }
          const existing = findProduct.get(p.name, p.category || '');
          if (existing) { skipped++; continue; }
          const sku = p.sku && !skuTaken.get(p.sku) ? p.sku : null;
          const { lastInsertRowid } = insertProduct.run(
            p.name,
            sku,
            p.category || '',
            p.variant_schema ? JSON.stringify(p.variant_schema) : null,
            p.unit || 'pcs',
            p.allow_decimal ? 1 : 0,
            p.reorder_level ?? 5,
          );
          for (const v of (p.variants || [])) {
            const barcode = v.barcode && !barcodeTaken.get(v.barcode) ? v.barcode : null;
            const res = insertVariant.run(lastInsertRowid, v.size || 'Default', v.color || 'Default', barcode, v.cost_price ?? 0, v.sale_price ?? 0);
            if (Number(v.stock_qty) > 0) {
              applyStockChange(db, { variantId: res.lastInsertRowid, delta: Number(v.stock_qty), reason: 'import', reference: 'Catalog import' });
            }
          }
          imported++;
        }
      });
      doImport();

      return { success: true, imported, skipped };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });
}

module.exports = { registerPosHandlers };
