// Single entry point for every stock change so on-hand quantities and the
// stock_movements audit trail can never drift apart. Must run inside the
// caller's transaction.
const round3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000;

function applyStockChange(db, { variantId, delta, reason, reference = null, userId = null, notes = null, clampAtZero = false }) {
  const change = round3(delta);
  if (!variantId || change === 0) return null;

  const row = db.prepare('SELECT stock_qty, product_id FROM variants WHERE id = ?').get(variantId);
  if (!row) return null;

  const current = round3(row.stock_qty);
  let next = round3(current + change);
  if (clampAtZero && next < 0) next = 0;
  const applied = round3(next - current);

  db.prepare('UPDATE variants SET stock_qty = ? WHERE id = ?').run(next, variantId);
  db.prepare(`
    INSERT INTO stock_movements (variant_id, product_id, change_qty, balance_after, reason, reference, notes, user_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(variantId, row.product_id, applied, next, reason, reference, notes, userId || null);

  return next;
}

module.exports = { applyStockChange, round3 };
