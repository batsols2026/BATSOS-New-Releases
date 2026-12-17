const { ipcMain } = require('electron');
const { getDb } = require('../database');
const { roleHas } = require('../permissions');

const fail = (message) => Object.assign(new Error(message), { expected: true });

// Z-report for one shift. Expected cash only counts this shift's own
// transactions; other store-wide cash movements are reported separately.
function shiftSummary(db, shiftId) {
  const shift = db.prepare(`
    SELECT sh.*, u.name AS user_name, cu.name AS closed_by_name
    FROM shifts sh LEFT JOIN users u ON u.id = sh.user_id LEFT JOIN users cu ON cu.id = sh.closed_by
    WHERE sh.id = ?
  `).get(shiftId);
  if (!shift) return null;

  const sales = db.prepare(`
    SELECT
      COUNT(CASE WHEN status != 'voided' THEN 1 END) AS sale_count,
      COALESCE(SUM(CASE WHEN status != 'voided' THEN total END), 0) AS gross_total,
      COALESCE(SUM(CASE WHEN status != 'voided' THEN discount END), 0) AS discounts,
      COALESCE(SUM(CASE WHEN status != 'voided' THEN tax_amount END), 0) AS tax,
      COUNT(CASE WHEN status = 'voided' THEN 1 END) AS void_count,
      COALESCE(SUM(CASE WHEN status = 'voided' THEN total END), 0) AS void_total
    FROM sales WHERE shift_id = ?
  `).get(shiftId);

  const tender = db.prepare(`
    SELECT cfe.source, COALESCE(SUM(cfe.amount), 0) AS total
    FROM cash_flow_entries cfe
    JOIN sales s ON s.invoice_number = cfe.notes
    WHERE s.shift_id = ? AND s.status != 'voided' AND cfe.type = 'incoming' AND cfe.source IN ('Cash Sale', 'Card Sale')
    GROUP BY cfe.source
  `).all(shiftId);
  const cashSales = tender.find(t => t.source === 'Cash Sale')?.total || 0;
  const cardSales = tender.find(t => t.source === 'Card Sale')?.total || 0;
  const creditSales = Math.max(0, sales.gross_total - cashSales - cardSales);

  const refunds = db.prepare(`
    SELECT refund_method, COUNT(*) AS c, COALESCE(SUM(total), 0) AS total
    FROM sale_returns WHERE shift_id = ? GROUP BY refund_method
  `).all(shiftId);
  const refundBy = (m) => refunds.find(r => r.refund_method === m)?.total || 0;
  const returnCount = refunds.reduce((s, r) => s + r.c, 0);

  const windowEnd = shift.closed_at || db.prepare("SELECT datetime('now') AS n").get().n;
  const other = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN type = 'incoming' AND source = 'Khata Payment' THEN amount END), 0) AS credit_collected,
      COALESCE(SUM(CASE WHEN type = 'outgoing' AND source NOT IN ('Void Reversal', 'Cash Refund', 'Card Refund', 'Supplier Purchase') THEN amount END), 0) AS cash_out
    FROM cash_flow_entries WHERE created_at BETWEEN ? AND ?
  `).get(shift.opened_at, windowEnd);

  const expectedCash = shift.opening_float + cashSales - refundBy('cash');

  return {
    shift,
    sale_count: sales.sale_count,
    gross_total: sales.gross_total,
    discounts: sales.discounts,
    tax: sales.tax,
    void_count: sales.void_count,
    void_total: sales.void_total,
    cash_sales: cashSales,
    card_sales: cardSales,
    credit_sales: creditSales,
    return_count: returnCount,
    cash_refunds: refundBy('cash'),
    card_refunds: refundBy('card'),
    credit_refunds: refundBy('credit'),
    store_credit_collected: other.credit_collected,
    store_cash_out: other.cash_out,
    expected_cash: shift.status === 'closed' && shift.expected_cash != null ? shift.expected_cash : expectedCash,
  };
}

function registerShiftHandlers(ipcHandlers = {}) {
  const handle = (channel, fn) => {
    const h = async (_, payload = {}) => {
      try {
        return { success: true, data: await fn(getDb(), payload) };
      } catch (e) {
        if (!e.expected) console.error('[SHIFTS]', e);
        return { success: false, error: e.message };
      }
    };
    ipcMain.handle(channel, h);
    if (ipcHandlers) ipcHandlers[channel] = h;
  };

  handle('shifts:getCurrent', (db, { userId }) => {
    const requireShift = !!db.prepare('SELECT require_shift FROM store_settings WHERE id = 1').get()?.require_shift;
    const open = db.prepare("SELECT id FROM shifts WHERE user_id = ? AND status = 'open' ORDER BY id DESC LIMIT 1").get(userId);
    return { requireShift, current: open ? shiftSummary(db, open.id) : null };
  });

  handle('shifts:open', (db, { userId, openingFloat }) => {
    const user = db.prepare('SELECT id FROM users WHERE id = ? AND active = 1').get(userId);
    if (!user) throw fail('Unknown user.');
    const existing = db.prepare("SELECT id FROM shifts WHERE user_id = ? AND status = 'open'").get(userId);
    if (existing) throw fail('You already have an open shift.');
    const float = Math.max(0, Math.round(Number(openingFloat) || 0));
    const id = db.prepare('INSERT INTO shifts (user_id, opening_float) VALUES (?, ?)').run(userId, float).lastInsertRowid;
    return shiftSummary(db, id);
  });

  handle('shifts:summary', (db, { shiftId }) => {
    const s = shiftSummary(db, shiftId);
    if (!s) throw fail('Shift not found.');
    return s;
  });

  handle('shifts:close', (db, { actorId, shiftId, countedCash, notes }) => {
    const actor = db.prepare('SELECT id, role FROM users WHERE id = ? AND active = 1').get(actorId);
    if (!actor) throw fail('Unknown user.');
    const shift = db.prepare('SELECT * FROM shifts WHERE id = ?').get(shiftId);
    if (!shift) throw fail('Shift not found.');
    if (shift.status === 'closed') throw fail('This shift is already closed.');
    if (shift.user_id !== actor.id && !roleHas(db, actor.role, 'shift_close_others')) throw fail("You cannot close another user's shift.");

    const counted = Math.max(0, Math.round(Number(countedCash) || 0));
    const summary = shiftSummary(db, shiftId);
    db.prepare(`
      UPDATE shifts SET status = 'closed', closed_at = datetime('now'), closed_by = ?, counted_cash = ?, expected_cash = ?, variance = ?, notes = ?
      WHERE id = ?
    `).run(actor.id, counted, summary.expected_cash, counted - summary.expected_cash, notes || '', shiftId);
    return shiftSummary(db, shiftId);
  });

  handle('shifts:list', (db, { limit = 50, status } = {}) => {
    return db.prepare(`
      SELECT sh.*, u.name AS user_name
      FROM shifts sh LEFT JOIN users u ON u.id = sh.user_id
      ${status ? 'WHERE sh.status = ?' : ''}
      ORDER BY sh.id DESC LIMIT ?
    `).all(...(status ? [status, limit] : [limit]));
  });
}

module.exports = { registerShiftHandlers };
