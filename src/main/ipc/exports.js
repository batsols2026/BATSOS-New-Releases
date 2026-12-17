const { ipcMain, dialog, BrowserWindow } = require('electron');
const fs   = require('fs');
const { getDb } = require('../database');

function buildCsv(headers, rows) {
  const escape = (v) => {
    const s = String(v ?? '');
    return s.includes(',') || s.includes('"') || s.includes('\n')
      ? `"${s.replace(/"/g, '""')}"`
      : s;
  };
  const lines = [headers.map(escape).join(',')];
  rows.forEach(row => lines.push(row.map(escape).join(',')));
  return lines.join('\r\n');
}

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function storeContext(db) {
  const store = db.prepare('SELECT * FROM store_settings WHERE id = 1').get() || {};
  const currency = store.currency_code || 'PKR';
  let fmt;
  try {
    fmt = new Intl.NumberFormat(undefined, { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 });
  } catch (e) {
    fmt = { format: (v) => `${currency} ${Number(v).toFixed(2)}` };
  }
  return {
    store,
    currency,
    taxLabel: store.tax_label || 'Tax',
    money: (minor) => fmt.format((Number(minor) || 0) / 100),
    plain: (minor) => ((Number(minor) || 0) / 100).toFixed(2),
  };
}

const PDF_STYLE = `
  body{font-family:Arial,sans-serif;margin:24px;font-size:12px;color:#111}
  table{width:100%;border-collapse:collapse;margin-top:16px}
  th{background:#1a56db;color:#fff;padding:7px;text-align:left;font-size:12px}
  td{padding:7px;border-bottom:1px solid #eee;font-size:11px}
  td.r,th.r{text-align:right}
  tfoot td{font-weight:bold;background:#f0f7ff;border-top:2px solid #1a56db}
  h2{color:#1a56db;font-size:15px;margin-top:20px}
`;

function registerExportHandlers() {

  ipcMain.handle('reports:export-csv', async (_, { type, start, end }) => {
    const db = getDb();
    const { currency, taxLabel, plain } = storeContext(db);
    let csv = '';
    let defaultName = '';

    if (type === 'transactions') {
      const rows = db.prepare(`
        SELECT s.invoice_number, s.created_at, u.name as cashier, s.subtotal, s.discount, s.tax_amount, s.total, s.payment_method, s.status,
               (SELECT COALESCE(SUM(r.total), 0) FROM sale_returns r WHERE r.sale_id = s.id) AS returned
        FROM sales s JOIN users u ON s.cashier_id = u.id
        WHERE DATE(s.created_at, 'localtime') BETWEEN DATE(?) AND DATE(?)
        ORDER BY s.created_at DESC
      `).all(start, end);

      csv = buildCsv(
        ['Invoice #', 'Date & Time', 'Cashier', `Subtotal (${currency})`, `Discount (${currency})`, `${taxLabel} (${currency})`, `Total (${currency})`, `Returned (${currency})`, 'Payment Method', 'Status'],
        rows.map(r => [r.invoice_number, r.created_at, r.cashier, plain(r.subtotal), plain(r.discount), plain(r.tax_amount), plain(r.total), plain(r.returned), r.payment_method.toUpperCase(), r.status.toUpperCase()])
      );
      defaultName = `BATSOS_Transactions_${start}_${end}.csv`;
    }

    if (type === 'products') {
      const rows = db.prepare(`
        SELECT p.name, p.sku, p.unit,
               SUM(si.quantity - COALESCE((SELECT SUM(ri.quantity) FROM sale_return_items ri WHERE ri.sale_item_id = si.id), 0)) as units,
               SUM(si.line_total - COALESCE((SELECT SUM(ri.quantity) FROM sale_return_items ri WHERE ri.sale_item_id = si.id), 0) * si.unit_price) as revenue
        FROM sale_items si JOIN products p ON si.product_id = p.id
        JOIN sales s ON si.sale_id = s.id
        WHERE DATE(s.created_at, 'localtime') BETWEEN DATE(?) AND DATE(?) AND s.status = 'completed'
        GROUP BY p.id ORDER BY revenue DESC
      `).all(start, end);

      csv = buildCsv(
        ['Product', 'SKU', 'Unit', 'Units Sold (net)', `Revenue (${currency})`],
        rows.map(r => [r.name, r.sku, r.unit || 'pcs', Math.round(r.units * 1000) / 1000, plain(r.revenue)])
      );
      defaultName = `BATSOS_TopProducts_${start}_${end}.csv`;
    }

    if (!csv) return { success: false, error: 'Unknown export type.' };

    const win = BrowserWindow.getFocusedWindow();
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      defaultPath: defaultName,
      filters: [{ name: 'CSV Files', extensions: ['csv'] }],
    });

    if (canceled || !filePath) return { success: false, error: 'Cancelled.' };

    fs.writeFileSync(filePath, '﻿' + csv, 'utf8');
    return { success: true, filePath };
  });

  ipcMain.handle('reports:export-pdf', async (_, { type, start, end }) => {
    const db = getDb();
    const { store, taxLabel, money } = storeContext(db);
    let body = '';
    let defaultName = '';

    const taxIds = [
      store.ntn ? `<strong>${esc(store.tax_id_label || 'Tax ID')}:</strong> ${esc(store.ntn)}` : '',
      store.strn ? `<strong>${esc(store.tax_id2_label || 'Reg. No.')}:</strong> ${esc(store.strn)}` : '',
    ].filter(Boolean).join(' &nbsp;&nbsp; ');

    const headerHtml = `
      <div style="margin-bottom:20px;border-bottom:2px solid #1a56db;padding-bottom:14px">
        <h1 style="margin:0;font-size:20px;color:#1a56db">${esc(store.name || 'BATSOS')}</h1>
        <p style="margin:4px 0;font-size:12px;color:#555">${esc(store.address || '')}</p>
        ${taxIds ? `<p style="margin:2px 0;font-size:12px">${taxIds}</p>` : ''}
      </div>`;

    if (type === 'daily') {
      const s = db.prepare(`
        SELECT COUNT(*) as txns, COALESCE(SUM(subtotal),0) as sub, COALESCE(SUM(discount),0) as disc, COALESCE(SUM(tax_amount),0) as tax, COALESCE(SUM(total),0) as total
        FROM sales WHERE DATE(created_at, 'localtime') BETWEEN DATE(?) AND DATE(?) AND status = 'completed'
      `).get(start, end);
      const r = db.prepare(`SELECT COUNT(*) AS c, COALESCE(SUM(total),0) AS t FROM sale_returns WHERE DATE(created_at, 'localtime') BETWEEN DATE(?) AND DATE(?)`).get(start, end);

      defaultName = `BATSOS_Summary_${start}_${end}.pdf`;
      body = `
      <h2>Summary - ${esc(start)} to ${esc(end)}</h2>
      <table>
        <tr><th>Metric</th><th class="r">Value</th></tr>
        <tr><td>Transactions</td><td class="r">${s.txns}</td></tr>
        <tr><td>Gross Sales</td><td class="r">${money(s.sub)}</td></tr>
        <tr><td>Discounts</td><td class="r">${money(s.disc)}</td></tr>
        <tr><td>${esc(taxLabel)} Collected</td><td class="r">${money(s.tax)}</td></tr>
        <tr><td>Sales Total</td><td class="r">${money(s.total)}</td></tr>
        <tr><td>Returns (${r.c})</td><td class="r">-${money(r.t)}</td></tr>
        <tr><td><strong>Net Revenue</strong></td><td class="r"><strong>${money(s.total - r.t)}</strong></td></tr>
      </table>`;
    }

    if (type === 'gst') {
      const rows = db.prepare(`
        SELECT DATE(created_at, 'localtime') as d, tax_rate, COALESCE(SUM(subtotal - discount),0) as taxable, COALESCE(SUM(tax_amount),0) as tax
        FROM sales WHERE DATE(created_at, 'localtime') BETWEEN DATE(?) AND DATE(?) AND status = 'completed'
        GROUP BY d, tax_rate ORDER BY d, tax_rate DESC
      `).all(start, end);
      const totTaxable = rows.reduce((a, r) => a + r.taxable, 0);
      const totTax = rows.reduce((a, r) => a + r.tax, 0);

      defaultName = `BATSOS_${taxLabel.replace(/\W+/g, '')}_${start}_${end}.pdf`;
      body = `
      <h2>${esc(taxLabel)} Report - ${esc(start)} to ${esc(end)}</h2>
      <table>
        <thead><tr><th>Date</th><th class="r">Rate</th><th class="r">Taxable Sales</th><th class="r">${esc(taxLabel)}</th></tr></thead>
        <tbody>${rows.map(r => `<tr><td>${esc(r.d)}</td><td class="r">${r.tax_rate}%</td><td class="r">${money(r.taxable)}</td><td class="r">${money(r.tax)}</td></tr>`).join('')}</tbody>
        <tfoot><tr><td>TOTAL</td><td></td><td class="r">${money(totTaxable)}</td><td class="r">${money(totTax)}</td></tr></tfoot>
      </table>`;
    }

    if (type === 'transactions') {
      const rows = db.prepare(`
        SELECT s.invoice_number, s.created_at, u.name as cashier, s.subtotal, s.tax_amount, s.total, s.payment_method, s.status,
               (SELECT COALESCE(SUM(r.total), 0) FROM sale_returns r WHERE r.sale_id = s.id) AS returned
        FROM sales s JOIN users u ON s.cashier_id = u.id
        WHERE DATE(s.created_at, 'localtime') BETWEEN DATE(?) AND DATE(?)
        ORDER BY s.created_at DESC
      `).all(start, end);

      defaultName = `BATSOS_Transactions_${start}_${end}.pdf`;
      body = `
      <h2>Transaction History - ${esc(start)} to ${esc(end)}</h2>
      <table>
        <thead><tr><th>Invoice #</th><th>Date & Time</th><th>Cashier</th><th class="r">Subtotal</th><th class="r">${esc(taxLabel)}</th><th class="r">Total</th><th class="r">Returned</th><th>Payment</th><th>Status</th></tr></thead>
        <tbody>${rows.map(r => `<tr>
          <td>${esc(r.invoice_number)}</td><td>${esc(r.created_at)}</td><td>${esc(r.cashier)}</td>
          <td class="r">${money(r.subtotal)}</td><td class="r">${money(r.tax_amount)}</td><td class="r">${money(r.total)}</td>
          <td class="r">${r.returned ? money(r.returned) : '-'}</td><td>${esc(r.payment_method)}</td><td>${esc(r.status.toUpperCase())}</td>
        </tr>`).join('')}</tbody>
      </table>`;
    }

    if (type === 'products') {
      const rows = db.prepare(`
        SELECT p.name, p.sku, p.unit,
               SUM(si.quantity - COALESCE((SELECT SUM(ri.quantity) FROM sale_return_items ri WHERE ri.sale_item_id = si.id), 0)) as units,
               SUM(si.line_total - COALESCE((SELECT SUM(ri.quantity) FROM sale_return_items ri WHERE ri.sale_item_id = si.id), 0) * si.unit_price) as revenue
        FROM sale_items si JOIN products p ON si.product_id = p.id
        JOIN sales s ON si.sale_id = s.id
        WHERE DATE(s.created_at, 'localtime') BETWEEN DATE(?) AND DATE(?) AND s.status = 'completed'
        GROUP BY p.id ORDER BY revenue DESC
      `).all(start, end);

      defaultName = `BATSOS_TopProducts_${start}_${end}.pdf`;
      body = `
      <h2>Top Products - ${esc(start)} to ${esc(end)}</h2>
      <table>
        <thead><tr><th>Product</th><th>SKU</th><th class="r">Units Sold</th><th class="r">Revenue</th></tr></thead>
        <tbody>${rows.map(r => `<tr><td>${esc(r.name)}</td><td>${esc(r.sku || '')}</td><td class="r">${Math.round(r.units * 1000) / 1000} ${esc(r.unit || '')}</td><td class="r">${money(r.revenue)}</td></tr>`).join('')}</tbody>
      </table>`;
    }

    if (type === 'cashier') {
      const today = new Date();
      const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const useStart = start || iso(new Date(today.getFullYear(), today.getMonth(), 1));
      const useEnd = end || iso(today);

      const rows = db.prepare(`
        SELECT
          u.name AS cashier,
          COUNT(CASE WHEN s.status = 'completed' THEN 1 END) AS txns,
          COALESCE(SUM(CASE WHEN s.status = 'completed' THEN s.total END), 0) AS revenue,
          COALESCE(ROUND(AVG(CASE WHEN s.status = 'completed' THEN s.total END)), 0) AS avg_txn,
          COUNT(CASE WHEN s.status = 'voided' THEN 1 END) AS voids
        FROM sales s
        JOIN users u ON s.cashier_id = u.id
        WHERE DATE(s.created_at, 'localtime') BETWEEN DATE(?) AND DATE(?)
        GROUP BY u.id
        ORDER BY revenue DESC
      `).all(useStart, useEnd);

      const totRevenue = rows.reduce((a, r) => a + r.revenue, 0);
      const totTxns = rows.reduce((a, r) => a + r.txns, 0);
      const totVoids = rows.reduce((a, r) => a + r.voids, 0);

      defaultName = `BATSOS_StaffSalesReport_${useStart}_${useEnd}.pdf`;
      body = `
      <h2>Staff Sales Performance - ${esc(useStart)} to ${esc(useEnd)}</h2>
      <table>
        <thead><tr><th>Staff</th><th class="r">Transactions</th><th class="r">Revenue</th><th class="r">Avg. Transaction</th><th class="r">Voids</th></tr></thead>
        <tbody>${rows.map(r => `<tr><td>${esc(r.cashier)}</td><td class="r">${r.txns}</td><td class="r">${money(r.revenue)}</td><td class="r">${money(r.avg_txn)}</td><td class="r">${r.voids}</td></tr>`).join('')}</tbody>
        <tfoot><tr><td>TOTAL</td><td class="r">${totTxns}</td><td class="r">${money(totRevenue)}</td><td class="r">-</td><td class="r">${totVoids}</td></tr></tfoot>
      </table>`;
    }

    if (!body) return { success: false, error: 'Unknown export type.' };

    const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>${PDF_STYLE}</style></head><body>
      ${headerHtml}
      ${body}
      <p style="margin-top:30px;font-size:10px;color:#999">Generated by BATSOS: ${esc(new Date().toLocaleString())}</p>
      </body></html>`;

    const pdfWin = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false, contextIsolation: true, nodeIntegration: false } });
    await pdfWin.loadURL(`data:text/html;charset=UTF-8,${encodeURIComponent(html)}`);

    const pdfBuffer = await pdfWin.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      margins: { top: 0.5, bottom: 0.5, left: 0.5, right: 0.5 },
    });
    pdfWin.close();

    const win = BrowserWindow.getFocusedWindow();
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      defaultPath: defaultName,
      filters: [{ name: 'PDF Files', extensions: ['pdf'] }],
    });

    if (canceled || !filePath) return { success: false, error: 'Cancelled.' };

    fs.writeFileSync(filePath, pdfBuffer);
    return { success: true, filePath };
  });
}

module.exports = { registerExportHandlers };
