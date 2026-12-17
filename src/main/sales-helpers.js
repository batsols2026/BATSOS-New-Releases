const { roleHas } = require('./permissions');
const { round3 } = require('./stock');

function nextInvoiceNumber(db) {
  const seqRow = db.prepare('SELECT id FROM fbr_sequence WHERE id = 1').get();
  if (!seqRow) db.prepare('INSERT INTO fbr_sequence (id, last_number) VALUES (1, 0)').run();
  db.prepare('UPDATE fbr_sequence SET last_number = last_number + 1 WHERE id = 1').run();
  const seqNum = db.prepare('SELECT last_number FROM fbr_sequence WHERE id = 1').get().last_number;
  const prefix = db.prepare('SELECT invoice_prefix FROM store_settings WHERE id = 1').get()?.invoice_prefix ?? 'INV-';
  return `${prefix}${String(seqNum).padStart(6, '0')}`;
}

function getOpenShiftId(db, userId) {
  if (!userId) return null;
  return db.prepare("SELECT id FROM shifts WHERE user_id = ? AND status = 'open' ORDER BY id DESC LIMIT 1").get(userId)?.id || null;
}

function getUserRole(db, userId) {
  return db.prepare('SELECT role FROM users WHERE id = ? AND active = 1').get(userId)?.role || null;
}

// Validates the sale against shift + role rules. Returns an error string or null.
// split = part paid now, rest on the customer's account (governed by allow_partial_payments).
function checkSaleAllowed(db, { cashierId, discount, usesCredit, split = false, taxRate, byCard = false }) {
  const role = getUserRole(db, cashierId);
  if (!role) return 'Unknown or inactive user.';
  const settings = db.prepare('SELECT require_shift, allow_credit, allow_partial_payments, cash_tax_rate, card_tax_rate FROM store_settings WHERE id = 1').get() || {};
  if (settings.require_shift && !getOpenShiftId(db, cashierId)) return 'Open a shift before making sales.';
  // Same rate the register picks: card rate for card sales, cash rate for everything else.
  const storeRate = Number((byCard ? settings.card_tax_rate : settings.cash_tax_rate) ?? 0);
  if (Number(taxRate) !== storeRate && !roleHas(db, role, 'settings')) {
    return `The tax rate for this sale is ${storeRate}%. Only staff with Settings access can change it.`;
  }
  if (discount > 0 && !roleHas(db, role, 'discount')) return 'You are not allowed to give discounts.';
  if (usesCredit && split && settings.allow_partial_payments === 0) return 'Split payments are turned off in settings.';
  if (usesCredit && !split && !settings.allow_credit) return 'Credit sales are turned off in settings.';
  if (usesCredit && !roleHas(db, role, 'credit_sale')) return 'You are not allowed to make credit sales.';
  return null;
}

// Prices a cart from the database. The renderer's prices and totals are only
// used to detect a stale cart; what is stored always comes from here.
// Returns { error } or { lines, subtotal, discount, taxRate, taxAmount, total }.
function priceSale(db, cart, { discount = 0, taxRate = 0 } = {}) {
  if (!Array.isArray(cart) || cart.length === 0) return { error: 'Cart is empty.' };
  const rate = Number(taxRate);
  if (!Number.isFinite(rate) || rate < 0 || rate > 100) return { error: 'Tax rate must be between 0 and 100.' };
  const disc = Number(discount || 0);
  if (!Number.isInteger(disc) || disc < 0) return { error: 'Invalid discount.' };

  const findVariant = db.prepare(`
    SELECT v.id, v.product_id, v.sale_price, p.name, p.allow_decimal
    FROM variants v JOIN products p ON p.id = v.product_id
    WHERE v.id = ? AND p.active = 1
  `);
  const lines = [];
  const seen = new Set();
  let subtotal = 0;
  for (const item of cart) {
    const v = item && findVariant.get(item.variant_id);
    if (!v) return { error: `"${item?.product_name || 'An item'}" is no longer available. Remove it and try again.` };
    if (seen.has(v.id)) return { error: `"${v.name}" is in the cart twice.` };
    seen.add(v.id);
    const qty = round3(item.quantity);
    if (!(qty > 0) || qty > 1e6) return { error: `Invalid quantity for ${v.name}.` };
    if (!v.allow_decimal && !Number.isInteger(qty)) return { error: `${v.name} is sold in whole units only.` };
    if (Number(item.price) !== v.sale_price) return { error: `The price of ${v.name} has changed. Remove it and add it again.` };
    const lineTotal = Math.round(v.sale_price * qty);
    subtotal += lineTotal;
    lines.push({
      product_id: v.product_id,
      variant_id: v.id,
      product_name: v.name,
      variant_desc: String(item.variant_desc || '').slice(0, 200),
      quantity: qty,
      price: v.sale_price,
      line_total: lineTotal,
    });
  }
  if (disc > subtotal) return { error: 'Discount cannot be more than the subtotal.' };
  const taxAmount = Math.round((subtotal - disc) * rate / 100);
  return { lines, subtotal, discount: disc, taxRate: rate, taxAmount, total: subtotal - disc + taxAmount };
}

module.exports = { nextInvoiceNumber, getOpenShiftId, getUserRole, checkSaleAllowed, priceSale };
