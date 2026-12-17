// Authorisation for every IPC channel, in one table.
//
// access:
//   public - callable before login (setup wizard, login screen, licence activation)
//   login  - any logged-in, active user
//   perm   - logged-in user whose role holds `key` (admin always does)
//   admin  - logged-in admin
// actor: payload field(s) that name the acting user. The guard overwrites them with the
//   logged-in user's id, so the renderer cannot act as someone else.
//
// A channel missing from this table is refused (and reported by the test suite).
const { getDb } = require('./database');
const { roleHas } = require('./permissions');
const { getSessionUserId, clearSession } = require('./session');
const { isLicenceBlocking } = require('./ipc/cloud');

const PUBLIC = { access: 'public' };
const LOGIN = { access: 'login' };
const login = (actor) => ({ access: 'login', actor });
const perm = (key, actor) => ({ access: 'perm', key, actor });
const admin = (actor) => ({ access: 'admin', actor });

const POLICY = {
  // Before login
  'setup:getStatus': PUBLIC,
  'setup:complete': PUBLIC, // refuses once setup is done
  'auth:login': PUBLIC,
  'auth:logout': PUBLIC,
  'auth:get-users': PUBLIC,
  'reports:store-settings': PUBLIC,
  'app:get-version': PUBLIC,
  'app:relaunch': PUBLIC,
  'cloud:validate-on-startup': PUBLIC,
  'cloud:activate-license': PUBLIC,

  // Register / any logged-in user
  'pos:getCatalog': LOGIN,
  'pos:getCategories': LOGIN,
  'pos:searchCustomers': LOGIN,
  'pos:createCustomer': LOGIN,
  'pos:submitSale': login('cashierId'),
  'pos:recordPartialSale': login('cashierId'),
  'reports:reprint-receipt': LOGIN,
  'sales:void': LOGIN, // authorised by an admin/manager PIN inside the handler
  'print:silent': LOGIN,
  'print:get-printers': LOGIN,
  'shifts:getCurrent': login('userId'),
  'shifts:open': login('userId'),
  'shifts:close': login('actorId'),
  'shifts:summary': LOGIN,
  'returns:findSale': perm('refund'),
  'returns:create': login('actorId'), // handler checks the 'refund' permission
  'cloud:get-status': LOGIN,
  'cloud:get-grace-period': LOGIN,
  'cloud:get-license-info': LOGIN,
  'cloud:get-license-status-simple': LOGIN,
  'app:get-update-status': LOGIN,
  'app:check-update': LOGIN,
  'app:download-update': LOGIN,
  'app:install-update': LOGIN,
  'app:open-external': LOGIN,
  'billing:get': LOGIN,
  'billing:createInvoice': LOGIN,
  'billing:submitProof': LOGIN,

  // Reports
  'reports:daily-summary': perm('reports'),
  'reports:sales-history': perm('reports'),
  'reports:top-products': perm('reports'),
  'reports:cashier-performance': perm('reports'),
  'reports:gst-summary': perm('reports'),
  'reports:export-pdf': perm('reports'),
  'reports:export-csv': perm('reports'),
  'reports:get-cashiers': perm('reports'),
  'returns:list': perm('reports'),
  'shifts:list': perm('reports'),

  // Inventory
  'pos:saveProduct': perm('manage_products', 'userId'),
  'pos:deleteProduct': perm('manage_products'),
  'pos:importCatalog': perm('manage_products'),
  'pos:exportCatalog': perm('inventory'),
  'pos:adjustStock': perm('adjust_stock', 'userId'),
  'pos:getStockHistory': perm('inventory'),
  'pos:getInventoryValue': perm('inventory'),

  // Ledger
  'pos:receiveKhataPayment': perm('ledger', 'cashierId'),
  'pos:getCustomerHistory': perm('ledger'),
  'pos:getCustomerSummary': perm('ledger'),
  'pos:getLedgerOverview': perm('ledger'),
  'pos:getLedgerOverviewFiltered': perm('ledger'),
  'pos:setCreditLimit': perm('ledger'),
  'pos:createInstallment': perm('ledger'),
  'pos:getInstallments': perm('ledger'),
  'pos:createSupplier': perm('ledger'),
  'pos:getSuppliers': perm('ledger'),
  'pos:getSupplierLedger': perm('ledger'),
  'pos:getSupplierHistory': perm('ledger'),
  'pos:recordSupplierPayment': perm('ledger', 'cashierId'),
  'pos:recordBulkPurchase': perm('ledger', 'cashierId'),
  'pos:getBulkPurchaseHistory': perm('ledger'),
  'pos:recordExpense': perm('ledger', 'cashierId'),
  'pos:getCashFlowEntries': perm('ledger'),
  'pos:getCashFlowSummary': perm('ledger'),
  'pos:getRecentLedgerActivity': perm('ledger'),
  'pos:getAgingReport': perm('ledger'),
  'pos:getSupplierAging': perm('ledger'),
  'pos:generateCustomerStatement': perm('ledger'),
  'pos:getReceivablesDetail': perm('ledger'),
  'pos:getPayablesDetail': perm('ledger'),

  // Staff (handlers check staff / attendance / payroll for the actor)
  'staff:list': login('actorId'),
  'staff:save': login('actorId'),
  'staff:setActive': login('actorId'),
  'staff:setAccess': login('actorId'),
  'attendance:getDay': login('actorId'),
  'attendance:mark': login('actorId'),
  'attendance:month': login('actorId'),
  'leaves:list': login('actorId'),
  'leaves:save': login('actorId'),
  'leaves:decide': login('actorId'),
  'payroll:get': login('actorId'),
  'payroll:record': login('actorId'),
  'staff:payments': login('actorId'),

  // Settings
  'settings:save-store': perm('settings'),
  'pos:addCategory': perm('settings'),
  'pos:removeCategory': perm('settings'),
  'backup:status': perm('settings'),
  'backup:create': perm('settings'),
  'backup:open-folder': perm('settings'),
  'backup:cloud-list': perm('settings'),
  'backup:cloud-download': perm('settings'),
  'backup:delete': admin(), // also needs an admin PIN
  'backup:restore': admin(), // also needs an admin PIN
  'settings:save-permissions': admin('userId'),
  'settings:reset-database': admin(),
  'settings:reset-full-database': admin(),
  'auth:create-user': admin(),
  'auth:update-user': admin(),
  'auth:delete-user': admin(),
};

// Still allowed while the licence is suspended, revoked, expired or missing: licence and
// billing screens, updates, and backups (the shop's data stays theirs).
const LICENCE_FREE = /^(cloud|billing|app):/;
const LICENCE_FREE_CHANNELS = new Set(['backup:status', 'backup:create', 'backup:open-folder']);

const deny = (error) => ({ success: false, error, denied: true });

function isTrustedSender(event, { isPackaged, devOrigin }) {
  const url = event?.senderFrame?.url;
  // No frame: dev HTTP bridge or tests. Never accepted in the installed app.
  if (!url) return !isPackaged;
  if (url.startsWith('file://')) return true;
  return !isPackaged && !!devOrigin && url.startsWith(devOrigin);
}

// Returns null when allowed, otherwise the denial response.
function authorize(channel, event, payload, opts) {
  const policy = POLICY[channel];
  if (!policy) {
    console.error(`[IPC] No access policy for "${channel}" - call refused`);
    return deny('This action is not available.');
  }
  if (!isTrustedSender(event, opts)) return deny('Request refused.');
  if (policy.access === 'public') return null;

  const userId = getSessionUserId();
  const user = userId ? getDb().prepare('SELECT id, role FROM users WHERE id = ? AND active = 1').get(userId) : null;
  if (!user) {
    clearSession();
    return deny('Please log in again.');
  }
  if (policy.access === 'admin' && user.role !== 'admin') return deny('Only an admin can do this.');
  if (policy.access === 'perm' && !roleHas(getDb(), user.role, policy.key)) return deny('You do not have permission for this action.');
  if (isLicenceBlocking() && !LICENCE_FREE.test(channel) && !LICENCE_FREE_CHANNELS.has(channel)) {
    return deny('This shop\'s licence is not active. Ask the owner to renew it.');
  }

  if (policy.actor && payload && typeof payload === 'object') {
    for (const field of [].concat(policy.actor)) payload[field] = user.id;
  }
  return null;
}

function guard(channel, handler, opts) {
  return (event, ...args) => {
    const refusal = authorize(channel, event, args[0], opts);
    if (refusal) return refusal;
    return handler(event, ...args);
  };
}

// Wraps ipcMain.handle so every handler registered afterwards goes through the guard.
function installIpcGuard(ipcMain, opts) {
  if (ipcMain.__batsosGuarded) return;
  const rawHandle = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (channel, handler) => rawHandle(channel, guard(channel, handler, opts));
  ipcMain.__batsosGuarded = true;
}

module.exports = { POLICY, installIpcGuard, authorize, isTrustedSender };
