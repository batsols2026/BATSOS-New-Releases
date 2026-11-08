const { getDb } = require('../database');

/**
 * Ledger Engine: provides atomic, concurrency-safe helpers for ledger operations
 * Uses better-sqlite3 transactions via getDb().
 */

function createLedgerTransaction({ customerId, supplierId, saleId, paymentId, type, reference, amount, details, userId, method }) {
  const db = getDb();
  const tx = db.transaction(() => {
    const res = db.prepare(`INSERT INTO ledger_transactions (customer_id, supplier_id, sale_id, payment_id, type, reference, amount, details) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(customerId || null, supplierId || null, saleId || null, paymentId || null, type, reference || null, amount, details || null);

    const ledgerId = res.lastInsertRowid;

    // Update balances
    if (customerId) {
      if (['credit_sale', 'supplier_charge', 'adjustment_increase'].includes(type)) {
        db.prepare('UPDATE customers SET balance = balance + ? WHERE id = ?').run(amount, customerId);
      } else if (['partial_payment', 'full_payment', 'advance_deposit', 'installment_payment', 'adjustment_decrease'].includes(type)) {
        db.prepare('UPDATE customers SET balance = balance - ? WHERE id = ?').run(amount, customerId);
      }
      const balRow = db.prepare('SELECT balance FROM customers WHERE id = ?').get(customerId);
      const bal = balRow ? balRow.balance : null;
      db.prepare('UPDATE ledger_transactions SET balance_after = ? WHERE id = ?').run(bal, ledgerId);
    }

    if (supplierId) {
      if (type === 'supplier_purchase') db.prepare('UPDATE suppliers SET balance = balance + ? WHERE id = ?').run(amount, supplierId);
      if (type === 'supplier_payment') db.prepare('UPDATE suppliers SET balance = MAX(0, balance - ?) WHERE id = ?').run(amount, supplierId);
    }

    // Create a payments row where relevant
    if (['partial_payment', 'full_payment', 'advance_deposit', 'supplier_payment', 'installment_payment'].includes(type)) {
      db.prepare('INSERT INTO payments (customer_id, supplier_id, amount, method, cashier_id, notes) VALUES (?, ?, ?, ?, ?, ?)')
        .run(customerId || null, supplierId || null, amount, method || 'cash', userId || null, details || null);
    }

    // Audit
    db.prepare('INSERT INTO audit_logs (user_id, action, context) VALUES (?, ?, ?)').run(userId || null, 'ledger:create', JSON.stringify({ ledgerId, type, amount }));

    return ledgerId;
  });

  try {
    return { success: true, data: tx() };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

function allocatePayment({ paymentId, allocations }) {
  const db = getDb();
  const tx = db.transaction(() => {
    for (const alloc of allocations) {
      db.prepare('INSERT INTO payment_allocations (payment_id, ledger_transaction_id, amount) VALUES (?, ?, ?)')
        .run(paymentId, alloc.ledger_transaction_id, alloc.amount);
      // Additional allocation logic could update ledger transaction statuses or allocation totals
    }
    db.prepare('INSERT INTO audit_logs (user_id, action, context) VALUES (?, ?, ?)').run(null, 'payment:allocated', JSON.stringify({ paymentId, allocations }));
  });

  try { tx(); return { success: true }; }
  catch (e) { return { success: false, error: e.message }; }
}

function reverseLedgerTransaction({ ledgerId, reason, userId }) {
  const db = getDb();
  const tx = db.transaction(() => {
    const t = db.prepare('SELECT * FROM ledger_transactions WHERE id = ?').get(ledgerId);
    if (!t) throw new Error('Ledger transaction not found');

    // Insert reversal transaction
    const revType = `reversal:${t.type}`;
    db.prepare('INSERT INTO ledger_transactions (customer_id, supplier_id, sale_id, payment_id, type, reference, amount, details) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(t.customer_id, t.supplier_id, t.sale_id, t.payment_id, revType, t.reference, -t.amount, `Reversal: ${reason}`);

    // Adjust balances
    if (t.customer_id) {
      db.prepare('UPDATE customers SET balance = balance - ? WHERE id = ?').run(t.amount, t.customer_id);
    }
    if (t.supplier_id) {
      db.prepare('UPDATE suppliers SET balance = balance - ? WHERE id = ?').run(t.amount, t.supplier_id);
    }

    db.prepare('INSERT INTO audit_logs (user_id, action, context) VALUES (?, ?, ?)').run(userId || null, 'ledger:reversed', JSON.stringify({ ledgerId, reason }));
  });

  try { tx(); return { success: true }; }
  catch (e) { return { success: false, error: e.message }; }
}

module.exports = { createLedgerTransaction, allocatePayment, reverseLedgerTransaction };
