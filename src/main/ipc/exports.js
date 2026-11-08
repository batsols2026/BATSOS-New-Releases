const { ipcMain, dialog, BrowserWindow } = require('electron');
const path = require('path');
const fs   = require('fs');
const { getDb } = require('../database');

// Simple CSV builder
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

// PKR formatter for PDF/CSV labels
function pkr(paisa) {
  const pkr = (paisa / 100).toFixed(2);
  return `PKR ${pkr}`;
}

function registerExportHandlers() {

  // ─────────────────────────────────────────────
  // Export CSV
  // ─────────────────────────────────────────────
  ipcMain.handle('reports:export-csv', async (_, { type, start, end }) => {
    const db = getDb();
    let csv = '';
    let defaultName = '';

    if (type === 'transactions') {
      const rows = db.prepare(`
        SELECT s.invoice_number, s.created_at, u.name as cashier,
               s.subtotal/100.0 as subtotal_pkr, s.tax_amount/100.0 as gst_pkr,
               s.total/100.0 as total_pkr, s.payment_method, s.status
        FROM sales s JOIN users u ON s.cashier_id = u.id
        WHERE DATE(s.created_at) BETWEEN DATE(?) AND DATE(?)
        ORDER BY s.created_at DESC
      `).all(start, end);

      csv = buildCsv(
        ['Invoice #', 'Date & Time', 'Cashier', 'Subtotal (PKR)', 'GST (PKR)', 'Total (PKR)', 'Payment Method', 'Status'],
        rows.map(r => [r.invoice_number, r.created_at, r.cashier, r.subtotal_pkr, r.gst_pkr, r.total_pkr, r.payment_method.toUpperCase(), r.status.toUpperCase()])
      );
      defaultName = `VogueFlow_Transactions_${start}_${end}.csv`;
    }

    if (type === 'products') {
      const rows = db.prepare(`
        SELECT p.name, p.sku, SUM(si.quantity) as units, SUM(si.line_total)/100.0 as revenue_pkr
        FROM sale_items si JOIN products p ON si.product_id = p.id
        JOIN sales s ON si.sale_id = s.id
        WHERE DATE(s.created_at) BETWEEN DATE(?) AND DATE(?) AND s.status = 'completed'
        GROUP BY p.id ORDER BY revenue_pkr DESC
      `).all(start, end);

      csv = buildCsv(
        ['Product', 'SKU', 'Units Sold', 'Revenue (PKR)'],
        rows.map(r => [r.name, r.sku, r.units, r.revenue_pkr])
      );
      defaultName = `BATPOS_TopProducts_${start}_${end}.csv`;
    }

    if (!csv) return { success: false, error: 'Unknown export type.' };

    const win = BrowserWindow.getFocusedWindow();
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      defaultPath: defaultName,
      filters: [{ name: 'CSV Files', extensions: ['csv'] }],
    });

    if (canceled || !filePath) return { success: false, error: 'Cancelled.' };

    // Add UTF-8 BOM for Excel compatibility
    fs.writeFileSync(filePath, '\uFEFF' + csv, 'utf8');
    return { success: true, filePath };
  });

  // ─────────────────────────────────────────────
  // Export PDF (HTML → Electron print-to-PDF)
  // ─────────────────────────────────────────────
  ipcMain.handle('reports:export-pdf', async (_, { type, date, year_month, start, end }) => {
    const db = getDb();
    const store = db.prepare('SELECT * FROM store_settings WHERE id = 1').get();
    let html = '';
    let defaultName = '';

    const headerHtml = `
      <div style="font-family:Arial,sans-serif;margin-bottom:20px;border-bottom:2px solid #1a56db;padding-bottom:16px">
        <h1 style="margin:0;font-size:20px;color:#1a56db">${store?.name || 'BATPOS'}</h1>
        <p style="margin:4px 0;font-size:12px;color:#555">${store?.address || ''}</p>
        <p style="margin:2px 0;font-size:12px"><strong>NTN:</strong> ${store?.ntn || 'N/A'} &nbsp;&nbsp; <strong>STRN:</strong> ${store?.strn || 'N/A'}</p>
      </div>
    `;

    if (type === 'daily') {
      const summary = db.prepare(`
        SELECT COUNT(*) as txns, SUM(subtotal)/100.0 as sub, SUM(tax_amount)/100.0 as tax, SUM(total)/100.0 as total
        FROM sales WHERE DATE(created_at) BETWEEN DATE(?) AND DATE(?) AND status = 'completed'
      `).get(start, end);

      defaultName = `BATPOS_Summary_${start}_${end}.pdf`;
      html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>
        body{font-family:Arial;margin:30px} table{width:100%;border-collapse:collapse;margin-top:16px}
        th{background:#1a56db;color:#fff;padding:8px;text-align:left;font-size:13px}
        td{padding:8px;border-bottom:1px solid #eee;font-size:13px}
        h2{color:#1a56db;font-size:16px;margin-top:24px}
      </style></head><body>
      ${headerHtml}
      <h2>Summary — ${start} to ${end}</h2>
      <table>
        <tr><th>Metric</th><th>Value</th></tr>
        <tr><td>Transactions</td><td>${summary?.txns || 0}</td></tr>
        <tr><td>Gross Sales</td><td>₨ ${(summary?.sub || 0).toLocaleString('en-PK')}</td></tr>
        <tr><td>GST Collected</td><td>₨ ${(summary?.tax || 0).toLocaleString('en-PK')}</td></tr>
        <tr><td>Net Revenue</td><td>₨ ${(summary?.total || 0).toLocaleString('en-PK')}</td></tr>
      </table>
      <p style="margin-top:30px;font-size:11px;color:#999">Generated: ${new Date().toLocaleString()}</p>
      </body></html>`;
    }

    if (type === 'gst') {
      const rows = db.prepare(`
        SELECT DATE(created_at) as d, SUM(subtotal)/100.0 as sub,
               SUM(CASE WHEN tax_rate=17 THEN tax_amount ELSE 0 END)/100.0 as g17,
               SUM(CASE WHEN tax_rate=8  THEN tax_amount ELSE 0 END)/100.0 as g8,
               SUM(tax_amount)/100.0 as tgst
        FROM sales WHERE DATE(created_at) BETWEEN DATE(?) AND DATE(?) AND status = 'completed'
        GROUP BY d ORDER BY d
      `).all(start, end);

      defaultName = `BATPOS_GST_${start}_${end}.pdf`;
      const trows = rows.map(r => `<tr>
        <td>${r.d}</td>
        <td style="text-align:right">₨ ${r.sub.toLocaleString('en-PK', {minimumFractionDigits:2})}</td>
        <td style="text-align:right">₨ ${r.g17.toLocaleString('en-PK', {minimumFractionDigits:2})}</td>
        <td style="text-align:right">₨ ${r.g8.toLocaleString('en-PK', {minimumFractionDigits:2})}</td>
        <td style="text-align:right">₨ ${r.tgst.toLocaleString('en-PK', {minimumFractionDigits:2})}</td>
      </tr>`).join('');

      html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>
        body{font-family:Arial;margin:30px} table{width:100%;border-collapse:collapse;margin-top:16px}
        th{background:#1a56db;color:#fff;padding:8px;font-size:13px}
        td{padding:8px;border-bottom:1px solid #eee;font-size:12px}
        tfoot td{font-weight:bold;background:#f0f7ff}
        h2{color:#1a56db;font-size:16px;margin-top:24px}
      </style></head><body>
      ${headerHtml}
      <h2>GST Report — ${start} to ${end}</h2>
      <table>
        <thead><tr><th>Date</th><th>Gross Sales</th><th>GST @17%</th><th>GST @8%</th><th>Total GST</th></tr></thead>
        <tbody>${trows}</tbody>
      </table>
      <p style="margin-top:30px;font-size:11px;color:#999">FBR Compliant Report — Generated: ${new Date().toLocaleString()}</p>
      </body></html>`;
    }

    if (type === 'transactions') {
      const rows = db.prepare(`
        SELECT s.invoice_number, s.created_at, u.name as cashier,
               s.subtotal/100.0 as sub, s.tax_amount/100.0 as tax,
               s.total/100.0 as total, s.payment_method, s.status
        FROM sales s JOIN users u ON s.cashier_id = u.id
        WHERE DATE(s.created_at) BETWEEN DATE(?) AND DATE(?)
        ORDER BY s.created_at DESC
      `).all(start, end);

      defaultName = `BATPOS_Transactions_${start}_${end}.pdf`;
      const trows = rows.map(r => `<tr>
        <td>${r.invoice_number}</td>
        <td>${r.created_at}</td>
        <td>${r.cashier}</td>
        <td style="text-align:right">₨ ${r.sub.toLocaleString('en-PK', {minimumFractionDigits:2})}</td>
        <td style="text-align:right">₨ ${r.tax.toLocaleString('en-PK', {minimumFractionDigits:2})}</td>
        <td style="text-align:right">₨ ${r.total.toLocaleString('en-PK', {minimumFractionDigits:2})}</td>
        <td>${r.payment_method}</td>
        <td>${r.status.toUpperCase()}</td>
      </tr>`).join('');

      html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>
        body{font-family:Arial;margin:20px;font-size:11px} table{width:100%;border-collapse:collapse;margin-top:16px}
        th{background:#1a56db;color:#fff;padding:6px;text-align:left;font-size:11px}
        td{padding:6px;border-bottom:1px solid #eee;font-size:10px}
        h2{color:#1a56db;font-size:14px;margin-top:16px}
      </style></head><body>
      ${headerHtml}
      <h2>Transaction History — ${start} to ${end}</h2>
      <table>
        <thead><tr><th>Invoice #</th><th>Date & Time</th><th>Cashier</th><th>Subtotal</th><th>GST</th><th>Total</th><th>Payment</th><th>Status</th></tr></thead>
        <tbody>${trows}</tbody>
      </table>
      <p style="margin-top:30px;font-size:10px;color:#999">Generated: ${new Date().toLocaleString()}</p>
      </body></html>`;
    }

    if (type === 'products') {
      const rows = db.prepare(`
        SELECT p.name, p.sku, SUM(si.quantity) as units, SUM(si.line_total)/100.0 as revenue
        FROM sale_items si JOIN products p ON si.product_id = p.id
        JOIN sales s ON si.sale_id = s.id
        WHERE DATE(s.created_at) BETWEEN DATE(?) AND DATE(?) AND s.status = 'completed'
        GROUP BY p.id ORDER BY revenue DESC
      `).all(start, end);

      defaultName = `BATPOS_TopProducts_${start}_${end}.pdf`;
      const trows = rows.map(r => `<tr>
        <td>${r.name}</td>
        <td>${r.sku}</td>
        <td style="text-align:right">${r.units}</td>
        <td style="text-align:right">₨ ${r.revenue.toLocaleString('en-PK', {minimumFractionDigits:2})}</td>
      </tr>`).join('');

      html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>
        body{font-family:Arial;margin:20px} table{width:100%;border-collapse:collapse;margin-top:16px}
        th{background:#1a56db;color:#fff;padding:8px;font-size:12px}
        td{padding:8px;border-bottom:1px solid #eee;font-size:11px}
        h2{color:#1a56db;font-size:14px;margin-top:16px}
      </style></head><body>
      ${headerHtml}
      <h2>Top Products — ${start} to ${end}</h2>
      <table>
        <thead><tr><th>Product</th><th>SKU</th><th>Units Sold</th><th>Revenue</th></tr></thead>
        <tbody>${trows}</tbody>
      </table>
      <p style="margin-top:30px;font-size:11px;color:#999">Generated: ${new Date().toLocaleString()}</p>
      </body></html>`;
    }

    if (type === 'cashier') {
      const useStart = start || new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10);
      const useEnd = end || new Date().toISOString().slice(0, 10);

      const rows = db.prepare(`
        SELECT
          u.name AS cashier,
          COUNT(CASE WHEN s.status = 'completed' THEN 1 END) AS txns,
          COALESCE(SUM(CASE WHEN s.status = 'completed' THEN s.total END), 0)/100.0 AS revenue,
          COALESCE(ROUND(AVG(CASE WHEN s.status = 'completed' THEN s.total END)), 0)/100.0 AS avg_txn,
          COUNT(CASE WHEN s.status = 'voided' THEN 1 END) AS voids
        FROM sales s
        JOIN users u ON s.cashier_id = u.id
        WHERE DATE(s.created_at) BETWEEN DATE(?) AND DATE(?)
        GROUP BY u.id
        ORDER BY revenue DESC
      `).all(useStart, useEnd);

      defaultName = `BATPOS_CashierReport_${useStart}_${useEnd}.pdf`;
      const trows = rows.map(r => `<tr>
        <td>${r.cashier}</td>
        <td style="text-align:right">${r.txns}</td>
        <td style="text-align:right">₨ ${r.revenue.toLocaleString('en-PK', {minimumFractionDigits:2})}</td>
        <td style="text-align:right">₨ ${r.avg_txn.toLocaleString('en-PK', {minimumFractionDigits:2})}</td>
        <td style="text-align:right">${r.voids}</td>
      </tr>`).join('');

      const totRevenue = rows.reduce((a, r) => a + r.revenue, 0);
      const totTxns = rows.reduce((a, r) => a + r.txns, 0);
      const totVoids = rows.reduce((a, r) => a + r.voids, 0);

      html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>
        body{font-family:Arial;margin:30px} table{width:100%;border-collapse:collapse;margin-top:16px}
        th{background:#1a56db;color:#fff;padding:8px;font-size:13px}
        td{padding:8px;border-bottom:1px solid #eee;font-size:12px}
        tfoot td{font-weight:bold;background:#f0f7ff;border-top:2px solid #1a56db}
        h2{color:#1a56db;font-size:16px;margin-top:24px}
      </style></head><body>
      ${headerHtml}
      <h2>Cashier Performance Report — ${useStart} to ${useEnd}</h2>
      <table>
        <thead><tr><th>Cashier</th><th style="text-align:right">Transactions</th><th style="text-align:right">Revenue</th><th style="text-align:right">Avg. Transaction</th><th style="text-align:right">Voids</th></tr></thead>
        <tbody>${trows}</tbody>
        <tfoot><tr>
          <td>TOTAL</td>
          <td style="text-align:right">${totTxns}</td>
          <td style="text-align:right">₨ ${totRevenue.toLocaleString('en-PK', {minimumFractionDigits:2})}</td>
          <td style="text-align:right">—</td>
          <td style="text-align:right">${totVoids}</td>
        </tr></tfoot>
      </table>
      <p style="margin-top:30px;font-size:11px;color:#999">Generated: ${new Date().toLocaleString()}</p>
      </body></html>`;
    }

    if (!html) return { success: false, error: 'Unknown export type.' };

    // Use a hidden BrowserWindow to render HTML and print to PDF
    const pdfWin = new BrowserWindow({ show: false, webPreferences: { sandbox: false } });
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
