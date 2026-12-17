/**
 * IPC Bridge for web renderer
 * Provides window.api for calling main process handlers via HTTP
 */

export const createIpcBridge = () => {
  return {
    // Setup
    setupGetStatus: () => ipcInvoke('setup:getStatus'),
    setupComplete: (payload) => ipcInvoke('setup:complete', payload),

    // Categories
    posGetCategories: () => ipcInvoke('pos:getCategories'),
    posAddCategory: (payload) => ipcInvoke('pos:addCategory', payload),
    posRemoveCategory: (payload) => ipcInvoke('pos:removeCategory', payload),

    // Reports
    getDailySummary: (payload) => ipcInvoke('reports:daily-summary', payload),
    getSalesHistory: (payload) => ipcInvoke('reports:sales-history', payload),
    getTopProducts: (payload) => ipcInvoke('reports:top-products', payload),
    getCashierPerformance: (payload) => ipcInvoke('reports:cashier-performance', payload),
    getGstSummary: (payload) => ipcInvoke('reports:gst-summary', payload),
    reprintReceipt: (payload) => ipcInvoke('reports:reprint-receipt', payload),
    getCashiers: () => ipcInvoke('reports:get-cashiers'),
    getStoreSettings: () => ipcInvoke('reports:store-settings'),

    // Sales
    voidSale: (payload) => ipcInvoke('sales:void', payload),

    // Exports
    exportPdf: (payload) => ipcInvoke('reports:export-pdf', payload),
    exportCsv: (payload) => ipcInvoke('reports:export-csv', payload),

    // Settings
    saveStoreSettings: (payload) => ipcInvoke('settings:save-store', payload),
    updateStoreSettings: (payload) => ipcInvoke('settings:save-store', payload),
    resetDatabase: (payload) => ipcInvoke('settings:reset-database', payload),
    resetFullDatabase: (payload) => ipcInvoke('settings:reset-full-database', payload),

    // POS
    posGetCatalog: () => ipcInvoke('pos:getCatalog'),
    posSubmitSale: (payload) => ipcInvoke('pos:submitSale', payload),
    posSaveProduct: (payload) => ipcInvoke('pos:saveProduct', payload),
    posDeleteProduct: (id) => ipcInvoke('pos:deleteProduct', id),
    posSearchCustomers: (query) => ipcInvoke('pos:searchCustomers', query),
    posCreateCustomer: (payload) => ipcInvoke('pos:createCustomer', payload),
    posReceiveKhataPayment: (payload) => ipcInvoke('pos:receiveKhataPayment', payload),
    posGetCustomerHistory: (id) => ipcInvoke('pos:getCustomerHistory', id),
    posGetCustomerSummary: (id) => ipcInvoke('pos:getCustomerSummary', id),
    posGetLedgerOverview: (payload) => ipcInvoke('pos:getLedgerOverview', payload),
    posSetCreditLimit: (payload) => ipcInvoke('pos:setCreditLimit', payload),
    posCreateInstallment: (payload) => ipcInvoke('pos:createInstallment', payload),
    posGetInstallments: (customerId) => ipcInvoke('pos:getInstallments', customerId),
    posCreateSupplier: (payload) => ipcInvoke('pos:createSupplier', payload),
    posGetSupplierLedger: (supplierId) => ipcInvoke('pos:getSupplierLedger', supplierId),
    posRecordSupplierPayment: (payload) => ipcInvoke('pos:recordSupplierPayment', payload),
    posGetCashFlowSummary: (payload) => ipcInvoke('pos:getCashFlowSummary', payload),
    posGetAgingReport: () => ipcInvoke('pos:getAgingReport'),
    posGenerateCustomerStatement: (payload) => ipcInvoke('pos:generateCustomerStatement', payload),
    posGetSuppliers: () => ipcInvoke('pos:getSuppliers'),
    posGetRecentLedgerActivity: () => ipcInvoke('pos:getRecentLedgerActivity'),
    posRecordBulkPurchase: (payload) => ipcInvoke('pos:recordBulkPurchase', payload),
    posRecordExpense: (payload) => ipcInvoke('pos:recordExpense', payload),
    posGetCashFlowEntries: (payload) => ipcInvoke('pos:getCashFlowEntries', payload),
    posGetSupplierHistory: (supplierId) => ipcInvoke('pos:getSupplierHistory', supplierId),
    posGetBulkPurchaseHistory: (payload) => ipcInvoke('pos:getBulkPurchaseHistory', payload),

    // New Ledger Refactor Handlers
    posGetReceivablesDetail: (payload) => ipcInvoke('pos:getReceivablesDetail', payload),
    posGetPayablesDetail: (payload) => ipcInvoke('pos:getPayablesDetail', payload),
    posGetLedgerOverviewFiltered: (payload) => ipcInvoke('pos:getLedgerOverviewFiltered', payload),
    posRecordPartialSale: (payload) => ipcInvoke('pos:recordPartialSale', payload),
    posGetInventoryValue: () => ipcInvoke('pos:getInventoryValue'),
    posGetSupplierAging: () => ipcInvoke('pos:getSupplierAging'),
    posExportCatalog: () => ipcInvoke('pos:exportCatalog'),
    posImportCatalog: () => ipcInvoke('pos:importCatalog'),

    // Auth
    authLogin: (payload) => ipcInvoke('auth:login', payload),
    authLogout: () => ipcInvoke('auth:logout'),
    authGetUsers: () => ipcInvoke('auth:get-users'),
    authCreateUser: (payload) => ipcInvoke('auth:create-user', payload),
    authUpdateUser: (payload) => ipcInvoke('auth:update-user', payload),
    authDeleteUser: (payload) => ipcInvoke('auth:delete-user', payload),

    // Print
    printSilent: (htmlContent) => ipcInvoke('print:silent', htmlContent),
    getPrinters: () => ipcInvoke('print:get-printers'),

    // App lifecycle
    requestRelaunch: () => ipcInvoke('app:relaunch'),
    appGetVersion: () => ipcInvoke('app:get-version'),
    appGetUpdateStatus: () => ipcInvoke('app:get-update-status'),
    appCheckUpdate: () => ipcInvoke('app:check-update'),
    appDownloadUpdate: () => ipcInvoke('app:download-update'),
    appInstallUpdate: () => ipcInvoke('app:install-update'),

    // Cloud
    cloudValidateOnStartup: () => ipcInvoke('cloud:validate-on-startup'),
    cloudGetStatus: () => ipcInvoke('cloud:get-status'),
    cloudGetGracePeriod: () => ipcInvoke('cloud:get-grace-period'),
    cloudActivateLicense: (key) => ipcInvoke('cloud:activate-license', key),
    backupStatus: () => ipcInvoke('backup:status'),
    backupCreate: () => ipcInvoke('backup:create'),
    backupDelete: (payload) => ipcInvoke('backup:delete', payload),
    backupRestore: (payload) => ipcInvoke('backup:restore', payload),
    backupOpenFolder: () => ipcInvoke('backup:open-folder'),
    backupCloudList: () => ipcInvoke('backup:cloud-list'),
    backupCloudDownload: (payload) => ipcInvoke('backup:cloud-download', payload),
    cloudGetLicenseInfo: () => ipcInvoke('cloud:get-license-info'),
    cloudGetLicenseStatus: () => ipcInvoke('cloud:get-license-status-simple'),

    // BATSOS 3.0
    posAdjustStock: (payload) => ipcInvoke('pos:adjustStock', payload),
    posGetStockHistory: (payload) => ipcInvoke('pos:getStockHistory', payload),
    saveRolePermissions: (payload) => ipcInvoke('settings:save-permissions', payload),
    returnsFindSale: (payload) => ipcInvoke('returns:findSale', payload),
    returnsCreate: (payload) => ipcInvoke('returns:create', payload),
    returnsList: (payload) => ipcInvoke('returns:list', payload),
    shiftGetCurrent: (payload) => ipcInvoke('shifts:getCurrent', payload),
    shiftOpen: (payload) => ipcInvoke('shifts:open', payload),
    shiftClose: (payload) => ipcInvoke('shifts:close', payload),
    shiftSummary: (payload) => ipcInvoke('shifts:summary', payload),
    shiftList: (payload) => ipcInvoke('shifts:list', payload),
    staffList: (payload) => ipcInvoke('staff:list', payload),
    staffSave: (payload) => ipcInvoke('staff:save', payload),
    staffSetActive: (payload) => ipcInvoke('staff:setActive', payload),
    staffSetAccess: (payload) => ipcInvoke('staff:setAccess', payload),
    attendanceGetDay: (payload) => ipcInvoke('attendance:getDay', payload),
    attendanceMark: (payload) => ipcInvoke('attendance:mark', payload),
    attendanceMonth: (payload) => ipcInvoke('attendance:month', payload),
    leavesList: (payload) => ipcInvoke('leaves:list', payload),
    leavesSave: (payload) => ipcInvoke('leaves:save', payload),
    leavesDecide: (payload) => ipcInvoke('leaves:decide', payload),
    payrollGet: (payload) => ipcInvoke('payroll:get', payload),
    payrollRecord: (payload) => ipcInvoke('payroll:record', payload),
    staffPayments: (payload) => ipcInvoke('staff:payments', payload),
    openExternal: (payload) => ipcInvoke('app:open-external', payload),
    billingGet: () => ipcInvoke('billing:get'),
    billingCreateInvoice: (payload) => ipcInvoke('billing:createInvoice', payload),
    billingSubmitProof: (payload) => ipcInvoke('billing:submitProof', payload),

    // License helper functions for UI
    getLicenseKeyLastChars: async () => {
      const info = await ipcInvoke('cloud:get-license-info');
      return info ? info.key.slice(-4) : '****';
    },
    getLicensePlan: async () => {
      const info = await ipcInvoke('cloud:get-license-info');
      return info ? info.plan : 'Unknown';
    },
    getLicenseDaysRemaining: async () => {
      const info = await ipcInvoke('cloud:get-license-info');
      return info ? info.daysRemaining : 0;
    },
  };
};

async function ipcInvoke(channel, ...args) {
  try {
    const response = await fetch('http://127.0.0.1:9173/api/ipc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel, args }),
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || `HTTP ${response.status}`);
    }
    return data.data;
  } catch (error) {
    console.error(`[IPC] Error calling ${channel}:`, error);
    throw error;
  }
}
