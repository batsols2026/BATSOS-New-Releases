const { ipcMain } = require('electron');
const bcrypt = require('bcryptjs');
const { getDb } = require('../database');
const logger = require('../logger');
const config = require('../config-loader');
const { setSessionUser, clearSession } = require('../session');

// Brute-force protection. attempted_at is SQLite datetime('now') text, so the window is
// computed in SQL too (comparing it with a JS ISO string never matched on the same day).
// Only failures since the last successful login count.
function checkLoginAttempts(userId) {
  const db = getDb();
  const { maxFailures, lockoutMinutes } = config.security.loginAttempts;
  const row = db.prepare(`
    SELECT COUNT(*) AS count, MIN(attempted_at) AS oldest FROM login_attempts
    WHERE user_id = ? AND success = 0 AND attempted_at > datetime('now', ?)
      AND id > COALESCE((SELECT MAX(id) FROM login_attempts WHERE user_id = ? AND success = 1), 0)
  `).get(userId, `-${lockoutMinutes} minutes`, userId);

  if (row.count >= maxFailures) {
    const unlockAt = new Date(row.oldest.replace(' ', 'T') + 'Z').getTime() + lockoutMinutes * 60 * 1000;
    const minutesLeft = Math.max(1, Math.ceil((unlockAt - Date.now()) / 60000));
    return { locked: true, minutesLeft };
  }
  return { locked: false };
}

function logLoginAttempt(userId, success) {
  const db = getDb();
  db.prepare('INSERT INTO login_attempts (user_id, success) VALUES (?, ?)').run(userId, success ? 1 : 0);
}

const ROLES = ['admin', 'manager', 'cashier'];

function validPin(pin) {
  return new RegExp(`^\\d{${config.security.pinLength}}$`).test(String(pin || ''));
}

// Shared by auth:* handlers and the Staff module. Throws on invalid input.
async function createUser(db, { name, pin, role }) {
  if (!name || !String(name).trim()) throw new Error('Name is required.');
  if (!validPin(pin)) throw new Error(`PIN must be exactly ${config.security.pinLength} digits.`);
  if (!ROLES.includes(role)) throw new Error('Invalid role.');
  const pinHash = await bcrypt.hash(String(pin), 10);
  const res = db.prepare('INSERT INTO users (name, pin_hash, role) VALUES (?, ?, ?)').run(String(name).trim(), pinHash, role);
  logger.log('Auth', `Created user: ${name} with role: ${role}`);
  return res.lastInsertRowid;
}

function assertNotLastAdmin(db, userId, nextRole, nextActive) {
  const current = db.prepare('SELECT role, active FROM users WHERE id = ?').get(userId);
  if (!current || current.role !== 'admin' || !current.active) return;
  if (nextRole === 'admin' && nextActive) return;
  const admins = db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND active = 1").get().c;
  if (admins <= 1) throw new Error('Cannot remove or demote the only remaining admin.');
}

async function updateUser(db, { userId, name, pin, role }) {
  if (!name || !String(name).trim()) throw new Error('Name is required.');
  if (!ROLES.includes(role)) throw new Error('Invalid role.');
  if (pin && !validPin(pin)) throw new Error(`PIN must be exactly ${config.security.pinLength} digits.`);
  assertNotLastAdmin(db, userId, role, true);
  if (pin) {
    const pinHash = await bcrypt.hash(String(pin), 10);
    db.prepare('UPDATE users SET name = ?, pin_hash = ?, role = ?, active = 1 WHERE id = ?').run(String(name).trim(), pinHash, role, userId);
  } else {
    db.prepare('UPDATE users SET name = ?, role = ?, active = 1 WHERE id = ?').run(String(name).trim(), role, userId);
  }
}

function deactivateUser(db, userId) {
  assertNotLastAdmin(db, userId, null, false);
  db.prepare('UPDATE users SET active = 0 WHERE id = ?').run(userId);
}

function registerAuthHandlers() {
  /**
   * auth:login
   * payload: { userId, pin }
   * Rate-limited to 5 failed attempts per 5 minutes
   */
  ipcMain.handle('auth:login', async (_, { userId, pin } = {}) => {
    try {
      const db = getDb();
      clearSession();

      const user = db.prepare('SELECT id, name, role, pin_hash FROM users WHERE id = ? AND active = 1').get(userId);
      if (!user) {
        logger.log('Auth', 'User not found:', userId);
        return { success: false, error: 'User not found.' };
      }

      const lockStatus = checkLoginAttempts(user.id);
      if (lockStatus.locked) {
        logger.warn('Auth', `Account locked for user ${user.id} due to too many failed attempts`);
        return { success: false, error: `Too many wrong PINs. Try again in ${lockStatus.minutesLeft} minute${lockStatus.minutesLeft === 1 ? '' : 's'}.` };
      }

      if (!user.pin_hash) {
        logLoginAttempt(user.id, 0);
        logger.log('Auth', 'User has no PIN hash set:', user.id);
        return { success: false, error: 'User PIN not configured.' };
      }

      const pinStr = String(pin ?? '').trim();
      if (!pinStr || pinStr.length !== config.security.pinLength) {
        logLoginAttempt(user.id, 0);
        return { success: false, error: `PIN must be ${config.security.pinLength} digits.` };
      }

      const match = await bcrypt.compare(pinStr, user.pin_hash);
      logLoginAttempt(user.id, match ? 1 : 0);
      logger.log('Auth', `PIN comparison for user ${user.id}:`, match ? 'SUCCESS' : 'FAILED');

      if (match) {
        const { pin_hash, ...safeUser } = user;
        setSessionUser(user.id);

        // Log LOGIN activity
        try {
          const storeName = db.prepare('SELECT name FROM store_settings LIMIT 1').get()?.name || 'Unknown';
          db.prepare(
            'INSERT INTO activity_logs (licenseKey, storeName, action, timestamp, details) VALUES (?, ?, ?, ?, ?)'
          ).run(
            'local',
            storeName,
            'LOGIN',
            new Date().toISOString(),
            JSON.stringify({ userId: user.id, userName: user.name, role: user.role })
          );
        } catch (logErr) {
        }

        return { success: true, user: safeUser };
      } else {
        return { success: false, error: 'Invalid PIN.' };
      }
    } catch (e) {
      logger.error('Auth', 'Login error:', e);
      return { success: false, error: 'Login error: ' + e.message };
    }
  });

  ipcMain.handle('auth:logout', () => {
    clearSession();
    return { success: true };
  });

  /**
   * auth:get-users
   * Returns list of users for the login screen selection
   */
  ipcMain.handle('auth:get-users', async () => {
    try {
      const db = getDb();
      const users = db.prepare('SELECT id, name, role FROM users WHERE active = 1 ORDER BY name ASC').all();
      return { success: true, users };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  /**
   * auth:create-user
   * payload: { name, pin, role }
   */
  ipcMain.handle('auth:create-user', async (_, { name, pin, role } = {}) => {
    try {
      const db = getDb();
      const userId = await createUser(db, { name, pin, role });
      db.prepare(`INSERT INTO staff (name, designation, user_id) VALUES (?, ?, ?)`)
        .run(String(name).trim(), role === 'admin' ? 'Owner / Admin' : role === 'manager' ? 'Manager' : 'Cashier', userId);
      return { success: true };
    } catch (e) {
      logger.error('Auth', 'Create user error:', e);
      return { success: false, error: e.message };
    }
  });

  ipcMain.handle('auth:update-user', async (_, { userId, name, pin, role }) => {
    try {
      await updateUser(getDb(), { userId, name, pin, role });
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  // Soft delete (deactivate) so transactions remain linked to the user
  ipcMain.handle('auth:delete-user', async (_, { userId } = {}) => {
    try {
      const db = getDb();
      deactivateUser(db, userId);
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });
}

module.exports = { registerAuthHandlers, createUser, updateUser, deactivateUser, validPin };
