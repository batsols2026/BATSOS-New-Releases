const { ipcMain } = require('electron');
const { getDb } = require('../database');
const { roleHas } = require('../permissions');
const { applyStockChange, round3 } = require('../stock');
const { getOpenShiftId } = require('../sales-helpers');

const fail = (message) => Object.assign(new Error(message), { expected: true });

// Ratio of what the customer actually paid to the sum of line totals
// (folds in the sale-level discount and tax so refunds match the receipt).
function paidFactor(db, sale) {
  const lines = db.prepare('SELECT COALESCE(SUM(line_total), 0) AS t FROM sale_items WHERE sale_id = ?').get(sale.id).t;
  return lines > 0 ? sale.total / lines : 1;
}

function loadSaleForReturn(db, saleId) {
  const sale = db.prepare(`
    SELECT s.*, u.name AS cashier_name, c.name AS customer_name
    FROM sales s
    LEFT JOIN users u ON u.id = s.cashier_id
    LEFT JOIN customers c ON c.id = s.customer_id
    WHERE s.id = ?
  `).get(saleId);
  if (!sale) return null;
  const factor = paidFactor(db, sale);
  const items = db.prepare(`
    SELECT si.*,
           COALESCE((SELECT SUM(ri.quantity) FROM sale_return_items ri WHERE ri.sale_item_id = si.id), 0) AS returned_qty
    FROM sale_items si WHERE si.sale_id = ?
  `).all(saleId).map(i => ({
    ...i,
    returned_qty: round3(i.returned_qty),
    returnable_qty: round3(i.quantity - i.returned_qty),
    refund_per_unit: Math.round(i.unit_price * factor),
  }));
  const returns = db.prepare(`
    SELECT r.*, u.name AS user_name FROM sale_returns r LEFT JOIN users u ON u.id = r.user_id
    WHERE r.sale_id = ? ORDER BY r.id DESC
  `).all(saleId);
  const refunded = returns.reduce((s, r) => s + r.total, 0);
  return { sale, items, returns, refunded, factor };
}

function registerReturnHandlers(ipcHandlers = {}) {
  const handle = (channel, fn) => {
    const h = async (_, payload = {}) => {
      try {
        return { success: true, data: await fn(getDb(), payload) };
      } catch (e) {
        if (!e.expected) console.error('[RETURNS]', e);
        return { success: false, error: e.message };
      }
    };
    ipcMain.handle(channel, h);
    if (ipcHandlers) ipcHandlers[channel] = h;
  };

  handle('returns:findSale', (db, { query, saleId }) => {
    let id = saleId;
    if (!id) {
      const q = String(query || '').trim();
      if (!q) throw fail('Enter an invoice number.');
      const exact = db.prepare('SELECT id FROM sales WHERE invoice_number = ? COLLATE NOCASE').get(q);
      const loose = exact || db.prepare("SELECT id FROM sales WHERE invoice_number LIKE ? ORDER BY id DESC LIMIT 1").get(`%${q}`);
      id = loose?.id;
    }
    const result = id ? loadSaleForReturn(db, id) : null;
    if (!result) throw fail('Invoice not found.');
    if (result.sale.status === 'voided') throw fail('This sale was voided - nothing to return.');
    return result;
  });

  handle('returns:list', (db, { saleId, start, end }) => {
    if (saleId) return loadSaleForReturn(db, saleId)?.returns || [];
    const params = [];
    let where = '1=1';
    if (start && end) { where = "DATE(r.created_at, 'localtime') BETWEEN DATE(?) AND DATE(?)"; params.push(start, end); }
    return db.prepare(`
      SELECT r.*, s.invoice_number, u.name AS user_name
      FROM sale_returns r JOIN sales s ON s.id = r.sale_id LEFT JOIN users u ON u.id = r.user_id
      WHERE ${where} ORDER BY r.id DESC LIMIT 500
    `).all(...params);
  });

  handle('returns:create', (db, { actorId, saleId, items, refundMethod, reason }) => {
    const actor = db.prepare('SELECT id, role FROM users WHERE id = ? AND active = 1').get(actorId);
    if (!actor || !roleHas(db, actor.role, 'refund')) throw fail('You are not allowed to process returns.');
    if (!['cash', 'card', 'credit'].includes(refundMethod)) throw fail('Choose how to refund the customer.');

    const loaded = loadSaleForReturn(db, saleId);
    if (!loaded) throw fail('Sale not found.');
    const { sale } = loaded;
    if (sale.status === 'voided') throw fail('This sale was voided - nothing to return.');
    if (refundMethod === 'credit' && !sale.customer_id) throw fail('Credit refunds need a sale linked to a customer.');

    const byId = new Map(loaded.items.map(i => [i.id, i]));
    const lines = [];
    for (const it of (items || [])) {
      const qty = round3(it.quantity);
      if (!(qty > 0)) continue;
      const src = byId.get(it.saleItemId);
      if (!src) throw fail('Item does not belong to this sale.');
      if (qty > src.returnable_qty + 1e-9) throw fail(`Only ${src.returnable_qty} of "${src.product_name}" can still be returned.`);
      lines.push({ src, qty, amount: Math.round(src.unit_price * qty * loaded.factor) });
    }
    if (lines.length === 0) throw fail('Select at least one item to return.');

    // Never refund more than was paid for the sale overall
    const total = Math.min(lines.reduce((s, l) => s + l.amount, 0), sale.total - loaded.refunded);
    if (total <= 0) throw fail('This sale has already been fully refunded.');

    return db.transaction(() => {
      const nextId = (db.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM sale_returns').get().m || 0) + 1;
      const returnNumber = `RTN-${String(nextId).padStart(6, '0')}`;
      const shiftId = getOpenShiftId(db, actor.id);

      const returnId = db.prepare(`
        INSERT INTO sale_returns (sale_id, return_number, user_id, shift_id, refund_method, total, reason)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(sale.id, returnNumber, actor.id, shiftId, refundMethod, total, reason || '').lastInsertRowid;

      const insertItem = db.prepare('INSERT INTO sale_return_items (return_id, sale_item_id, variant_id, quantity, amount) VALUES (?, ?, ?, ?, ?)');
      for (const l of lines) {
        insertItem.run(returnId, l.src.id, l.src.variant_id, l.qty, l.amount);
        if (l.src.variant_id) {
          applyStockChange(db, { variantId: l.src.variant_id, delta: l.qty, reason: 'return', reference: returnNumber, userId: actor.id });
        }
      }

      const note = `${returnNumber} for ${sale.invoice_number}`;
      if (refundMethod === 'cash') {
        db.prepare("INSERT INTO cash_flow_entries (type, amount, source, notes) VALUES ('outgoing', ?, 'Cash Refund', ?)").run(total, note);
      } else if (refundMethod === 'card') {
        db.prepare("INSERT INTO cash_flow_entries (type, amount, source, notes) VALUES ('outgoing', ?, 'Card Refund', ?)").run(total, note);
      } else {
        db.prepare('UPDATE customers SET balance = balance - ? WHERE id = ?').run(total, sale.customer_id);
        db.prepare('INSERT INTO khata_transactions (customer_id, amount, cashier_id, notes) VALUES (?, ?, ?, ?)')
          .run(sale.customer_id, total, actor.id, `Return credit - ${note}`);
      }

      db.prepare('INSERT INTO audit_logs (user_id, action, context) VALUES (?, ?, ?)')
        .run(actor.id, 'sale:return', JSON.stringify({ saleId: sale.id, returnNumber, total, refundMethod }));

      return { returnId, returnNumber, total };
    })();
  });
}

module.exports = { registerReturnHandlers };
