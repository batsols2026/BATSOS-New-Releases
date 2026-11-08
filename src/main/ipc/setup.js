const { ipcMain } = require('electron');
const bcrypt = require('bcryptjs');
const { getDb } = require('../database');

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
    const { storeName, address, phone, province, adminName, adminPin, categories, cashTaxRate, cardTaxRate, businessType, allowCredit, allowPartialPayments, customerTerm } = payload;
    const db = getDb();
    try {
      // Validate PIN
      const pinStr = String(adminPin).trim();
      if (!pinStr || pinStr.length !== 4 || !/^\d{4}$/.test(pinStr)) {
        return { success: false, error: 'PIN must be exactly 4 digits.' };
      }

      db.transaction(() => {
        db.prepare(`
          UPDATE store_settings SET
            name = ?, address = ?, phone = ?, province = ?,
            cash_tax_rate = ?, card_tax_rate = ?, setup_complete = 1,
            business_type = ?, allow_credit = ?, allow_partial_payments = ?, customer_term = ?
          WHERE id = 1
        `).run(storeName, address || '', phone || '', province || 'Punjab', cashTaxRate ?? 16, cardTaxRate ?? 5,
               businessType || 'retail', allowCredit ? 1 : 0, allowPartialPayments !== false ? 1 : 0, customerTerm || 'Customer');

        const pinHash = bcrypt.hashSync(pinStr, 10);
        db.prepare('INSERT INTO users (name, pin_hash, role) VALUES (?, ?, ?)').run(adminName.trim(), pinHash, 'admin');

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
