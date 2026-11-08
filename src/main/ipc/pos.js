const { ipcMain, dialog, app } = require('electron');
const { getDb } = require('../database');
const fs = require('fs');
const path = require('path');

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
          stock: row.stock_qty
        });
      });

      return { success: true, data: catalog };
    } catch (error) {
      return { success: false, error: error.message };
    }
  });

  registerHandler('pos:submitSale', (event, { cart, subtotal, taxAmount, taxRate, discount, total, paymentMethod, amountTendered, changeGiven, cashierId, customerId }) => {
    const db = getDb();

    // Validate required fields
    if (!cart || cart.length === 0) {
      return { success: false, error: 'Cart is empty.' };
    }
    if (!['cash', 'card', 'khata'].includes(paymentMethod)) {
      return { success: false, error: `Invalid payment method: ${paymentMethod}` };
    }

    // Ensure fbr_sequence row exists (guard for first-run edge cases)
    const seqRow = db.prepare('SELECT id FROM fbr_sequence WHERE id = 1').get();
    if (!seqRow) {
      db.prepare('INSERT INTO fbr_sequence (id, last_number) VALUES (1, 0)').run();
    }

    // Resolve cashier: must be a real user in the DB
    let resolvedCashierId = cashierId;
    if (!resolvedCashierId) {
      const fallback = db.prepare('SELECT id FROM users WHERE active = 1 ORDER BY id ASC LIMIT 1').get();
      resolvedCashierId = fallback ? fallback.id : 1;
    }

    const submitTransaction = db.transaction(() => {
      // 1. Increment FBR sequence and get invoice number
      db.prepare('UPDATE fbr_sequence SET last_number = last_number + 1 WHERE id = 1').run();
      const seqNum = db.prepare('SELECT last_number FROM fbr_sequence WHERE id = 1').get().last_number;
      const invoiceNumber = `FBR-${String(seqNum).padStart(6, '0')}`;

      // 2. Insert the Sale record
      const saleResult = db.prepare(`
        INSERT INTO sales 
        (invoice_number, cashier_id, customer_id, subtotal, tax_amount, tax_rate, discount, total, payment_method, amount_tendered, change_given, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed')
      `).run(
        invoiceNumber,
        resolvedCashierId,
        customerId || null,
        subtotal        || 0,
        taxAmount       || 0,
        taxRate         ?? 17,
        discount        || 0,
        total,
        paymentMethod,
        amountTendered ?? total,
        changeGiven    ?? 0
      );

      // 2b. Add to Customer Balance if Khata
      if (paymentMethod === 'khata' && customerId) {
        db.prepare('UPDATE customers SET balance = balance + ? WHERE id = ?').run(total, customerId);
      }

      // 2c. Record actual cash flow for cash/card sales
      if (paymentMethod === 'cash') {
        db.prepare("INSERT INTO cash_flow_entries (type, amount, source, notes) VALUES ('incoming', ?, 'Cash Sale', ?)").run(total, invoiceNumber);
      } else if (paymentMethod === 'card') {
        db.prepare("INSERT INTO cash_flow_entries (type, amount, source, notes) VALUES ('incoming', ?, 'Card Sale', ?)").run(total, invoiceNumber);
      }

      const saleId = saleResult.lastInsertRowid;

      // 3. Insert each line item and deduct stock
      const insertItem  = db.prepare(`
        INSERT INTO sale_items 
        (sale_id, product_id, variant_id, product_name, variant_desc, quantity, unit_price, cost_price, tax_rate, line_total)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const updateStock = db.prepare(
        'UPDATE variants SET stock_qty = CASE WHEN stock_qty >= ? THEN stock_qty - ? ELSE 0 END WHERE id = ?'
      );

      for (const item of cart) {
        insertItem.run(
          saleId,
          item.product_id,
          item.variant_id,
          item.product_name,
          item.variant_desc || '',
          item.quantity,
          item.price,
          item.cost_price  || 0,
          item.tax_rate    ?? 17,
          item.price * item.quantity
        );
        updateStock.run(item.quantity, item.quantity, item.variant_id);
      }

      return { saleId, invoiceNumber };
    });

    try {
      const result = submitTransaction();

      // Log SALE activity
      try {
        const storeName = db.prepare('SELECT name FROM store_settings LIMIT 1').get()?.name || 'Unknown';
        db.prepare(
          'INSERT INTO activity_logs (licenseKey, storeName, action, timestamp, details) VALUES (?, ?, ?, ?, ?)'
        ).run(
          'local',
          storeName,
          'SALE',
          new Date().toISOString(),
          JSON.stringify({ invoiceNumber: result.invoiceNumber, total, paymentMethod })
        );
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

  registerHandler('pos:saveProduct', async (_, { product, variants }) => {
    const db = getDb();
    const saveTransaction = db.transaction(() => {
      let productId = product.id;

      // 1. Save/Update Product
      const variantSchema = product.variant_schema ? JSON.stringify(product.variant_schema) : JSON.stringify({ dimensions: ['color', 'size'], hasVariants: true });

      if (productId) {
        db.prepare(`
          UPDATE products
          SET name = ?, name_urdu = ?, sku = ?, category = ?, tax_rate = ?, variant_schema = ?
          WHERE id = ?
        `).run(product.name, product.name_urdu || '', product.sku, product.category, product.tax_rate, variantSchema, productId);
      } else {
        const result = db.prepare(`
          INSERT INTO products (name, name_urdu, sku, category, tax_rate, variant_schema, active)
          VALUES (?, ?, ?, ?, ?, ?, 1)
        `).run(product.name, product.name_urdu || '', product.sku, product.category, product.tax_rate, variantSchema);
        productId = result.lastInsertRowid;
      }

      // 2. Manage Variants
      // Use "Sync" strategy instead of "Delete All" to avoid Foreign Key errors
      const existingVariants = db.prepare('SELECT id FROM variants WHERE product_id = ?').all(productId);
      const existingIds = existingVariants.map(v => v.id);
      const incomingIds = variants.map(v => v.id).filter(id => id);

      // A. Delete variants that are no longer in the list (only if they are NOT referenced in sales)
      for (const oldId of existingIds) {
        if (!incomingIds.includes(oldId)) {
          // Check if this variant has sales. If yes, we can't delete it (Foreign Key)
          const usage = db.prepare('SELECT COUNT(*) as count FROM sale_items WHERE variant_id = ?').get(oldId);
          if (usage.count === 0) {
            db.prepare('DELETE FROM variants WHERE id = ?').run(oldId);
          } else {
            // Variant has sales: we shouldn't delete it, maybe mark it as inactive? 
            // For now, we'll keep it but it won't be updated by the form.
          }
        }
      }

      // B. Insert or Update variants
      const insertVariant = db.prepare(`
        INSERT INTO variants (product_id, size, color, barcode, cost_price, sale_price, stock_qty)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      
      const updateVariant = db.prepare(`
        UPDATE variants 
        SET size = ?, color = ?, barcode = ?, cost_price = ?, sale_price = ?, stock_qty = ?
        WHERE id = ?
      `);

      for (const v of variants) {
        if (v.id) {
          updateVariant.run(v.size, v.color, v.barcode, v.cost_price || 0, v.sale_price, v.stock_qty || 0, v.id);
        } else {
          insertVariant.run(productId, v.size, v.color, v.barcode, v.cost_price || 0, v.sale_price, v.stock_qty || 0);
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

  registerHandler('pos:createLedgerTransaction', (event, payload) => {
    const db = getDb();
    const { customerId, supplierId, saleId, paymentId, type, reference, amount, details, cashierId } = payload;

    const tx = db.transaction(() => {
      // 1. Insert ledger transaction
      const res = db.prepare(`INSERT INTO ledger_transactions (customer_id, supplier_id, sale_id, payment_id, type, reference, amount, balance_after, details) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(customerId || null, supplierId || null, saleId || null, paymentId || null, type, reference || null, amount, null, details || null);

      const ledgerId = res.lastInsertRowid;

      // 2. Update customer/supplier balance depending on type
      if (customerId) {
        // credit_sale increases customer balance, payment decreases it
        if (type === 'credit_sale' || type === 'supplier_charge') {
          db.prepare('UPDATE customers SET balance = balance + ? WHERE id = ?').run(amount, customerId);
        } else if (type === 'partial_payment' || type === 'full_payment' || type === 'advance_deposit' || type === 'installment_payment') {
          db.prepare('UPDATE customers SET balance = balance - ? WHERE id = ?').run(amount, customerId);
        } else if (type === 'refund' || type === 'return' || type === 'adjustment') {
          db.prepare('UPDATE customers SET balance = balance - ? WHERE id = ?').run(amount, customerId);
        }
        const bal = db.prepare('SELECT balance FROM customers WHERE id = ?').get(customerId).balance;
        db.prepare('UPDATE ledger_transactions SET balance_after = ? WHERE id = ?').run(bal, ledgerId);
      }

      if (supplierId) {
        // supplier purchases increase supplier balance, payments decrease
        if (type === 'supplier_purchase') {
          db.prepare('UPDATE suppliers SET balance = balance + ? WHERE id = ?').run(amount, supplierId);
        } else if (type === 'supplier_payment') {
          db.prepare('UPDATE suppliers SET balance = CASE WHEN balance >= ? THEN balance - ? ELSE 0 END WHERE id = ?').run(amount, amount, supplierId);
        }
      }

      // 3. Insert a payment row for payment-type transactions to keep unified payments table
      if (type === 'partial_payment' || type === 'full_payment' || type === 'advance_deposit' || type === 'supplier_payment' || type === 'installment_payment') {
        db.prepare('INSERT INTO payments (customer_id, supplier_id, amount, method, cashier_id, notes) VALUES (?, ?, ?, ?, ?, ?)')
          .run(customerId || null, supplierId || null, amount, payload.method || 'cash', cashierId || null, details || null);
      }

      // 4. Audit log
      db.prepare('INSERT INTO audit_logs (user_id, action, context) VALUES (?, ?, ?)').run(cashierId || null, 'ledger:created', JSON.stringify({ ledgerId, type, amount, reference }));

      return { ledgerId };
    });

    try {
      const result = tx();
      return { success: true, data: result };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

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
      const salesInToday = db.prepare("SELECT IFNULL(SUM(total),0) as total FROM sales WHERE payment_method IN ('cash','card') AND status='completed' AND DATE(created_at)=DATE('now')").get().total;
      const paymentsInToday = db.prepare("SELECT IFNULL(SUM(amount),0) as total FROM khata_transactions WHERE DATE(created_at)=DATE('now')").get().total;
      const cashInToday = salesInToday + paymentsInToday;
      const cashOutToday = db.prepare("SELECT IFNULL(SUM(amount),0) as total FROM cash_flow_entries WHERE type='outgoing' AND DATE(created_at)=DATE('now')").get().total;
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
      const endDate = end || new Date().toISOString().split('T')[0];
      const sales = db.prepare('SELECT invoice_number as reference, total as amount, created_at, "sale" as type FROM sales WHERE customer_id = ? AND status != \'voided\' AND DATE(created_at) BETWEEN ? AND ?').all(customerId, startDate, endDate);
      const payments = db.prepare('SELECT id as reference, amount, created_at, "payment" as type FROM khata_transactions WHERE customer_id = ? AND DATE(created_at) BETWEEN ? AND ?').all(customerId, startDate, endDate);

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
      const result = db.prepare(`
        SELECT
          COALESCE(SUM(CAST(cost_price AS INTEGER) * stock_qty), 0) as totalValuePaisa,
          COUNT(DISTINCT product_id) as totalProducts,
          COALESCE(SUM(stock_qty), 0) as totalItems
        FROM variants
        WHERE cost_price > 0 AND stock_qty > 0
      `).get();

      const totalValueRupees = result.totalValuePaisa / 100;

      return {
        success: true,
        data: {
          totalValue: result.totalValuePaisa,
          totalProducts: result.totalProducts,
          totalItems: result.totalItems,
          totalValueRupees: totalValueRupees.toFixed(2)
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

  registerHandler('pos:recordBulkPurchase', (_, { supplierId, items, totalAmount, notes, cashierId, paymentType, paidAmount, paymentMethod }) => {
    const db = getDb();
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

      // 2. Update stock and cost_price for each variant
      for (const item of items) {
        db.prepare('UPDATE variants SET stock_qty = stock_qty + ?, cost_price = ? WHERE id = ?')
          .run(item.quantity, item.costPrice, item.variantId);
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
  registerHandler('pos:recordSupplierPayment', (_, { supplierId, amount, paymentMethod, notes, cashierId }) => {
    const db = getDb();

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
          s.phone,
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
    taxRate, discount, subtotal, totalAmount, cashierId
  }) => {
    const db = getDb();

    try {
      const tx = db.transaction(() => {
        // Generate FBR invoice number
        const seqRow = db.prepare('SELECT id FROM fbr_sequence WHERE id = 1').get();
        if (!seqRow) db.prepare('INSERT INTO fbr_sequence (id, last_number) VALUES (1, 0)').run();
        db.prepare('UPDATE fbr_sequence SET last_number = last_number + 1 WHERE id = 1').run();
        const seqNum = db.prepare('SELECT last_number FROM fbr_sequence WHERE id = 1').get().last_number;
        const invoiceNum = `FBR-${String(seqNum).padStart(6, '0')}`;

        // Calculate tax amount
        const taxAmount = Math.round((subtotal - discount) * (taxRate / 100));
        const finalTotal = subtotal + taxAmount - discount;

        // Determine payment_method (must satisfy CHECK constraint)
        // 'cash' if only cash, 'card' if only card, 'khata' if only credit, else 'cash' (mixed falls to cash)
        let paymentMethod = 'cash';
        if (cardAmount > 0 && cashAmount === 0 && (!creditAmount || creditAmount === 0)) paymentMethod = 'card';
        else if (creditAmount > 0 && cashAmount === 0 && cardAmount === 0) paymentMethod = 'khata';

        // 1. Create sale record
        const saleStmt = db.prepare(`
          INSERT INTO sales (
            invoice_number, cashier_id, customer_id,
            subtotal, tax_amount, tax_rate, discount,
            total, payment_method, status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
        `);

        const result = saleStmt.run(
          invoiceNum, cashierId, customerId || null,
          subtotal - discount, taxAmount, taxRate, discount,
          finalTotal, paymentMethod, 'completed'
        );

        const saleId = result.lastInsertRowid;

        // 2. Add sale items (must include product_id — NOT NULL constraint)
        const itemStmt = db.prepare(`
          INSERT INTO sale_items (sale_id, product_id, variant_id, product_name, quantity, unit_price, line_total)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `);

        for (const item of cart) {
          itemStmt.run(
            saleId, item.product_id, item.variant_id, item.product_name,
            item.quantity, item.price, item.price * item.quantity
          );
        }

        // 3. Update inventory (guard against negative stock)
        const updateStockStmt = db.prepare('UPDATE variants SET stock_qty = CASE WHEN stock_qty >= ? THEN stock_qty - ? ELSE 0 END WHERE id = ?');
        for (const item of cart) {
          updateStockStmt.run(item.quantity, item.quantity, item.variant_id);
        }

        // 4. Record cash flow entries for actual cash received (store invoiceNum in notes for dedup guard)
        const cashFlowStmt = db.prepare(`
          INSERT INTO cash_flow_entries (type, amount, source, notes, created_at)
          VALUES (?, ?, ?, ?, datetime('now'))
        `);

        if (cashAmount > 0) {
          cashFlowStmt.run('incoming', cashAmount, 'Cash Sale', invoiceNum);
        }
        if (cardAmount > 0) {
          cashFlowStmt.run('incoming', cardAmount, 'Card Sale', invoiceNum);
        }

        // 5. If credit portion exists, update customer balance
        if (creditAmount > 0 && customerId) {
          const updateCustomerStmt = db.prepare('UPDATE customers SET balance = balance + ? WHERE id = ?');
          updateCustomerStmt.run(creditAmount, customerId);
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
  registerHandler('pos:recordExpense', (_, { amount, source, notes, cashierId }) => {
    const db = getDb();
    try {
      db.prepare("INSERT INTO cash_flow_entries (type, amount, source, notes, created_at) VALUES ('outgoing', ?, ?, ?, datetime('now'))")
        .run(amount, source || 'General', notes || '');
      db.prepare('INSERT INTO audit_logs (user_id, action, context) VALUES (?, ?, ?)')
        .run(cashierId || null, 'expense:recorded', JSON.stringify({ amount, source }));
      return true;  // HTTP bridge wraps this as { success: true, data: true }
    } catch (e) {
      console.error('[POS] Error recording expense:', e);
      throw new Error(e.message);
    }
  });

  // Get cash flow entries (expenses)
  registerHandler('pos:getCashFlowEntries', (_, { start, end } = {}) => {
    const db = getDb();
    try {
      let query = `SELECT id, type, amount, source, notes, created_at FROM cash_flow_entries WHERE type = 'outgoing' AND source NOT IN ('Supplier Purchase', 'Void Reversal')`;
      const params = [];

      if (start && end) {
        query += ` AND DATE(created_at) BETWEEN DATE(?) AND DATE(?)`;
        params.push(start, end);
      }

      query += ` ORDER BY created_at DESC`;

      const entries = db.prepare(query).all(...params);
      return entries || [];  // HTTP bridge wraps this as { success: true, data: [...] }
    } catch (e) {
      console.error('[POS] Error fetching cash flow entries:', e);
      throw new Error(e.message);
    }
  });

  // Get cash flow summary
  registerHandler('pos:getCashFlowSummary', (_, { start, end } = {}) => {
    const db = getDb();
    try {
      let incomingQuery = `SELECT COALESCE(SUM(amount), 0) as total FROM cash_flow_entries WHERE type = 'incoming'`;
      let outgoingQuery = `SELECT COALESCE(SUM(amount), 0) as total FROM cash_flow_entries WHERE type = 'outgoing' AND source NOT IN ('Supplier Purchase', 'Void Reversal')`;
      const params = [];

      if (start && end) {
        incomingQuery += ` AND DATE(created_at) BETWEEN DATE(?) AND DATE(?)`;
        outgoingQuery += ` AND DATE(created_at) BETWEEN DATE(?) AND DATE(?)`;
        params.push(start, end);
      }

      const incoming = db.prepare(incomingQuery).get(...params).total || 0;
      const outgoing = db.prepare(outgoingQuery).get(...params).total || 0;

      return { incoming, outgoing };  // HTTP bridge wraps this as { success: true, data: {...} }
    } catch (e) {
      console.error('[POS] Error fetching cash flow summary:', e);
      throw new Error(e.message);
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
      let voidQuery = `SELECT COALESCE(SUM(amount), 0) as total FROM cash_flow_entries WHERE type = 'outgoing' AND source = 'Void Reversal'`;
      let cashInParams = [];
      if (start && end) {
        cashInQuery += ` AND DATE(created_at) BETWEEN DATE(?) AND DATE(?)`;
        voidQuery += ` AND DATE(created_at) BETWEEN DATE(?) AND DATE(?)`;
        cashInParams = [start, end];
      }
      const grossCashIn = db.prepare(cashInQuery).get(...cashInParams).total || 0;
      const voidReversals = db.prepare(voidQuery).get(...cashInParams).total || 0;
      const cashIn = grossCashIn - voidReversals;

      // Cash out (only outgoing expenses, not supplier purchases or void reversals)
      let cashOutQuery = `SELECT COALESCE(SUM(amount), 0) as total FROM cash_flow_entries WHERE type = 'outgoing' AND source NOT IN ('Supplier Purchase', 'Void Reversal')`;
      let cashOutParams = [];
      if (start && end) {
        cashOutQuery += ` AND DATE(created_at) BETWEEN DATE(?) AND DATE(?)`;
        cashOutParams = [start, end];
      }
      const cashOut = db.prepare(cashOutQuery).get(...cashOutParams).total || 0;

      const netCashFlow = cashIn - cashOut;
      const netReceivables = totalReceivables - totalPayables;

      return {
        totalReceivables,
        totalPayables,
        cashIn,
        cashOut,
        netCashFlow,
        netReceivables
      };  // HTTP bridge wraps this as { success: true, data: {...} }
    } catch (e) {
      console.error('[POS] Error in getLedgerOverviewFiltered:', e);
      throw new Error(e.message);
    }
  });

  // ── Product Catalog Export ──────────────────────────────────────────────────
  registerHandler('pos:exportCatalog', async () => {
    const db = getDb();
    try {
      const { filePath, canceled } = await dialog.showSaveDialog({
        title: 'Export Product Catalog',
        defaultPath: path.join(app.getPath('downloads'), 'batpos-catalog.json'),
        filters: [{ name: 'BATPOS Catalog', extensions: ['json'] }],
      });
      if (canceled || !filePath) return { success: false, canceled: true };

      const rows = db.prepare(`
        SELECT p.id as pid, p.name, p.sku, p.category, p.tax_rate, p.variant_schema,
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
        filters: [{ name: 'BATPOS Catalog', extensions: ['json'] }],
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
        'INSERT INTO products (name, sku, category, tax_rate, variant_schema, active) VALUES (?, ?, ?, ?, ?, 1)'
      );
      const insertVariant = db.prepare(
        'INSERT INTO variants (product_id, size, color, barcode, cost_price, sale_price, stock_qty) VALUES (?, ?, ?, ?, ?, ?, ?)'
      );
      const findProduct = db.prepare('SELECT id FROM products WHERE name = ? AND category = ? AND active = 1 LIMIT 1');

      const doImport = db.transaction(() => {
        for (const p of catalog.products) {
          const existing = findProduct.get(p.name, p.category || '');
          if (existing) { skipped++; continue; }
          const { lastInsertRowid } = insertProduct.run(
            p.name,
            p.sku || null,
            p.category || '',
            p.tax_rate ?? 0,
            p.variant_schema ? JSON.stringify(p.variant_schema) : null,
          );
          for (const v of (p.variants || [])) {
            insertVariant.run(lastInsertRowid, v.size || 'Default', v.color || 'Default', v.barcode || null, v.cost_price ?? 0, v.sale_price ?? 0, v.stock_qty ?? 0);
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
