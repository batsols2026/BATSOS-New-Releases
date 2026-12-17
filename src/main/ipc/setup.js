const { ipcMain } = require('electron');
const bcrypt = require('bcryptjs');
const { getDb } = require('../database');
const { buildDefaultPermissions } = require('../permissions');
const config = require('../config-loader');
const { validPin } = require('./auth');

function registerSetupHandlers() {
  ipcMain.handle('setup:getStatus', async () => {
    try {
      const db = getDb();
      const row = db.prepare('SELECT setup_complete FROM store_settings WHERE id = 1').get();
      return { needsSetup: !row || row.setup_complete !== 1 };
    } catch (e) {
      return { needsSetup: true };
    }
  });

  ipcMain.handle('setup:complete', async (_, payload) => {
    const {
      storeName, address, phone, province, region, country, adminName, adminPin, categories,
      cashTaxRate, cardTaxRate, businessType, allowCredit, allowPartialPayments, customerTerm,
      currencyCode, taxLabel, taxIdLabel, taxId2Label, invoicePrefix, ntn, strn, receiptFooter,
    } = payload || {};
    const db = getDb();
    try {
      // Public channel (runs before anyone can log in), so it must only ever work once:
      // otherwise anyone at the till could create a new admin account.
      const done = db.prepare('SELECT setup_complete FROM store_settings WHERE id = 1').get()?.setup_complete === 1;
      const hasUsers = db.prepare('SELECT COUNT(*) AS c FROM users').get().c > 0;
      if (done || hasUsers) return { success: false, error: 'Setup has already been completed.' };

      const pinStr = String(adminPin ?? '').trim();
      if (!validPin(pinStr)) {
        return { success: false, error: `PIN must be exactly ${config.security.pinLength} digits.` };
      }

      if (!adminName || !String(adminName).trim()) {
        return { success: false, error: 'Admin name is required.' };
      }
      if (!storeName || !String(storeName).trim()) {
        return { success: false, error: 'Store name is required.' };
      }

      db.transaction(() => {
        const regionValue = region || province || '';
        db.prepare(`
          UPDATE store_settings SET
            name = ?, address = ?, phone = ?, province = ?, region = ?, country = ?,
            cash_tax_rate = ?, card_tax_rate = ?, setup_complete = 1,
            business_type = ?, allow_credit = ?, allow_partial_payments = ?, customer_term = ?,
            currency_code = ?, tax_label = ?, tax_id_label = ?, tax_id2_label = ?, invoice_prefix = ?,
            role_permissions = COALESCE(role_permissions, ?), ntn = ?, strn = ?, receipt_footer = ?
          WHERE id = 1
        `).run(String(storeName).trim(), address || '', phone || '', regionValue, regionValue, country || '',
               cashTaxRate ?? 0, cardTaxRate ?? 0,
               businessType || 'retail', allowCredit ? 1 : 0, allowPartialPayments !== false ? 1 : 0, customerTerm || 'Customer',
               (currencyCode || 'USD').toUpperCase().slice(0, 3), taxLabel || 'Tax', taxIdLabel || 'Tax ID', taxId2Label || 'Reg. No.',
               invoicePrefix != null ? String(invoicePrefix).slice(0, 12) : 'INV-',
               JSON.stringify(buildDefaultPermissions('["ledger"]')), ntn || '', strn || '', receiptFooter || '');

        const pinHash = bcrypt.hashSync(pinStr, 10);
        const adminId = db.prepare('INSERT INTO users (name, pin_hash, role) VALUES (?, ?, ?)').run(adminName.trim(), pinHash, 'admin').lastInsertRowid;
        db.prepare('INSERT INTO staff (name, designation, user_id) VALUES (?, ?, ?)').run(adminName.trim(), 'Owner / Admin', adminId);

        db.prepare('DELETE FROM categories').run();
        const insertCat = db.prepare('INSERT INTO categories (name, active) VALUES (?, 1)');
        for (const cat of (categories || [])) {
          if (cat && cat.trim()) insertCat.run(cat.trim());
        }
      })();
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  ipcMain.handle('pos:getCategories', async () => {
    try {
      const db = getDb();
      const rows = db.prepare('SELECT name FROM categories WHERE active = 1 ORDER BY name ASC').all();
      return { success: true, categories: rows.map(r => r.name) };
    } catch (e) {
      return { success: true, categories: [] };
    }
  });

  ipcMain.handle('pos:addCategory', async (_, { name }) => {
    try {
      const db = getDb();
      const trimmed = (name || '').trim();
      if (!trimmed) return { success: false, error: 'Name is required.' };
      db.prepare('INSERT OR IGNORE INTO categories (name, active) VALUES (?, 1)').run(trimmed);
      db.prepare('UPDATE categories SET active = 1 WHERE name = ?').run(trimmed);
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  ipcMain.handle('pos:removeCategory', async (_, { name }) => {
    try {
      const db = getDb();
      db.prepare('UPDATE categories SET active = 0 WHERE name = ?').run(name);
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });
}

module.exports = { registerSetupHandlers };
