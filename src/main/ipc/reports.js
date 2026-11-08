const { ipcMain } = require('electron');
const { getDb } = require('../database');
const bcrypt = require('bcryptjs');

function registerReportHandlers() {

  // ─────────────────────────────────────────────
  // Daily Summary
  // ─────────────────────────────────────────────
  ipcMain.handle('reports:daily-summary', (_, { start, end }) => {
    const db = getDb();

    try {
      const summary = db.prepare(`
        SELECT
          COUNT(*)                       AS transaction_count,
          COALESCE(SUM(subtotal),   0)   AS total_subtotal,
          COALESCE(SUM(tax_amount), 0)   AS total_gst,
          COALESCE(SUM(discount),   0)   AS total_discount,
          COALESCE(SUM(total),      0)   AS total_revenue,
          COALESCE(ROUND(AVG(total)), 0) AS avg_transaction
        FROM sales
        WHERE DATE(created_at) BETWEEN DATE(?) AND DATE(?)
          AND status = 'completed'
      `).get(start, end);

      const voids = db.prepare(`
        SELECT
          COUNT(*) AS void_count,
          COALESCE(SUM(total), 0) AS void_total
        FROM sales
        WHERE DATE(created_at) BETWEEN DATE(?) AND DATE(?)
          AND status = 'voided'
      `).get(start, end);

      const itemsSold = db.prepare(`
        SELECT
          COALESCE(SUM(si.quantity), 0)                   AS items_sold,
          COALESCE(SUM(si.quantity * si.cost_price), 0)   AS total_cost
        FROM sale_items si
        JOIN sales s ON si.sale_id = s.id
        WHERE DATE(s.created_at) BETWEEN DATE(?) AND DATE(?)
          AND s.status = 'completed'
      `).get(start, end);

      const hourly = db.prepare(`
        SELECT
          CAST(strftime('%H', created_at) AS INTEGER) AS hour,
          COALESCE(SUM(total), 0) AS revenue,
          COUNT(*) AS txns
        FROM sales
        WHERE DATE(created_at) BETWEEN DATE(?) AND DATE(?)
          AND status = 'completed'
        GROUP BY hour
        ORDER BY hour
      `).all(start, end);

      // ── Low stock: correct table is 'variants' (not 'product_variants')
      //    and there is no 'active' column on variants
      const lowStock = db.prepare(`
        SELECT p.name, v.size, v.color, v.stock_qty AS stock
        FROM variants v
        JOIN products p ON v.product_id = p.id
        WHERE v.stock_qty <= 5
          AND p.active = 1
        ORDER BY v.stock_qty ASC
        LIMIT 20
      `).all();

      const grossProfit = (summary.total_subtotal || 0)
                        - (itemsSold.total_cost   || 0)
                        - (summary.total_discount  || 0);

      return {
        transaction_count: summary.transaction_count,
        total_subtotal:    summary.total_subtotal,
        total_gst:         summary.total_gst,
        total_revenue:     summary.total_revenue,
        avg_transaction:   summary.avg_transaction,
        total_discount:    summary.total_discount,
        void_count:        voids.void_count,
        void_total:        voids.void_total,
        items_sold:        itemsSold.items_sold,
        total_cost:        itemsSold.total_cost,
        gross_profit:      grossProfit,
        hourly_breakdown:  hourly,
        low_stock:         lowStock,
      };
    } catch (err) {
      console.error('[IPC reports:daily-summary] Error:', err);
      throw err;   // re-throw so the renderer sees a proper rejection
    }
  });

  // ─────────────────────────────────────────────
  // Sales History (paginated)
  // ─────────────────────────────────────────────
  ipcMain.handle('reports:sales-history', (_, { start, end, cashier_id, payment_method, page = 1, limit = 20 }) => {
    const db = getDb();
    const offset = (page - 1) * limit;

    let whereClauses = [`DATE(s.created_at) BETWEEN DATE(?) AND DATE(?)`];
    let params = [start, end];

    if (cashier_id)      { whereClauses.push(`s.cashier_id = ?`);      params.push(cashier_id); }
    if (payment_method)  { whereClauses.push(`s.payment_method = ?`);  params.push(payment_method); }

    const where = whereClauses.join(' AND ');

    const rows = db.prepare(`
      SELECT
        s.id,
        s.invoice_number,
        s.created_at,
        u.name AS cashier_name,
        COUNT(si.id) AS item_count,
        s.subtotal,
        s.tax_amount,
        s.total,
        s.payment_method,
        s.status
      FROM sales s
      JOIN users u ON s.cashier_id = u.id
      LEFT JOIN sale_items si ON si.sale_id = s.id
      WHERE ${where}
      GROUP BY s.id
      ORDER BY s.created_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, limit, offset);

    const countRow = db.prepare(`
      SELECT COUNT(DISTINCT s.id) AS total_count
      FROM sales s
      WHERE ${where}
    `).get(...params);

    return { rows, total_count: countRow.total_count };
  });

  // ─────────────────────────────────────────────
  // Top Products
  // ─────────────────────────────────────────────
  ipcMain.handle('reports:top-products', (_, { start, end, sort_by = 'revenue', limit = 10 }) => {
    const db = getDb();
    const orderCol = sort_by === 'units' ? 'units_sold' : 'revenue';

    return db.prepare(`
      SELECT
        p.name,
        p.sku,
        SUM(si.quantity) AS units_sold,
        SUM(si.line_total) AS revenue,
        ROUND(CAST(SUM(si.line_total) AS REAL) / NULLIF(SUM(si.quantity), 0)) AS avg_price,
        GROUP_CONCAT(DISTINCT si.variant_desc) AS variants_sold
      FROM sale_items si
      JOIN products p ON si.product_id = p.id
      JOIN sales s    ON si.sale_id = s.id
      WHERE DATE(s.created_at) BETWEEN DATE(?) AND DATE(?)
        AND s.status = 'completed'
      GROUP BY p.id
      ORDER BY ${orderCol} DESC
      LIMIT ?
    `).all(start, end, limit);
  });

  // ─────────────────────────────────────────────
  // Cashier Performance
  // ─────────────────────────────────────────────
  ipcMain.handle('reports:cashier-performance', (_, { start, end }) => {
    const db = getDb();

    return db.prepare(`
      SELECT
        u.name AS cashier_name,
        COUNT(CASE WHEN s.status = 'completed' THEN 1 END) AS transaction_count,
        COALESCE(SUM(CASE WHEN s.status = 'completed' THEN s.total END), 0) AS total_revenue,
        COALESCE(ROUND(AVG(CASE WHEN s.status = 'completed' THEN s.total END)), 0) AS avg_transaction,
        COUNT(CASE WHEN s.status = 'voided' THEN 1 END) AS void_count
      FROM sales s
      JOIN users u ON s.cashier_id = u.id
      WHERE DATE(s.created_at) BETWEEN DATE(?) AND DATE(?)
      GROUP BY u.id
      ORDER BY total_revenue DESC
    `).all(start, end);
  });

  // ─────────────────────────────────────────────
  // GST Range Summary
  // ─────────────────────────────────────────────
  ipcMain.handle('reports:gst-summary', (_, { start, end }) => {
    const db = getDb();

    const store = db.prepare('SELECT * FROM store_settings WHERE id = 1').get();

    const summary = db.prepare(`
      SELECT
        COALESCE(SUM(subtotal), 0)   AS total_sales,
        COALESCE(SUM(CASE WHEN tax_rate = 17 THEN tax_amount ELSE 0 END), 0) AS gst_17,
        COALESCE(SUM(CASE WHEN tax_rate = 8  THEN tax_amount ELSE 0 END), 0) AS gst_8,
        COALESCE(SUM(tax_amount), 0) AS total_gst
      FROM sales
      WHERE DATE(created_at) BETWEEN DATE(?) AND DATE(?)
        AND status = 'completed'
    `).get(start, end);

    const daily_rows = db.prepare(`
      SELECT
        DATE(created_at) AS sale_date,
        COALESCE(SUM(subtotal), 0)   AS gross_sales,
        COALESCE(SUM(CASE WHEN tax_rate = 17 THEN tax_amount ELSE 0 END), 0) AS gst_17,
        COALESCE(SUM(CASE WHEN tax_rate = 8  THEN tax_amount ELSE 0 END), 0) AS gst_8,
        COALESCE(SUM(tax_amount), 0) AS total_gst
      FROM sales
      WHERE DATE(created_at) BETWEEN DATE(?) AND DATE(?)
        AND status = 'completed'
      GROUP BY sale_date
      ORDER BY sale_date
    `).all(start, end);

    return {
      store:      { name: store?.name, ntn: store?.ntn, strn: store?.strn, address: store?.address },
      summary,
      daily_rows,
    };
  });

  // ─────────────────────────────────────────────
  // Void a sale
  // ─────────────────────────────────────────────
  ipcMain.handle('sales:void', (_, { sale_id, reason, admin_pin }) => {
    const db = getDb();

    const admin = db.prepare(`SELECT * FROM users WHERE role = 'admin' LIMIT 1`).get();
    if (!admin) return { success: false, error: 'No admin account found.' };

    const pinOk = bcrypt.compareSync(String(admin_pin), admin.pin_hash);
    if (!pinOk)  return { success: false, error: 'Incorrect admin PIN.' };

    const sale = db.prepare('SELECT * FROM sales WHERE id = ?').get(sale_id);
    if (!sale) return { success: false, error: 'Sale not found.' };
    if (sale.status === 'voided') return { success: false, error: 'Sale is already voided.' };

    const doVoid = db.transaction(() => {
      db.prepare(`UPDATE sales SET status = 'voided' WHERE id = ?`).run(sale_id);
      db.prepare(`INSERT INTO void_log (sale_id, voided_by, reason) VALUES (?, ?, ?)`).run(sale_id, admin.id, reason);

      // Figure out how much of this sale was actually received as cash/card
      // (covers partial-payment sales where part of the total was put on credit)
      const cashReceived = db.prepare(
        `SELECT COALESCE(SUM(amount), 0) as total FROM cash_flow_entries WHERE type = 'incoming' AND source IN ('Cash Sale', 'Card Sale') AND notes = ?`
      ).get(sale.invoice_number).total;

      // Reverse cash flow entries for the amount actually received
      if (cashReceived > 0) {
        db.prepare("INSERT INTO cash_flow_entries (type, amount, source, notes) VALUES ('outgoing', ?, 'Void Reversal', ?)").run(cashReceived, `Void: ${sale.invoice_number}`);
      }

      // Reverse khata balance for any portion of the sale that was put on credit
      const creditPortion = sale.total - cashReceived;
      if (creditPortion > 0 && sale.customer_id) {
        db.prepare('UPDATE customers SET balance = CASE WHEN balance >= ? THEN balance - ? ELSE 0 END WHERE id = ?').run(creditPortion, creditPortion, sale.customer_id);
      }

      // Restore stock for all line items
      const items = db.prepare('SELECT variant_id, quantity FROM sale_items WHERE sale_id = ?').all(sale_id);
      items.forEach(item => {
        if (item.variant_id) {
          db.prepare('UPDATE variants SET stock_qty = stock_qty + ? WHERE id = ?').run(item.quantity, item.variant_id);
        }
      });
    });

    doVoid();
    return { success: true };
  });

  // ─────────────────────────────────────────────
  // Reprint receipt data
  // ─────────────────────────────────────────────
  ipcMain.handle('reports:reprint-receipt', (_, { sale_id }) => {
    const db = getDb();

    const sale  = db.prepare(`
      SELECT s.*, u.name as cashier_name
      FROM sales s JOIN users u ON s.cashier_id = u.id
      WHERE s.id = ?
    `).get(sale_id);

    if (!sale) return null;

    const items = db.prepare(`
      SELECT * FROM sale_items WHERE sale_id = ?
    `).all(sale_id);

    const store = db.prepare('SELECT * FROM store_settings WHERE id = 1').get();

    return { sale, items, store };
  });

  // ─────────────────────────────────────────────
  // Get cashiers (for filter dropdown)
  // ─────────────────────────────────────────────
  ipcMain.handle('reports:get-cashiers', () => {
    return getDb().prepare(`SELECT id, name FROM users WHERE active = 1 ORDER BY name`).all();
  });

  // ─────────────────────────────────────────────
  // Get store settings
  // ─────────────────────────────────────────────
  ipcMain.handle('reports:store-settings', () => {
    return getDb().prepare('SELECT * FROM store_settings WHERE id = 1').get();
  });

  // ─────────────────────────────────────────────
  // Save store settings
  // ─────────────────────────────────────────────
  ipcMain.handle('settings:save-store', (_, settings) => {
    try {
      const db = getDb();
      // Use UPDATE so we never clobber setup_complete, cash_tax_rate, card_tax_rate, logo_base64
      db.prepare(`
        UPDATE store_settings SET
          name            = ?,
          name_urdu       = ?,
          address         = ?,
          phone           = ?,
          ntn             = ?,
          strn            = ?,
          province        = ?,
          receipt_footer  = ?,
          receipt_printer = ?,
          logo_base64     = COALESCE(?, logo_base64),
          cash_tax_rate   = COALESCE(?, cash_tax_rate),
          card_tax_rate   = COALESCE(?, card_tax_rate),
          allow_credit    = COALESCE(?, allow_credit),
          allow_partial_payments = COALESCE(?, allow_partial_payments),
          cashier_access  = COALESCE(?, cashier_access)
        WHERE id = 1
      `).run(
        settings.name          || 'My Store',
        settings.name_urdu     || '',
        settings.address       || '',
        settings.phone         || '',
        settings.ntn           || '',
        settings.strn          || '',
        settings.province      || 'Punjab',
        settings.receipt_footer  || '',
        settings.receipt_printer || '',
        settings.logo_base64   || null,
        settings.cash_tax_rate != null ? settings.cash_tax_rate : null,
        settings.card_tax_rate != null ? settings.card_tax_rate : null,
        settings.allow_credit  != null ? (settings.allow_credit ? 1 : 0) : null,
        settings.allow_partial_payments != null ? (settings.allow_partial_payments ? 1 : 0) : null,
        settings.cashier_access != null ? settings.cashier_access : null
      );
      return { success: true };
    } catch (e) {
      console.error('[IPC settings:save-store] Error:', e);
      return { success: false, error: e.message };
    }
  });

  // ─────────────────────────────────────────────
  // Reset Database (Clear Sales & Transactions)
  // ─────────────────────────────────────────────
  ipcMain.handle('settings:reset-database', async (_, payload) => {
    const { adminPin } = payload || {};
    console.log('[Reset DB] Handler invoked.');
    
    try {
      const db = getDb();

      // 1. Get all active admins
      const admins = db.prepare("SELECT pin_hash, name FROM users WHERE role = 'admin' AND active = 1").all();
      
      let authorized = false;
      for (const admin of admins) {
        const match = await bcrypt.compare(String(adminPin), admin.pin_hash);
        if (match) {
          authorized = true;
          console.log(`[Reset DB] Authorized by admin: ${admin.name}`);
          break;
        }
      }

      if (!authorized) {
        console.warn('[Reset DB] Unauthorized reset attempt. PIN incorrect.');
        return { success: false, error: 'Unauthorized: Invalid Admin PIN.' };
      }

      // 2. Perform the reset
      console.log('[Reset DB] Starting database wipe...');
      
      // Disable foreign keys outside the transaction for reliability
      db.pragma('foreign_keys = OFF');

      try {
        // Delete children first (safe order)
        db.prepare('DELETE FROM sale_items').run();
        db.prepare('DELETE FROM void_log').run();
        db.prepare('DELETE FROM khata_transactions').run();
        db.prepare('DELETE FROM sales').run();
        db.prepare('DELETE FROM cash_flow_entries').run();
        db.prepare('DELETE FROM supplier_transactions').run();
        db.prepare('DELETE FROM purchases').run();

        db.prepare('UPDATE fbr_sequence SET last_number = 0 WHERE id = 1').run();
        db.prepare('UPDATE customers SET balance = 0').run();
        db.prepare('UPDATE suppliers SET balance = 0').run();

        console.log('[Reset DB] Transaction completed successfully.');
        return { success: true };
      } finally {
        db.pragma('foreign_keys = ON');
      }
    } catch (e) {
      console.error('[Reset DB] CRITICAL ERROR:', e);
      return { success: false, error: 'System error: ' + e.message };
    }
  });

  // ─────────────────────────────────────────────
  // Full Factory Reset — wipes EVERYTHING
  // After success the renderer must call requestRelaunch()
  // ─────────────────────────────────────────────
  ipcMain.handle('settings:reset-full-database', async (_, payload) => {
    const { adminPin } = payload || {};
    console.log('[Full Reset] Handler invoked.');

    try {
      const db = getDb();

      // Verify admin PIN against any active admin
      const admins = db.prepare("SELECT pin_hash, name FROM users WHERE role = 'admin' AND active = 1").all();
      let authorized = false;
      for (const admin of admins) {
        const match = await bcrypt.compare(String(adminPin), admin.pin_hash);
        if (match) { authorized = true; console.log(`[Full Reset] Authorized by: ${admin.name}`); break; }
      }
      if (!authorized) return { success: false, error: 'Unauthorized: Invalid Admin PIN.' };

      db.pragma('foreign_keys = OFF');
      try {
        // Wipe all transactional + catalog data
        db.prepare('DELETE FROM payment_allocations').run();
        db.prepare('DELETE FROM installments').run();
        db.prepare('DELETE FROM recovery_logs').run();
        db.prepare('DELETE FROM audit_logs').run();
        db.prepare('DELETE FROM notifications').run();
        db.prepare('DELETE FROM ledger_transactions').run();
        db.prepare('DELETE FROM payments').run();
        db.prepare('DELETE FROM supplier_transactions').run();
        db.prepare('DELETE FROM purchases').run();
        db.prepare('DELETE FROM cash_flow_entries').run();
        db.prepare('DELETE FROM credit_limits').run();
        db.prepare('DELETE FROM financial_snapshots').run();
        db.prepare('DELETE FROM sale_items').run();
        db.prepare('DELETE FROM void_log').run();
        db.prepare('DELETE FROM khata_transactions').run();
        db.prepare('DELETE FROM sales').run();
        db.prepare('DELETE FROM customers').run();
        db.prepare('DELETE FROM suppliers').run();
        db.prepare('DELETE FROM variants').run();
        db.prepare('DELETE FROM products').run();
        db.prepare('DELETE FROM categories').run();
        db.prepare('DELETE FROM users').run();
        db.prepare('UPDATE fbr_sequence SET last_number = 0 WHERE id = 1').run();
        // Reset store settings to blank — setup wizard must rerun
        // Pakistan tax defaults: 16% cash, 5% card
        db.prepare(`
          UPDATE store_settings SET
            name = 'My Store', name_urdu = '', address = '', phone = '',
            ntn = '', strn = '', province = 'Punjab', receipt_footer = '',
            receipt_printer = '', cash_tax_rate = 16, card_tax_rate = 5,
            logo_base64 = NULL, setup_complete = 0, onboarding_completed = 0
          WHERE id = 1
        `).run();
        console.log('[Full Reset] Complete. App must relaunch.');
        return { success: true };
      } finally {
        db.pragma('foreign_keys = ON');
      }
    } catch (e) {
      console.error('[Full Reset] CRITICAL ERROR:', e);
      return { success: false, error: 'System error: ' + e.message };
    }
  });
}

module.exports = { registerReportHandlers };
