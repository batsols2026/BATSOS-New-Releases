// Keep keys in sync with src/main/permissions.js
export const MODULE_PERMISSIONS = [
  { key: 'reports',   label: 'Reports',   desc: 'Sales analytics, history & exports' },
  { key: 'inventory', label: 'Inventory', desc: 'Products & stock levels' },
  { key: 'ledger',    label: 'Ledger',    desc: 'Customers, suppliers, expenses' },
  { key: 'staff',     label: 'Staff',     desc: 'Staff directory, attendance, leaves' },
  { key: 'settings',  label: 'Settings',  desc: 'Store settings (never danger zone / license)', managerOnly: true },
];

export const ACTION_PERMISSIONS = [
  { key: 'void_sale',          label: 'Void sales',            desc: 'Cancel a completed sale with their PIN' },
  { key: 'refund',             label: 'Returns & refunds',     desc: 'Take back items and refund customers' },
  { key: 'discount',           label: 'Give discounts',        desc: 'Apply discounts at checkout' },
  { key: 'credit_sale',        label: 'Credit (khata) sales',  desc: 'Sell on credit / partial payment' },
  { key: 'manage_products',    label: 'Add / edit products',   desc: 'Create, edit and delete products' },
  { key: 'adjust_stock',       label: 'Adjust stock',          desc: 'Stock counts, damage, losses' },
  { key: 'view_cost_profit',   label: 'See cost & profit',     desc: 'Cost prices, margins and profit figures' },
  { key: 'attendance',         label: 'Attendance & leaves',   desc: 'Mark attendance, approve leaves' },
  { key: 'payroll',            label: 'Payroll',               desc: 'Salaries, advances and payments', managerOnly: true },
  { key: 'shift_close_others', label: "Close others' shifts",  desc: 'Close a shift opened by another user' },
];
