const { ipcMain, BrowserWindow } = require('electron');
const { getDb } = require('../database');

function registerPrintHandlers() {
  // Returns the list of printers available on this machine
  ipcMain.handle('print:get-printers', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const printers = await win.webContents.getPrintersAsync();
    return printers.map(p => ({ name: p.name, description: p.description, isDefault: p.isDefault }));
  });

  ipcMain.handle('print:silent', async (event, htmlContent) => {
    if (typeof htmlContent !== 'string' || !htmlContent) return { success: false, error: 'Nothing to print.' };
    const db = getDb();
    const settings = db.prepare('SELECT receipt_printer FROM store_settings WHERE id = 1').get();
    const printerName = settings?.receipt_printer || '';

    return new Promise((resolve) => {
      let printWindow = new BrowserWindow({
        show: false,
        webPreferences: {
          nodeIntegration: false,
          contextIsolation: true,
          sandbox: true,
          javascript: false,
        }
      });

      printWindow.webContents.on('did-fail-load', (_e, _code, desc) => {
        resolve({ success: false, error: desc || 'Could not prepare the receipt.' });
        printWindow?.close();
        printWindow = null;
      });

      printWindow.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(htmlContent));

      printWindow.webContents.on('did-finish-load', () => {
        printWindow.webContents.print({
          // Only print silently if a specific printer is configured.
          // Without a configured printer, show the native dialog so the
          // user can pick the correct device (avoids the PDF Save-As trap).
          silent: !!printerName,
          printBackground: true,
          margins: { marginType: 'none' },
          deviceName: printerName
        }, (success, errorReason) => {
          if (!success && errorReason !== 'Print job canceled') {
            console.error('[IPC print:silent] Print failed:', errorReason);
            resolve({ success: false, error: errorReason });
          } else {
            console.log('[IPC print:silent] Print success');
            resolve({ success: true });
          }

          printWindow.close();
          printWindow = null;
        });
      });
    });
  });
}

module.exports = { registerPrintHandlers };
