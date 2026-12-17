// Role-based access. Admin always has every permission.
// Keep the key list in sync with src/renderer/utils/permissions.js
const MODULE_KEYS = ['reports', 'inventory', 'ledger', 'staff', 'settings'];
const ACTION_KEYS = [
  'void_sale', 'refund', 'discount', 'credit_sale', 'manage_products',
  'adjust_stock', 'view_cost_profit', 'attendance', 'payroll', 'shift_close_others',
];
const ALL_KEYS = [...MODULE_KEYS, ...ACTION_KEYS];
const CASHIER_FORBIDDEN = ['settings', 'payroll'];

function buildDefaultPermissions(cashierAccessJson) {
  let cashierModules = ['ledger'];
  try {
    const parsed = JSON.parse(cashierAccessJson || '["ledger"]');
    if (Array.isArray(parsed)) cashierModules = parsed.filter(k => MODULE_KEYS.includes(k));
  } catch (e) {}

  return {
    manager: ALL_KEYS.filter(k => k !== 'settings' && k !== 'payroll'),
    cashier: [...new Set([...cashierModules, 'discount', 'credit_sale'])].filter(k => !CASHIER_FORBIDDEN.includes(k)),
  };
}

function getRolePermissions(db) {
  const row = db.prepare('SELECT role_permissions, cashier_access FROM store_settings WHERE id = 1').get();
  try {
    const parsed = JSON.parse(row?.role_permissions || '');
    if (parsed && Array.isArray(parsed.manager) && Array.isArray(parsed.cashier)) return parsed;
  } catch (e) {}
  return buildDefaultPermissions(row?.cashier_access);
}

function sanitizePermissions(perms) {
  const clean = (list, forbidden = []) =>
    [...new Set((Array.isArray(list) ? list : []).filter(k => ALL_KEYS.includes(k) && !forbidden.includes(k)))];
  return { manager: clean(perms?.manager), cashier: clean(perms?.cashier, CASHIER_FORBIDDEN) };
}

function roleHas(db, role, key) {
  if (role === 'admin') return true;
  const perms = getRolePermissions(db);
  return Array.isArray(perms[role]) && perms[role].includes(key);
}

module.exports = { MODULE_KEYS, ACTION_KEYS, ALL_KEYS, buildDefaultPermissions, getRolePermissions, sanitizePermissions, roleHas };
