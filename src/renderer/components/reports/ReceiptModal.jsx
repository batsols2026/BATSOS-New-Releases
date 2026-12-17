import React, { useEffect, useState, useRef } from 'react';
import { formatPKR, formatQty } from '../../utils/formatPKR';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const taxLabel = (d) => d?.store?.tax_label || 'Tax';
const initial = (d) => (d?.store?.name || 'S').trim().charAt(0).toUpperCase();
const taxIdLine = (d) => [
  d?.store?.ntn ? `${d.store.tax_id_label || 'Tax ID'}: ${d.store.ntn}` : '',
  d?.store?.strn ? `${d.store.tax_id2_label || 'Reg. No.'}: ${d.store.strn}` : '',
].filter(Boolean).join(' | ');
const invoiceTitle = (d) => (d?.sale?.tax_amount > 0 ? 'TAX INVOICE' : 'INVOICE');
import { formatDateTime } from '../../utils/dateHelpers';

export default function ReceiptModal({ saleId, onClose, toast, autoPrint = false }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [printing, setPrinting] = useState(false);
  const receiptRef = useRef(null);

  useEffect(() => {
    if (!saleId) return;
    window.api.reprintReceipt({ sale_id: saleId })
      .then(d => { setData(d); setLoading(false); })
      .catch(() => setLoading(false));
  }, [saleId]);

  useEffect(() => {
    if (autoPrint && data && !loading) {
      const timer = setTimeout(() => handlePrint(), 300);
      return () => clearTimeout(timer);
    }
  }, [autoPrint, data, loading]);

  // Build print HTML entirely from data with inline styles — no Tailwind, no innerHTML capture
  const buildPrintHTML = (d) => `<!DOCTYPE html>
<html>
<head>
<style>
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;600;800&display=swap');
  @page { margin: 0; size: 80mm auto; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    font-family: 'Inter', sans-serif;
    width: 80mm;
    padding: 5mm 6mm;
    background: white;
    color: black;
    font-size: 12px;
    line-height: 1.4;
  }
</style>
</head>
<body>

  <div style="text-align:center; margin-bottom:12px;">
    ${d.store?.logo_base64
      ? `<img src="${d.store.logo_base64}" style="width:44px;height:44px;object-fit:cover;border-radius:50%;margin:0 auto 6px auto;display:block;" />`
      : `<div style="width:44px;height:44px;background:black;color:white;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:18px;margin:0 auto 6px auto;">${esc(initial(d))}</div>`}
    <div style="font-weight:800;font-size:14px;text-transform:uppercase;letter-spacing:0.06em;">${esc(d.store?.name || 'BATSOS')}</div>
    <div style="font-size:10px;color:#555;margin-top:3px;">${esc(d.store?.address || '')}</div>
    ${d.store?.phone ? `<div style="font-size:10px;color:#555;">Phone: ${esc(d.store.phone)}</div>` : ''}
    ${taxIdLine(d) ? `<div style="font-size:9px;color:#777;margin-top:2px;">${esc(taxIdLine(d))}</div>` : ''}
  </div>

  <div style="border-top:1px solid black;border-bottom:1px solid black;padding:6px 0;margin-bottom:10px;">
    <div style="display:flex;justify-content:space-between;font-weight:700;font-size:11px;">
      <span>${invoiceTitle(d)}</span>
      <span>${esc(d.sale?.invoice_number || '')}</span>
    </div>
    <div style="font-size:10px;color:#555;margin-top:3px;">Date: ${formatDateTime(d.sale?.created_at)}</div>
    <div style="display:flex;justify-content:space-between;font-size:10px;color:#555;margin-top:2px;">
      <span>Served by: ${esc(d.sale?.cashier_name || '')}</span>
      <span style="font-weight:700;color:black;text-transform:uppercase;">${d.sale?.payment_method === 'khata' ? 'CREDIT' : esc(d.sale?.payment_method || '')}</span>
    </div>
  </div>

  <div style="display:flex;justify-content:space-between;font-size:10px;font-weight:700;border-bottom:1px solid black;padding-bottom:4px;margin-bottom:6px;">
    <span style="width:24px;">QTY</span>
    <span style="flex:1;">DESCRIPTION</span>
    <span style="width:60px;text-align:right;">TOTAL</span>
  </div>

  ${(d.items || []).map(item => `
  <div style="margin-bottom:6px;">
    <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:700;">
      <span style="width:24px;">${formatQty(item.quantity)}</span>
      <span style="flex:1;padding-right:6px;">${esc(item.product_name)}</span>
      <span style="width:60px;text-align:right;">${formatPKR(item.line_total)}</span>
    </div>
    <div style="display:flex;justify-content:space-between;font-size:9px;color:#666;padding-left:24px;">
      <span>${esc(item.variant_desc || '')}</span>
      <span>@${formatPKR(item.unit_price)}</span>
    </div>
  </div>`).join('')}

  <div style="border-top:2px solid black;padding-top:6px;margin-top:8px;">
    <div style="display:flex;justify-content:space-between;font-size:11px;color:#555;margin-bottom:3px;">
      <span>Subtotal</span><span>${formatPKR(d.sale?.subtotal)}</span>
    </div>
    <div style="display:flex;justify-content:space-between;font-size:11px;color:#555;margin-bottom:3px;">
      <span>${esc(taxLabel(d))} (${d.sale?.tax_rate}%)</span><span>${formatPKR(d.sale?.tax_amount)}</span>
    </div>
    ${d.sale?.discount > 0 ? `
    <div style="display:flex;justify-content:space-between;font-size:11px;color:#555;margin-bottom:3px;">
      <span>Discount</span><span>-${formatPKR(d.sale?.discount)}</span>
    </div>` : ''}
    <div style="display:flex;justify-content:space-between;font-weight:800;font-size:13px;border-top:1px solid black;border-bottom:1px solid black;padding:5px 0;margin-top:4px;">
      <span>TOTAL</span><span>${formatPKR(d.sale?.total)}</span>
    </div>
    ${d.returned_total > 0 ? `
    <div style="display:flex;justify-content:space-between;font-size:11px;color:#555;margin-top:3px;">
      <span>Returned / Refunded</span><span>-${formatPKR(d.returned_total)}</span>
    </div>` : ''}
    ${d.sale?.payment_method === 'cash' ? `
    <div style="padding-top:5px;font-size:10px;color:#555;">
      <div style="display:flex;justify-content:space-between;margin-bottom:2px;">
        <span>Cash Tendered:</span><span>${formatPKR(d.sale?.amount_tendered)}</span>
      </div>
      <div style="display:flex;justify-content:space-between;font-weight:700;color:black;">
        <span>Change Given:</span><span>${formatPKR(d.sale?.change_given)}</span>
      </div>
    </div>` : ''}
  </div>

  <div style="text-align:center;margin-top:20px;">
    <div style="font-weight:700;font-size:11px;text-transform:uppercase;letter-spacing:0.05em;">Thank You!</div>
    <div style="font-size:9px;color:#666;margin-top:4px;padding:0 8px;line-height:1.5;">${esc(d.store?.receipt_footer || 'Please keep this receipt for your records.')}</div>
    <div style="margin-top:12px;font-size:8px;color:#aaa;font-family:monospace;letter-spacing:0.15em;">${esc(d.sale?.invoice_number || '')}</div>
    <div style="margin-top:8px;font-size:7px;color:#bbb;font-family:monospace;letter-spacing:0.1em;">POWERED BY BATSOS</div>
  </div>

  ${d.sale?.status === 'voided' ? `
  <div style="position:fixed;top:0;left:0;right:0;bottom:0;display:flex;align-items:center;justify-content:center;pointer-events:none;">
    <div style="border:4px solid red;color:red;font-weight:800;font-size:36px;text-transform:uppercase;letter-spacing:0.15em;padding:8px 16px;transform:rotate(-30deg);opacity:0.7;background:rgba(255,255,255,0.8);">VOIDED</div>
  </div>` : ''}

</body>
</html>`;

  const handlePrint = async () => {
    if (!data) return;
    setPrinting(true);
    try {
      const htmlContent = buildPrintHTML(data);
      if (window.api?.printSilent) {
        const result = await window.api.printSilent(htmlContent);
        if (result.success) {
          toast?.success('Receipt printed successfully.');
          if (autoPrint) onClose();
        } else {
          toast?.error('Print failed: ' + result.error);
        }
      } else {
        toast?.error('Silent printing not supported in this environment.');
      }
    } catch (e) {
      toast?.error('Print error: ' + e.message);
    } finally {
      setPrinting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in">
      <div className="bg-surface-800 border border-surface-600 rounded-card shadow-modal w-full max-w-sm animate-slide-up">

        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-surface-700">
          <h3 className="text-sm font-semibold text-slate-100">Receipt Preview</h3>
          <div className="flex items-center gap-2">
            <button
              onClick={handlePrint}
              disabled={!data || printing}
              className="px-3 py-1.5 text-xs bg-brand-600 hover:bg-brand-700 disabled:opacity-40 text-white rounded-btn flex items-center gap-1.5 transition-colors"
            >
              {printing ? '⏳ Printing…' : '🖨 Reprint'}
            </button>
            <button onClick={onClose} className="text-surface-500 hover:text-slate-300 text-xl leading-none">×</button>
          </div>
        </div>

        {/* Receipt Preview */}
        <div className="p-5 max-h-[70vh] overflow-y-auto">
          {loading ? (
            <div className="space-y-2 animate-skeleton">
              {[...Array(8)].map((_, i) => <div key={i} className="h-4 bg-surface-700 rounded" />)}
            </div>
          ) : !data ? (
            <p className="text-center text-surface-400 py-8">Receipt data not found.</p>
          ) : (
            // On-screen preview: uses inline styles throughout — no Tailwind inside receipt
            <div
              ref={receiptRef}
              style={{
                background: 'white',
                color: 'black',
                fontFamily: 'monospace',
                fontSize: '12px',
                lineHeight: '1.5',
                width: '100%',
                maxWidth: '280px',
                margin: '0 auto',
                padding: '12px 14px',
                borderRadius: '4px',
                border: '1px solid #444',
                position: 'relative',
              }}
            >
              {/* Store header */}
              <div style={{ textAlign: 'center', marginBottom: '10px' }}>
                {data.store?.logo_base64 ? (
                  <img src={data.store.logo_base64} alt="" style={{ width: '40px', height: '40px', objectFit: 'cover', borderRadius: '50%', margin: '0 auto 6px', display: 'block' }} />
                ) : (
                  <div style={{ width: '40px', height: '40px', background: 'black', color: 'white', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: '16px', margin: '0 auto 6px' }}>{initial(data)}</div>
                )}
                <div style={{ fontWeight: 800, fontSize: '13px', textTransform: 'uppercase', letterSpacing: '0.06em' }}>{data.store?.name || 'BATSOS'}</div>
                <div style={{ fontSize: '10px', color: '#555', marginTop: '2px' }}>{data.store?.address}</div>
                {data.store?.phone && <div style={{ fontSize: '10px', color: '#555' }}>Phone: {data.store.phone}</div>}
                {taxIdLine(data) && (
                  <div style={{ fontSize: '9px', color: '#777', marginTop: '2px' }}>{taxIdLine(data)}</div>
                )}
              </div>

              {/* Invoice info */}
              <div style={{ borderTop: '1px solid black', borderBottom: '1px solid black', padding: '5px 0', marginBottom: '8px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, fontSize: '10px' }}>
                  <span>{invoiceTitle(data)}</span><span>{data.sale?.invoice_number}</span>
                </div>
                <div style={{ fontSize: '10px', color: '#555', marginTop: '2px' }}>Date: {formatDateTime(data.sale?.created_at)}</div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: '#555', marginTop: '2px' }}>
                  <span>Served by: {data.sale?.cashier_name}</span>
                  <span style={{ fontWeight: 700, color: 'black', textTransform: 'uppercase' }}>{data.sale?.payment_method === 'khata' ? 'CREDIT' : data.sale?.payment_method}</span>
                </div>
              </div>

              {/* Items header */}
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', fontWeight: 700, borderBottom: '1px solid black', paddingBottom: '3px', marginBottom: '5px' }}>
                <span style={{ width: '22px' }}>QTY</span>
                <span style={{ flex: 1 }}>DESCRIPTION</span>
                <span style={{ width: '55px', textAlign: 'right' }}>TOTAL</span>
              </div>

              {/* Items */}
              {data.items?.map((item, i) => (
                <div key={i} style={{ marginBottom: '5px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', fontWeight: 700 }}>
                    <span style={{ width: '22px' }}>{formatQty(item.quantity)}</span>
                    <span style={{ flex: 1, paddingRight: '4px' }}>{item.product_name}</span>
                    <span style={{ width: '55px', textAlign: 'right' }}>{formatPKR(item.line_total)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '9px', color: '#666', paddingLeft: '22px' }}>
                    <span>{item.variant_desc}</span>
                    <span>@{formatPKR(item.unit_price)}</span>
                  </div>
                </div>
              ))}

              {/* Totals */}
              <div style={{ borderTop: '2px solid black', paddingTop: '5px', marginTop: '6px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: '#555', marginBottom: '2px' }}>
                  <span>Subtotal</span><span>{formatPKR(data.sale?.subtotal)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: '#555', marginBottom: '2px' }}>
                  <span>{taxLabel(data)} ({data.sale?.tax_rate}%)</span><span>{formatPKR(data.sale?.tax_amount)}</span>
                </div>
                {data.sale?.discount > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: '#555', marginBottom: '2px' }}>
                    <span>Discount</span><span>-{formatPKR(data.sale?.discount)}</span>
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, fontSize: '12px', borderTop: '1px solid black', borderBottom: '1px solid black', padding: '4px 0', margin: '4px 0' }}>
                  <span>TOTAL</span><span>{formatPKR(data.sale?.total)}</span>
                </div>
                {data.returned_total > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: '#555', marginBottom: '2px' }}>
                    <span>Returned / Refunded</span><span>-{formatPKR(data.returned_total)}</span>
                  </div>
                )}
                {data.sale?.payment_method === 'cash' && (
                  <div style={{ paddingTop: '4px', fontSize: '10px', color: '#555' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '2px' }}>
                      <span>Cash Tendered:</span><span>{formatPKR(data.sale?.amount_tendered)}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, color: 'black' }}>
                      <span>Change Given:</span><span>{formatPKR(data.sale?.change_given)}</span>
                    </div>
                  </div>
                )}
              </div>

              {/* Footer */}
              <div style={{ textAlign: 'center', marginTop: '16px' }}>
                <div style={{ fontWeight: 700, fontSize: '11px', textTransform: 'uppercase' }}>Thank You!</div>
                <div style={{ fontSize: '9px', color: '#666', marginTop: '3px', lineHeight: '1.4', padding: '0 8px' }}>{data.store?.receipt_footer || 'Please keep this receipt for your records.'}</div>
                <div style={{ marginTop: '8px', fontSize: '8px', color: '#aaa', fontFamily: 'monospace', letterSpacing: '0.15em' }}>{data.sale?.invoice_number}</div>
                <div style={{ marginTop: '6px', fontSize: '7px', color: '#ccc', fontFamily: 'monospace' }}>POWERED BY BATSOS</div>
              </div>

              {data.sale?.status === 'voided' && (
                <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
                  <div style={{ border: '4px solid red', color: 'red', fontWeight: 800, fontSize: '32px', textTransform: 'uppercase', letterSpacing: '0.15em', padding: '6px 14px', transform: 'rotate(-30deg)', opacity: 0.7, background: 'rgba(255,255,255,0.8)' }}>VOIDED</div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}