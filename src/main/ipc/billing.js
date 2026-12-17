// Plan & Billing: talks to the admin panel's /api/client endpoints using this
// computer's licence key + device id.
const { ipcMain } = require('electron');
const https = require('https');
const http = require('http');
const config = require('../config-loader');
const { getOrCreateDeviceId, getLegacyDeviceId } = require('../deviceId');
const { getActiveLicenseKey } = require('./cloud');

const ADMIN = config.licensing.adminPanelUrl;

function postJson(path, body, timeoutMs) {
  return new Promise((resolve) => {
    let url;
    try {
      url = new URL(`${ADMIN}/api/client/${path}`);
    } catch (e) {
      resolve({ success: false, error: 'Licence server address is invalid.' });
      return;
    }
    const payload = JSON.stringify(body);
    const mod = url.protocol === 'https:' ? https : http;
    const req = mod.request({
      hostname: url.hostname,
      port: url.port || (url.protocol === 'https:' ? 443 : 80),
      path: url.pathname,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) },
      timeout: timeoutMs,
    }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(data); } catch (e) { /* not JSON */ }
        if (res.statusCode >= 200 && res.statusCode < 300 && json) resolve({ success: true, data: json });
        else resolve({ success: false, status: res.statusCode, error: json?.error || `Server error (${res.statusCode})`, offline: res.statusCode >= 500 });
      });
    });
    req.on('timeout', () => { req.destroy(); resolve({ success: false, offline: true, error: 'The billing server did not respond. Check your internet connection.' }); });
    req.on('error', () => resolve({ success: false, offline: true, error: 'You appear to be offline. Connect to the internet to view billing.' }));
    req.write(payload);
    req.end();
  });
}

function auth() {
  const key = getActiveLicenseKey();
  if (!key) return null;
  return { key, deviceId: getOrCreateDeviceId(), legacyDeviceId: getLegacyDeviceId() };
}

function registerBillingHandlers(ipcHandlers = {}) {
  const handle = (channel, fn) => {
    const h = async (_, payload = {}) => {
      const creds = auth();
      if (!creds) return { success: false, error: 'No licence key on this computer yet. Activate your licence first.' };
      return fn(creds, payload || {});
    };
    ipcMain.handle(channel, h);
    if (ipcHandlers) ipcHandlers[channel] = h;
  };

  handle('billing:get', (creds) => postJson('billing', creds, 15000));

  handle('billing:createInvoice', (creds, { planIds }) => {
    if (!Array.isArray(planIds) || !planIds.length) return { success: false, error: 'Choose a plan.' };
    return postJson('invoice', { ...creds, planIds }, 15000);
  });

  handle('billing:submitProof', (creds, { invoiceId, method, reference, amountMinor, imageDataUrl }) => {
    if (!invoiceId) return { success: false, error: 'Choose the invoice you paid.' };
    if (typeof imageDataUrl !== 'string' || !imageDataUrl.startsWith('data:image/')) return { success: false, error: 'Attach a photo or screenshot of the payment.' };
    if (imageDataUrl.length > 4.2 * 1024 * 1024) return { success: false, error: 'Image is too large. Use a smaller screenshot.' };
    return postJson('payment-proof', {
      ...creds, invoiceId, method, reference: reference || null,
      amountMinor: Number.isInteger(amountMinor) ? amountMinor : undefined,
      image: { data: imageDataUrl },
    }, 60000);
  });
}

module.exports = { registerBillingHandlers, postJson, shopAuth: auth };
