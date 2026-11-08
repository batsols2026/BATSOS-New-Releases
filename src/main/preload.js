const { contextBridge, ipcRenderer } = require('electron');

// Expose a safe, limited API to the renderer process via contextBridge
contextBridge.exposeInMainWorld('api', {
  // Report channels
  getDailySummary: (payload) => ipcRenderer.invoke('reports:daily-summary', payload),
  getSalesHistory: (payload) => ipcRenderer.invoke('reports:sales-history', payload),
  getTopProducts: (payload) => ipcRenderer.invoke('reports:top-products', payload),
  getCashierPerformance: (payload) => ipcRenderer.invoke('reports:cashier-performance', payload),
  getGstSummary: (payload) => ipcRenderer.invoke('reports:gst-summary', payload),
  reprintReceipt: (payload) => ipcRenderer.invoke('reports:reprint-receipt', payload),
  printSilent: (htmlContent) => ipcRenderer.invoke('print:silent', htmlContent),
  getPrinters: () => ipcRenderer.invoke('print:get-printers'),

  // Void
  voidSale: (payload) => ipcRenderer.invoke('sales:void', payload),

  // Exports
  exportPdf: (payload) => ipcRenderer.invoke('reports:export-pdf', payload),
  exportCsv: (payload) => ipcRenderer.invoke('reports:export-csv', payload),

  // Cashier list for filter dropdown
  getCashiers: () => ipcRenderer.invoke('reports:get-cashiers'),

  // Store settings
  getStoreSettings: () => ipcRenderer.invoke('reports:store-settings'),
  saveStoreSettings: (payload) => ipcRenderer.invoke('settings:save-store', payload),

  // POS operations
  posGetCatalog: () => ipcRenderer.invoke('pos:getCatalog'),
  posSubmitSale: (payload) => ipcRenderer.invoke('pos:submitSale', payload),
  posSaveProduct: (payload) => ipcRenderer.invoke('pos:saveProduct', payload),
  posDeleteProduct: (id) => ipcRenderer.invoke('pos:deleteProduct', id),

  // Khata Management
  posSearchCustomers: (query) => ipcRenderer.invoke('pos:searchCustomers', query),
  posCreateCustomer: (payload) => ipcRenderer.invoke('pos:createCustomer', payload),
  posReceiveKhataPayment: (payload) => ipcRenderer.invoke('pos:receiveKhataPayment', payload),
  posGetCustomerHistory: (id) => ipcRenderer.invoke('pos:getCustomerHistory', id),
  // Ledger APIs
  posCreateLedgerTransaction: (payload) => ipcRenderer.invoke('pos:createLedgerTransaction', payload),
  posGetCustomerSummary: (id) => ipcRenderer.invoke('pos:getCustomerSummary', id),
  posGetLedgerOverview: (payload) => ipcRenderer.invoke('pos:getLedgerOverview', payload),
  posSetCreditLimit: (payload) => ipcRenderer.invoke('pos:setCreditLimit', payload),
  posCreateInstallment: (payload) => ipcRenderer.invoke('pos:createInstallment', payload),
  posGetInstallments: (customerId) => ipcRenderer.invoke('pos:getInstallments', customerId),
  posCreateSupplier: (payload) => ipcRenderer.invoke('pos:createSupplier', payload),
  posGetSupplierLedger: (supplierId) => ipcRenderer.invoke('pos:getSupplierLedger', supplierId),
  posRecordSupplierPayment: (payload) => ipcRenderer.invoke('pos:recordSupplierPayment', payload),
  posGetCashFlowSummary: (payload) => ipcRenderer.invoke('pos:getCashFlowSummary', payload),
  posGetAgingReport: () => ipcRenderer.invoke('pos:getAgingReport'),
  posGenerateCustomerStatement: (payload) => ipcRenderer.invoke('pos:generateCustomerStatement', payload),
  // NEW: Complete Ledger Module APIs
  posGetSuppliers: () => ipcRenderer.invoke('pos:getSuppliers'),
  posGetRecentLedgerActivity: () => ipcRenderer.invoke('pos:getRecentLedgerActivity'),
  posRecordBulkPurchase: (payload) => ipcRenderer.invoke('pos:recordBulkPurchase', payload),
  posRecordExpense: (payload) => ipcRenderer.invoke('pos:recordExpense', payload),
  posGetCashFlowEntries: (payload) => ipcRenderer.invoke('pos:getCashFlowEntries', payload),
  posGetSupplierHistory: (supplierId) => ipcRenderer.invoke('pos:getSupplierHistory', supplierId),
  posGetBulkPurchaseHistory: (payload) => ipcRenderer.invoke('pos:getBulkPurchaseHistory', payload),
  posGetLedgerOverviewFiltered: (payload) => ipcRenderer.invoke('pos:getLedgerOverviewFiltered', payload),
  posRecordPartialSale: (payload) => ipcRenderer.invoke('pos:recordPartialSale', payload),
  posGetInventoryValue: () => ipcRenderer.invoke('pos:getInventoryValue'),
  posGetSupplierAging: () => ipcRenderer.invoke('pos:getSupplierAging'),
  posGetReceivablesDetail: (payload) => ipcRenderer.invoke('pos:getReceivablesDetail', payload),
  posGetPayablesDetail: (payload) => ipcRenderer.invoke('pos:getPayablesDetail', payload),
  cloudValidateOnStartup: () => ipcRenderer.invoke('cloud:validate-on-startup'),
  cloudGetGracePeriod: () => ipcRenderer.invoke('cloud:get-grace-period'),
  cloudGetLicenseInfo: () => ipcRenderer.invoke('cloud:get-license-info'),
  cloudGetLicenseStatus: () => ipcRenderer.invoke('cloud:get-license-status-simple'),
  updateStoreSettings: (payload) => ipcRenderer.invoke('settings:save-store', payload),

  // Auth operations
  authLogin: (payload) => ipcRenderer.invoke('auth:login', payload),
  authGetUsers: () => ipcRenderer.invoke('auth:get-users'),
  authCreateUser: (payload) => ipcRenderer.invoke('auth:create-user', payload),
  authUpdateUser: (payload) => ipcRenderer.invoke('auth:update-user', payload),
  authDeleteUser: (payload) => ipcRenderer.invoke('auth:delete-user', payload),

  // Admin / system
  resetDatabase: (payload) => ipcRenderer.invoke('settings:reset-database', payload),
  resetFullDatabase: (payload) => ipcRenderer.invoke('settings:reset-full-database', payload),

  // Setup wizard
  setupGetStatus: () => ipcRenderer.invoke('setup:getStatus'),
  setupComplete: (payload) => ipcRenderer.invoke('setup:complete', payload),
  posGetCategories: () => ipcRenderer.invoke('pos:getCategories'),
  posAddCategory: (payload) => ipcRenderer.invoke('pos:addCategory', payload),
  posRemoveCategory: (payload) => ipcRenderer.invoke('pos:removeCategory', payload),

  // Product Catalog (Export / Import)
  posExportCatalog: () => ipcRenderer.invoke('pos:exportCatalog'),
  posImportCatalog: () => ipcRenderer.invoke('pos:importCatalog'),

  // App version & software updates
  appGetVersion: () => ipcRenderer.invoke('app:get-version'),
  appGetUpdateStatus: () => ipcRenderer.invoke('app:get-update-status'),
  appCheckUpdate: () => ipcRenderer.invoke('app:check-update'),
  appDownloadUpdate: () => ipcRenderer.invoke('app:download-update'),
  appInstallUpdate: () => ipcRenderer.invoke('app:install-update'),

  // App lifecycle
  requestRelaunch: () => ipcRenderer.invoke('app:relaunch'),

  // Cloud backup & licensing
  cloudGetStatus: () => ipcRenderer.invoke('cloud:get-status'),
  cloudActivateLicense: (key) => ipcRenderer.invoke('cloud:activate-license', key),
  cloudBackupNow: () => ipcRenderer.invoke('cloud:backup-now'),
  cloudListBackups: () => ipcRenderer.invoke('cloud:list-backups'),
  cloudRestore: (version) => ipcRenderer.invoke('cloud:restore', version),
});
