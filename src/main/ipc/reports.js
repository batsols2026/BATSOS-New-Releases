const { ipcMain } = require('electron');
const { getDb } = require('../database');
const bcrypt = require('bcryptjs');
const { roleHas, sanitizePermissions } = require('../permissions');
const { applyStockChange } = require('../stock');
const { pinLockMessage, recordPinResult, clearSession } = require('../session');
const { createBackup } = require('../backup');

// Finds the active admin/manager whose PIN matches and who holds the given permission.
// Wrong PINs count towards the shared lockout (session.js).
function findAuthorizer(db, pin, permission) {
  const candidates = db.prepare("SELECT * FROM users WHERE active = 1 AND role IN ('admin','manager') ORDER BY role = 'admin' DESC, id").all();
  for (const u of candidates) {
    if (bcrypt.compareSync(String(pin || ''), u.pin_hash) && roleHas(db, u.role, permission)) {
      recordPinResult(true);
      return u;
    }
  }
  recordPinResult(false);
  return null;
}

// True when the PIN belongs to an active admin. Wrong PINs count towards the lockout.
function isAdminPin(db, pin) {
  const admins = db.prepare("SELECT pin_hash FROM users WHERE role = 'admin' AND active = 1").all();
  const ok = admins.some(a => bcrypt.compareSync(String(pin ?? ''), a.pin_hash));
  recordPinResult(ok);
  return ok;
}

// Store settings that settings:save-store may change, with how each value is cleaned.
// Only keys present in the payload are written, so a partial save never blanks the rest.
const text = (v) => (v == null ? '' : String(v));
const flag = (v) => (v ? 1 : 0);
const rate = (v) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 100) throw new Error('Tax rate must be between 0 and 100.');
  return Math.round(n * 100) / 100;
};
const STORE_FIELDS = {
  name: (v) => String(v ?? '').trim() || 'My Store',
  name_urdu: text,
  address: text,
  phone: text,
  ntn: text,
  strn: text,
  receipt_footer: text,
  receipt_printer: text,
  logo_base64: (v) => {
    if (v == null || v === '') return null;
    if (typeof v !== 'string' || !/^data:image\/[a-z0-9.+-]+;base64,/i.test(v)) throw new Error('Logo must be an image.');
    if (v.length > 7 * 1024 * 1024) throw new Error('Logo must be under 5 MB.');
    return v;
  },
  cash_tax_rate: rate,
  card_tax_rate: rate,
  allow_credit: flag,
  allow_partial_payments: flag,
  require_shift: flag,
  onboarding_completed: flag,
  cashier_access: text,
  currency_code: (v) => {
    const code = String(v ?? '').trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(code)) throw new Error('Currency must be a 3-letter code.');
    return code;
  },
  tax_label: (v) => String(v ?? '').trim() || 'Tax',
  tax_id_label: (v) => String(v ?? '').trim(),
  tax_id2_label: (v) => String(v ?? '').trim(),
  country: (v) => String(v ?? '').trim(),
  region: (v) => String(v ?? '').trim(),
  invoice_prefix: (v) => String(v ?? '').trim().slice(0, 12),
};

function saveStoreSettings(db, settings) {
  const input = { ...(settings || {}) };
  // 'province' is the legacy name of 'region'; both columns are kept in step.
  if (input.region === undefined && input.province !== undefined) input.region = input.province;
  const cols = [];
  const vals = [];
  for (const [key, clean] of Object.entries(STORE_FIELDS)) {
    if (input[key] === undefined) continue;
    cols.push(`${key} = ?`);
    vals.push(clean(input[key]));
  }
  if (input.region !== undefined) {
    cols.push('province = ?');
    vals.push(String(input.region ?? '').trim());
  }
  if (!cols.length) return;
  db.prepare(`UPDATE store_settings SET ${cols.join(', ')} WHERE id = 1`).run(...vals);
}

// Takes a backup before a destructive reset. Returns the file name, or throws.
async function backupBeforeReset(db, label) {
  const backup = await createBackup(db, `batsos-before-${label}`);
  return backup.fileName;
}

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
        WHERE DATE(created_at, 'localtime') BETWEEN DATE(?) AND DATE(?)
          AND status = 'completed'
      `).get(start, end);

      const voids = db.prepare(`
        SELECT
          COUNT(*) AS void_count,
          COALESCE(SUM(total), 0) AS void_total
        FROM sales
        WHERE DATE(created_at, 'localtime') BETWEEN DATE(?) AND DATE(?)
          AND status = 'voided'
      `).get(start, end);

      const itemsSold = db.prepare(`
        SELECT
          COALESCE(SUM(si.quantity), 0)                   AS items_sold,
          COALESCE(SUM(si.quantity * si.cost_price), 0)   AS total_cost
        FROM sale_items si
        JOIN sales s ON si.sale_id = s.id
        WHERE DATE(s.created_at, 'localtime') BETWEEN DATE(?) AND DATE(?)
          AND s.status = 'completed'
      `).get(start, end);

      const hourly = db.prepare(`
        SELECT
          CAST(strftime('%H', created_at, 'localtime') AS INTEGER) AS hour,
          COALESCE(SUM(total), 0) AS revenue,
          COUNT(*) AS txns
        FROM sales
        WHERE DATE(created_at, 'localtime') BETWEEN DATE(?) AND DATE(?)
          AND status = 'completed'
        GROUP BY hour
        ORDER BY hour
      `).all(start, end);

      // ── Low stock: correct table is 'variants' (not 'product_variants')
      //    and there is no 'active' column on variants
      const lowStock = db.prepare(`
        SELECT p.name, v.size, v.color, v.stock_qty AS stock, p.unit, COALESCE(p.reorder_level, 5) AS reorder_level
        FROM variants v
        JOIN products p ON v.product_id = p.id
        WHERE v.stock_qty <= COALESCE(p.reorder_level, 5)
          AND p.active = 1
        ORDER BY v.stock_qty ASC
        LIMIT 20
      `).all();

      // Returns processed in this period (refund incl. tax, plus their effect on profit)
      const returns = db.prepare(`
        SELECT COUNT(*) AS return_count, COALESCE(SUM(total), 0) AS returns_total
        FROM sale_returns
        WHERE DATE(created_at, 'localtime') BETWEEN DATE(?) AND DATE(?)
      `).get(start, end);
      const returnedLines = db.prepare(`
        SELECT
          COALESCE(SUM(ri.quantity), 0) AS returned_qty,
          COALESCE(SUM(ri.quantity * si.cost_price), 0) AS returned_cost,
          COALESCE(SUM(ri.amount * (s.total - s.tax_amount) * 1.0 / NULLIF(s.total, 0)), 0) AS returned_net
        FROM sale_return_items ri
        JOIN sale_returns r ON r.id = ri.return_id
        JOIN sale_items si ON si.id = ri.sale_item_id
        JOIN sales s ON s.id = r.sale_id
        WHERE DATE(r.created_at, 'localtime') BETWEEN DATE(?) AND DATE(?)
      `).get(start, end);

      const grossProfit = Math.round((summary.total_subtotal || 0)
                        - (itemsSold.total_cost   || 0)
                        - (summary.total_discount  || 0)
                        - (returnedLines.returned_net || 0)
                        + (returnedLines.returned_cost || 0));

      return {
        transaction_count: summary.transaction_count,
        total_subtotal:    summary.total_subtotal,
        total_gst:         summary.total_gst,
        total_revenue:     summary.total_revenue,
        avg_transaction:   summary.avg_transaction,
        total_discount:    summary.total_discount,
        void_count:        voids.void_count,
        void_total:        voids.void_total,
        return_count:      returns.return_count,
        returns_total:     returns.returns_total,
        net_revenue:       (summary.total_revenue || 0) - (returns.returns_total || 0),
        items_sold:        Math.round(((itemsSold.items_sold || 0) - (returnedLines.returned_qty || 0)) * 1000) / 1000,
        total_cost:        Math.round((itemsSold.total_cost || 0) - (returnedLines.returned_cost || 0)),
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

    let whereClauses = [`DATE(s.created_at, 'localtime') BETWEEN DATE(?) AND DATE(?)`];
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
        s.status,
        s.customer_id,
        (SELECT COALESCE(SUM(r.total), 0) FROM sale_returns r WHERE r.sale_id = s.id) AS returned_total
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
        SUM(si.quantity - COALESCE((SELECT SUM(ri.quantity) FROM sale_return_items ri WHERE ri.sale_item_id = si.id), 0)) AS units_sold,
        SUM(si.line_total - COALESCE((SELECT SUM(ri.quantity) FROM sale_return_items ri WHERE ri.sale_item_id = si.id), 0) * si.unit_price) AS revenue,
        ROUND(CAST(SUM(si.line_total) AS REAL) / NULLIF(SUM(si.quantity), 0)) AS avg_price,
        GROUP_CONCAT(DISTINCT si.variant_desc) AS variants_sold
      FROM sale_items si
      JOIN products p ON si.product_id = p.id
      JOIN sales s    ON si.sale_id = s.id
      WHERE DATE(s.created_at, 'localtime') BETWEEN DATE(?) AND DATE(?)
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
      WHERE DATE(s.created_at, 'localtime') BETWEEN DATE(?) AND DATE(?)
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
      WHERE DATE(created_at, 'localtime') BETWEEN DATE(?) AND DATE(?)
        AND status = 'completed'
    `).get(start, end);

    const daily_rows = db.prepare(`
      SELECT
        DATE(created_at, 'localtime') AS sale_date,
        COALESCE(SUM(subtotal), 0)   AS gross_sales,
        COALESCE(SUM(CASE WHEN tax_rate = 17 THEN tax_amount ELSE 0 END), 0) AS gst_17,
        COALESCE(SUM(CASE WHEN tax_rate = 8  THEN tax_amount ELSE 0 END), 0) AS gst_8,
        COALESCE(SUM(tax_amount), 0) AS total_gst
      FROM sales
      WHERE DATE(created_at, 'localtime') BETWEEN DATE(?) AND DATE(?)
        AND status = 'completed'
      GROUP BY sale_date
      ORDER BY sale_date
    `).all(start, end);

    const by_rate = db.prepare(`
      SELECT tax_rate, COUNT(*) AS sale_count, COALESCE(SUM(subtotal - discount), 0) AS taxable, COALESCE(SUM(tax_amount), 0) AS tax
      FROM sales
      WHERE DATE(created_at, 'localtime') BETWEEN DATE(?) AND DATE(?)
        AND status = 'completed'
      GROUP BY tax_rate
      ORDER BY tax_rate DESC
    `).all(start, end);

    return {
      store: {
        name: store?.name, ntn: store?.ntn, strn: store?.strn, address: store?.address,
        tax_label: store?.tax_label || 'Tax', tax_id_label: store?.tax_id_label || 'Tax ID', tax_id2_label: store?.tax_id2_label || 'Reg. No.',
      },
      summary,
      daily_rows,
      by_rate,
    };
  });

  // ─────────────────────────────────────────────
  // Void a sale
  // ─────────────────────────────────────────────
  ipcMain.handle('sales:void', (_, { sale_id, reason, admin_pin } = {}) => {
    const db = getDb();

    const locked = pinLockMessage();
    if (locked) return { success: false, error: locked };
    if (!reason || !String(reason).trim()) return { success: false, error: 'Choose a reason for the void.' };

    const admin = findAuthorizer(db, admin_pin, 'void_sale');
    if (!admin) return { success: false, error: 'Incorrect PIN, or this user is not allowed to void sales.' };

    const sale = db.prepare('SELECT * FROM sales WHERE id = ?').get(sale_id);
    if (!sale) return { success: false, error: 'Sale not found.' };
    if (sale.status === 'voided') return { success: false, error: 'Sale is already voided.' };
    const returned = db.prepare('SELECT COUNT(*) AS c FROM sale_returns WHERE sale_id = ?').get(sale_id).c;
    if (returned > 0) return { success: false, error: 'This sale has returns recorded against it and cannot be voided. Use Return for the remaining items.' };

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
          applyStockChange(db, { variantId: item.variant_id, delta: item.quantity, reason: 'void', reference: sale.invoice_number, userId: admin.id });
        }
      });
    });

    try {
      doVoid();
      return { success: true, voidedBy: admin.name };
    } catch (e) {
      return { success: false, error: e.message };
    }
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
    const returned_total = db.prepare('SELECT COALESCE(SUM(total), 0) AS t FROM sale_returns WHERE sale_id = ?').get(sale_id).t;

    return { sale, items, store, returned_total };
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
  // Save store settings (partial: only the keys sent are changed)
  // ─────────────────────────────────────────────
  ipcMain.handle('settings:save-store', (_, settings) => {
    try {
      saveStoreSettings(getDb(), settings);
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  // Role permissions (admin only - the guard also enforces this)
  ipcMain.handle('settings:save-permissions', (_, { userId, permissions } = {}) => {
    try {
      const db = getDb();
      const user = db.prepare('SELECT role FROM users WHERE id = ? AND active = 1').get(userId);
      if (user?.role !== 'admin') return { success: false, error: 'Only admins can change roles & access.' };
      const clean = sanitizePermissions(permissions);
      db.prepare('UPDATE store_settings SET role_permissions = ?, cashier_access = ? WHERE id = 1')
        .run(JSON.stringify(clean), JSON.stringify(clean.cashier.filter(k => ['ledger', 'inventory', 'reports'].includes(k))));
      return { success: true, permissions: clean };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  // Shared steps for both resets: PIN lockout, admin PIN, safety backup, then one
  // transaction for the wipe so a failure part-way leaves the data untouched.
  async function runReset(payload, label, wipe) {
    const locked = pinLockMessage();
    if (locked) return { success: false, error: locked };
    const db = getDb();
    if (!isAdminPin(db, (payload || {}).adminPin)) return { success: false, error: 'Unauthorized: Invalid Admin PIN.' };

    let backupFile;
    try {
      backupFile = await backupBeforeReset(db, label);
    } catch (e) {
      return { success: false, error: 'Could not make a safety backup, so nothing was deleted: ' + e.message };
    }

    // foreign_keys cannot change inside a transaction, so it is switched off around it.
    db.pragma('foreign_keys = OFF');
    try {
      db.transaction(() => wipe(db))();
      return { success: true, backupFile };
    } catch (e) {
      console.error(`[Reset ${label}] Failed, nothing was deleted:`, e);
      return { success: false, error: 'Reset failed, nothing was deleted: ' + e.message };
    } finally {
      db.pragma('foreign_keys = ON');
    }
  }

  // ─────────────────────────────────────────────
  // Reset Database (Clear Sales & Transactions)
  // ─────────────────────────────────────────────
  ipcMain.handle('settings:reset-database', (_, payload) => runReset(payload, 'reset', (db) => {
    for (const t of ['sale_return_items', 'sale_returns', 'shifts', 'sale_items', 'void_log', 'khata_transactions',
      'sales', 'cash_flow_entries', 'supplier_transactions', 'purchases']) {
      db.prepare(`DELETE FROM ${t}`).run();
    }
    db.prepare("DELETE FROM stock_movements WHERE reason IN ('sale','void','return')").run();
    db.prepare('UPDATE fbr_sequence SET last_number = 0 WHERE id = 1').run();
    db.prepare('UPDATE customers SET balance = 0').run();
    db.prepare('UPDATE suppliers SET balance = 0').run();
  }));

  // ─────────────────────────────────────────────
  // Full Factory Reset — wipes EVERYTHING
  // After success the renderer must call requestRelaunch()
  // ─────────────────────────────────────────────
  ipcMain.handle('settings:reset-full-database', async (_, payload) => {
    const result = await runReset(payload, 'factory-reset', (db) => {
      for (const t of ['sale_return_items', 'sale_returns', 'shifts', 'stock_movements', 'staff_payments', 'leaves', 'attendance', 'staff',
        'payment_allocations', 'installments', 'recovery_logs', 'audit_logs', 'notifications', 'ledger_transactions', 'payments',
        'supplier_transactions', 'purchases', 'cash_flow_entries', 'credit_limits', 'financial_snapshots', 'sale_items', 'void_log',
        'khata_transactions', 'sales', 'customers', 'suppliers', 'variants', 'products', 'categories', 'login_attempts',
        'activity_logs', 'users']) {
        db.prepare(`DELETE FROM ${t}`).run();
      }
      db.prepare('UPDATE fbr_sequence SET last_number = 0 WHERE id = 1').run();
      // Reset store settings to blank - setup wizard must rerun
      db.prepare(`
        UPDATE store_settings SET
          name = 'My Store', name_urdu = '', address = '', phone = '',
          ntn = '', strn = '', province = '', region = NULL, country = NULL, receipt_footer = '',
          receipt_printer = '', cash_tax_rate = 0, card_tax_rate = 0,
          currency_code = NULL, tax_label = NULL, tax_id_label = NULL, tax_id2_label = NULL,
          invoice_prefix = NULL, require_shift = 0, role_permissions = NULL,
          logo_base64 = NULL, setup_complete = 0, onboarding_completed = 0
        WHERE id = 1
      `).run();
    });
    if (result.success) clearSession();
    return result;
  });
}

module.exports = { registerReportHandlers, saveStoreSettings };
