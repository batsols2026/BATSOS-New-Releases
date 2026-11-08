const { ipcMain } = require('electron');
const bcrypt = require('bcryptjs');
const { getDb } = require('../database');
const logger = require('../logger');
const config = require('../config-loader');

// Check for brute-force attacks
function checkLoginAttempts(userId) {
  const db = getDb();
  const fiveMinutesAgo = new Date(Date.now() - config.security.loginAttempts.lockoutMinutes * 60 * 1000).toISOString();
  const recentFailed = db.prepare(`
    SELECT COUNT(*) as count FROM login_attempts
    WHERE user_id = ? AND attempted_at > ? AND success = 0
  `).get(userId, fiveMinutesAgo);

  if (recentFailed.count >= config.security.loginAttempts.maxFailures) {
    const minutesLeft = config.security.loginAttempts.lockoutMinutes;
    return { locked: true, minutesLeft };
  }
  return { locked: false };
}

function logLoginAttempt(userId, success) {
  const db = getDb();
  db.prepare('INSERT INTO login_attempts (user_id, success) VALUES (?, ?)').run(userId, success ? 1 : 0);
}

function registerAuthHandlers() {
  /**
   * auth:check-db
   * Debug handler to verify database state
   */
  ipcMain.handle('auth:check-db', async () => {
    try {
      const db = getDb();
      const users = db.prepare('SELECT id, name, role, pin_hash FROM users').all();
      logger.log('Auth', 'Users in database:', users.map(u => ({ id: u.id, name: u.name, role: u.role, pinHashLen: u.pin_hash ? u.pin_hash.length : 0 })));
      return { success: true, userCount: users.length, users: users.map(u => ({ id: u.id, name: u.name, role: u.role, hasPin: !!u.pin_hash })) };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  /**
   * auth:login
   * payload: { userId, pin }
   * Rate-limited to 5 failed attempts per 5 minutes
   */
  ipcMain.handle('auth:login', async (_, { userId, pin }) => {
    try {
      const db = getDb();

      // Check rate limiting
      const lockStatus = checkLoginAttempts(userId);
      if (lockStatus.locked) {
        logger.warn('Auth', `Account locked for user ${userId} due to too many failed attempts`);
        return { success: false, error: `Account locked. Try again in ${lockStatus.minutesLeft} minutes.` };
      }

      const user = db.prepare('SELECT id, name, role, pin_hash FROM users WHERE id = ? AND active = 1').get(userId);

      if (!user) {
        logLoginAttempt(userId, 0);
        logger.log('Auth', 'User not found:', userId);
        return { success: false, error: 'User not found.' };
      }

      if (!user.pin_hash) {
        logLoginAttempt(userId, 0);
        logger.log('Auth', 'User has no PIN hash set:', userId);
        return { success: false, error: 'User PIN not configured.' };
      }

      const pinStr = String(pin).trim();
      if (!pinStr || pinStr.length !== config.security.pinLength) {
        logLoginAttempt(userId, 0);
        return { success: false, error: `PIN must be ${config.security.pinLength} digits.` };
      }

      const match = await bcrypt.compare(pinStr, user.pin_hash);
      logLoginAttempt(userId, match ? 1 : 0);
      logger.log('Auth', `PIN comparison for user ${userId}:`, match ? 'SUCCESS' : 'FAILED');

      if (match) {
        const { pin_hash, ...safeUser } = user;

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
  ipcMain.handle('auth:create-user', async (_, { name, pin, role }) => {
    try {
      const db = getDb();
      if (!name || !pin || pin.length < config.security.pinLength) {
        return { success: false, error: `Name and PIN (${config.security.pinLength}+ digits) are required.` };
      }
      if (!['admin', 'manager', 'cashier'].includes(role)) {
        return { success: false, error: 'Invalid role.' };
      }
      const pinHash = await bcrypt.hash(pin, 10);
      db.prepare('INSERT INTO users (name, pin_hash, role) VALUES (?, ?, ?)').run(name, pinHash, role);
      logger.log('Auth', `Created user: ${name} with role: ${role}`);
      return { success: true };
    } catch (e) {
      logger.error('Auth', 'Create user error:', e);
      return { success: false, error: e.message };
    }
  });

  /**
   * auth:update-user
   * payload: { userId, name, pin, role }
   */
  ipcMain.handle('auth:update-user', async (_, { userId, name, pin, role }) => {
    try {
      const db = getDb();
      if (!name) return { success: false, error: 'Name is required.' };
      if (!['admin', 'manager', 'cashier'].includes(role)) return { success: false, error: 'Invalid role.' };

      if (pin && pin.length >= 4) {
        const pinHash = await bcrypt.hash(pin, 10);
        db.prepare('UPDATE users SET name = ?, pin_hash = ?, role = ? WHERE id = ?').run(name, pinHash, role, userId);
      } else {
        db.prepare('UPDATE users SET name = ?, role = ? WHERE id = ?').run(name, role, userId);
      }
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  /**
   * auth:delete-user
   * Soft delete (deactivate) so transactions remain linked to the user
   */
  ipcMain.handle('auth:delete-user', async (_, { userId }) => {
    try {
      const db = getDb();
      // Check if it's the last admin
      const adminCount = db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'admin' AND active = 1").get().count;
      const user = db.prepare("SELECT role FROM users WHERE id = ?").get(userId);
      
      if (user?.role === 'admin' && adminCount <= 1) {
        return { success: false, error: 'Cannot delete the only remaining admin.' };
      }

      db.prepare('UPDATE users SET active = 0 WHERE id = ?').run(userId);
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });
}

module.exports = { registerAuthHandlers };
