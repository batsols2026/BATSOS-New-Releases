import React, { useCallback, useEffect, useState } from 'react';
import { CreditCard, Upload, CheckCircle, Clock, AlertTriangle, RefreshCw, Copy, Check, WifiOff, ImageIcon, X } from 'lucide-react';

const METHOD_LABELS = { bank: 'Bank transfer', jazzcash: 'JazzCash', easypaisa: 'Easypaisa', cash: 'Cash', card: 'Card', other: 'Other' };

// Billing amounts are in the plan's currency (not the shop's selling currency)
function fmt(minor, currency) {
  const value = (Number(minor) || 0) / 100;
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency, minimumFractionDigits: value % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(value);
  } catch (e) {
    return `${currency} ${value.toFixed(2)}`;
  }
}

function fmtDate(d) {
  if (!d) return '-';
  const date = new Date(d);
  if (Number.isNaN(date.getTime())) return '-';
  if (date.getUTCFullYear() >= 9999) return 'Never';
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function planText(p) {
  if (!p) return '';
  if (p.billing === 'one_time') return 'one-time';
  const unit = p.interval_count > 1 ? `${p.interval_count} ${p.interval_unit}s` : p.interval_unit;
  return p.billing === 'trial' ? `${unit} trial` : `every ${unit}`;
}

// Shrinks photos/screenshots to a sensible size before upload (max ~2.5 MB as JPEG)
async function compressImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('That file is not an image we can read.'));
      i.src = url;
    });
    const scale = Math.min(1, 1800 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    let quality = 0.85;
    let data = canvas.toDataURL('image/jpeg', quality);
    while (data.length > 2.5 * 1024 * 1024 && quality > 0.35) {
      quality -= 0.15;
      data = canvas.toDataURL('image/jpeg', quality);
    }
    return data;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function CopyValue({ value }) {
  const [copied, setCopied] = useState(false);
  if (!value) return null;
  return (
    <button type="button" onClick={() => { navigator.clipboard?.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
      className="inline-flex items-center gap-1 font-mono text-slate-100 hover:text-white" title="Copy">
      {value} {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3 text-slate-500" />}
    </button>
  );
}

const STATUS_STYLE = {
  open: ['Unpaid', 'bg-amber-500/15 text-amber-300'],
  pending_review: ['Waiting for approval', 'bg-sky-500/15 text-sky-300'],
  paid: ['Paid', 'bg-emerald-500/15 text-emerald-300'],
};

function PayForm({ invoice, methods, onDone, onCancel }) {
  const [method, setMethod] = useState(methods[0]?.type || 'bank');
  const [amount, setAmount] = useState(String(invoice.amount_due_minor / 100));
  const [reference, setReference] = useState('');
  const [image, setImage] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    try {
      setImage(await compressImage(file));
    } catch (err) {
      setError(err.message);
    }
  };

  const submit = async () => {
    setError('');
    const minor = Math.round(Number(amount) * 100);
    if (!(minor > 0)) { setError('Enter the amount you paid.'); return; }
    if (!image) { setError('Attach a screenshot or photo of the payment.'); return; }
    setBusy(true);
    const res = await window.api.billingSubmitProof({ invoiceId: invoice.id, method, reference: reference.trim(), amountMinor: minor, imageDataUrl: image });
    setBusy(false);
    if (!res?.success) { setError(res?.error || 'Upload failed.'); return; }
    onDone();
  };

  const types = [...new Set([...methods.map(m => m.type), 'other'])];

  return (
    <div className="space-y-4 bg-slate-900/60 border border-indigo-500/30 rounded-xl p-4">
      <div className="flex items-center justify-between">
        <p className="text-sm font-bold text-white">Pay {invoice.number} - {fmt(invoice.amount_due_minor, invoice.currency)}</p>
        <button onClick={onCancel} className="p-1 text-slate-400 hover:text-white"><X className="w-4 h-4" /></button>
      </div>

      {methods.length > 0 ? (
        <div className="grid gap-2 sm:grid-cols-2">
          {methods.map(m => (
            <div key={m.id} className="rounded-lg border border-slate-700 bg-slate-800/60 p-3 text-xs space-y-1">
              <p className="text-sm font-bold text-white">{m.title} <span className="text-[10px] font-normal text-slate-400">{METHOD_LABELS[m.type]}</span></p>
              {m.account_name && <p className="text-slate-400">Name: <span className="text-slate-200">{m.account_name}</span></p>}
              {m.account_number && <p className="text-slate-400">Number: <CopyValue value={m.account_number} /></p>}
              {m.iban && <p className="text-slate-400">IBAN: <CopyValue value={m.iban} /></p>}
              {m.instructions && <p className="text-slate-400 whitespace-pre-line">{m.instructions}</p>}
            </div>
          ))}
        </div>
      ) : (
        <p className="text-xs text-slate-400">Contact support for payment details.</p>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block text-xs">
          <span className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Paid via</span>
          <select value={method} onChange={e => setMethod(e.target.value)} className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100">
            {types.map(t => <option key={t} value={t}>{METHOD_LABELS[t] || t}</option>)}
          </select>
        </label>
        <label className="block text-xs">
          <span className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Amount ({invoice.currency})</span>
          <input type="number" min="0" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100" />
        </label>
        <label className="block text-xs">
          <span className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Transaction ID</span>
          <input value={reference} onChange={e => setReference(e.target.value)} placeholder="Optional" className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100" />
        </label>
      </div>

      <div>
        {image ? (
          <div className="relative inline-block">
            <img src={image} alt="Payment proof" className="max-h-40 rounded-lg border border-slate-700" />
            <button onClick={() => setImage(null)} className="absolute -top-2 -right-2 p-1 rounded-full bg-slate-900 border border-slate-600 text-slate-300"><X className="w-3 h-3" /></button>
          </div>
        ) : (
          <label className="flex items-center justify-center gap-2 border-2 border-dashed border-slate-700 rounded-lg py-5 text-sm text-slate-400 cursor-pointer hover:border-indigo-500 hover:text-indigo-300">
            <ImageIcon className="w-4 h-4" /> Attach screenshot / photo of the payment
            <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={pick} />
          </label>
        )}
      </div>

      {error && <p className="text-xs text-red-300">{error}</p>}
      <button onClick={submit} disabled={busy} className="w-full py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-bold flex items-center justify-center gap-2">
        <Upload className="w-4 h-4" /> {busy ? 'Uploading...' : 'Submit payment proof'}
      </button>
    </div>
  );
}

export default function PlanBilling({ compact = false, onLicenseChanged }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(false);
  const [loading, setLoading] = useState(true);
  const [paying, setPaying] = useState(null);
  const [notice, setNotice] = useState('');
  const [busyPlan, setBusyPlan] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await window.api?.billingGet?.();
    setLoading(false);
    const d = res?.data;
    // An incomplete answer from the server must not take down the whole Settings page.
    const complete = d?.license && [d.subscriptions, d.plans, d.invoices, d.payment_methods].every(Array.isArray);
    if (!res?.success || !complete) {
      setError(res?.error || 'Could not load billing.');
      setOffline(!!res?.offline);
      return;
    }
    setError('');
    setOffline(false);
    setData(res.data);
  }, []);

  useEffect(() => { load(); }, [load]);

  const choosePlan = async (plan) => {
    setBusyPlan(plan.id);
    setNotice('');
    const res = await window.api.billingCreateInvoice({ planIds: [plan.id] });
    setBusyPlan(null);
    if (!res?.success) { setError(res?.error || 'Could not create the invoice.'); return; }
    await load();
    setPaying(res.data.invoice.id);
  };

  const recheck = async () => {
    await load();
    onLicenseChanged?.();
  };

  if (loading && !data) {
    return <div className="flex items-center gap-2 text-sm text-slate-400 py-6"><RefreshCw className="w-4 h-4 animate-spin" /> Loading plan & billing...</div>;
  }

  if (!data) {
    return (
      <div className="rounded-xl border border-slate-700 bg-slate-800/50 p-4 text-sm text-slate-300 flex items-start gap-3">
        {offline ? <WifiOff className="w-5 h-5 text-amber-400 shrink-0" /> : <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />}
        <div className="flex-1">
          <p>{error}</p>
          <button onClick={load} className="mt-2 text-xs font-bold text-indigo-300 hover:text-indigo-200">Try again</button>
        </div>
      </div>
    );
  }

  const { license, subscriptions, plans, invoices, payment_methods: methods, business = {} } = data;
  const unpaid = invoices.filter(i => i.status === 'open' || i.status === 'pending_review');
  const paid = invoices.filter(i => i.status === 'paid');
  const basePlan = subscriptions.find(s => s.kind === 'plan');
  const activeAddonIds = subscriptions.filter(s => s.kind === 'addon' && s.status === 'active').map(s => s.plan?.id);
  const expiresSoon = !license.lifetime && license.expires_at && new Date(license.expires_at).getTime() - Date.now() < 7 * 24 * 60 * 60 * 1000;

  return (
    <div className="space-y-5">
      {error && <p className="text-xs text-red-300">{error}</p>}
      {notice && <p className="text-xs text-emerald-300 flex items-center gap-1.5"><CheckCircle className="w-3.5 h-3.5" /> {notice}</p>}

      {/* Current plan */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-700 bg-slate-800/50 p-4">
          <p className="text-[10px] font-bold uppercase text-slate-500">Plan</p>
          <p className="text-sm font-bold text-white mt-1">{basePlan?.plan?.name || plans.find(p => p.code === license.plan)?.name || license.plan}</p>
          {basePlan?.plan && <p className="text-xs text-slate-400">{planText(basePlan.plan)}</p>}
        </div>
        <div className={`rounded-xl border p-4 ${license.status === 'active' && !expiresSoon ? 'border-slate-700 bg-slate-800/50' : 'border-amber-500/40 bg-amber-500/10'}`}>
          <p className="text-[10px] font-bold uppercase text-slate-500">{license.status === 'expired' ? 'Expired on' : 'Valid until'}</p>
          <p className="text-sm font-bold text-white mt-1">{license.lifetime ? 'Lifetime' : fmtDate(license.expires_at)}</p>
          <p className="text-xs text-slate-400">{{ active: 'Active', expired: 'Expired - pay to continue', suspended: 'Suspended', revoked: 'Revoked' }[license.status] || license.status}</p>
        </div>
        <div className="rounded-xl border border-slate-700 bg-slate-800/50 p-4">
          <p className="text-[10px] font-bold uppercase text-slate-500">Add-ons</p>
          {subscriptions.filter(s => s.kind === 'addon').length === 0
            ? <p className="text-sm text-slate-400 mt-1">None</p>
            : subscriptions.filter(s => s.kind === 'addon').map(s => (
              <p key={s.id} className="text-sm text-white mt-1">{s.plan?.name} <span className="text-xs text-slate-400">{s.status === 'active' ? `until ${fmtDate(s.current_period_end)}` : s.status.replace('_', ' ')}</span></p>
            ))}
        </div>
      </div>

      {/* Amount due */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <p className="text-xs font-bold uppercase tracking-widest text-slate-400">Amount due</p>
          <button onClick={recheck} className="text-xs font-bold text-indigo-300 hover:text-indigo-200 flex items-center gap-1"><RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} /> Refresh</button>
        </div>
        {unpaid.length === 0 ? (
          <p className="text-sm text-emerald-300 flex items-center gap-2"><CheckCircle className="w-4 h-4" /> Nothing to pay right now.</p>
        ) : (
          <div className="space-y-3">
            {unpaid.map(inv => {
              const [label, cls] = STATUS_STYLE[inv.status];
              const rejected = inv.payments.find(p => p.status === 'rejected');
              const pending = inv.payments.find(p => p.status === 'pending');
              return (
                <div key={inv.id} className="rounded-xl border border-slate-700 bg-slate-800/50 p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div>
                      <p className="text-sm font-bold text-white">{inv.number} <span className={`ml-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${cls}`}>{label}</span></p>
                      <p className="text-xs text-slate-400 mt-1">{inv.items.map(i => i.description).join(', ')}</p>
                      <p className="text-xs text-slate-500">Due {fmtDate(inv.due_date)}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-lg font-bold text-white">{fmt(inv.amount_due_minor, inv.currency)}</p>
                      {inv.amount_paid_minor > 0 && <p className="text-xs text-slate-400">{fmt(inv.amount_paid_minor, inv.currency)} already paid</p>}
                    </div>
                  </div>
                  {pending && <p className="text-xs text-sky-300 flex items-center gap-1.5"><Clock className="w-3.5 h-3.5" /> Your proof of {fmt(pending.amount_minor, pending.currency)} is being checked. Your licence updates automatically once approved.</p>}
                  {rejected && !pending && <p className="text-xs text-red-300 flex items-center gap-1.5"><AlertTriangle className="w-3.5 h-3.5" /> Last proof was not accepted{rejected.review_note ? `: ${rejected.review_note}` : ''}. Please submit again.</p>}
                  {paying === inv.id ? (
                    <PayForm invoice={inv} methods={methods} onCancel={() => setPaying(null)} onDone={() => { setPaying(null); setNotice('Payment proof submitted. We will verify it shortly.'); load(); }} />
                  ) : (
                    <button onClick={() => { setNotice(''); setPaying(inv.id); }}
                      className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-bold flex items-center gap-2">
                      <CreditCard className="w-4 h-4" /> {pending ? 'Submit another proof' : 'Pay & upload proof'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Plans & add-ons */}
      {(!compact || unpaid.length === 0) && plans.length > 0 && (
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-slate-400 mb-2">Plans & add-ons</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {plans.map(p => {
              const current = (p.type === 'plan' && basePlan?.plan?.id === p.id && basePlan.status !== 'pending') || activeAddonIds.includes(p.id);
              return (
                <div key={p.id} className={`rounded-xl border p-4 flex flex-col gap-2 ${current ? 'border-emerald-500/40 bg-emerald-500/5' : 'border-slate-700 bg-slate-800/50'}`}>
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-bold text-white">{p.name}</p>
                    <span className="text-[10px] font-bold uppercase text-slate-500">{p.type === 'addon' ? 'Add-on' : 'Plan'}</span>
                  </div>
                  {p.description && <p className="text-xs text-slate-400">{p.description}</p>}
                  <p className="text-lg font-bold text-white mt-auto">{fmt(p.price_minor, p.currency)} <span className="text-xs font-normal text-slate-400">{planText(p)}</span></p>
                  {current && !(p.type === 'plan' && license.status === 'expired') ? (
                    <p className="text-xs font-bold text-emerald-300">{p.billing === 'recurring' ? 'Active - renewal invoices appear under Amount due' : 'Current'}</p>
                  ) : p.billing !== 'trial' && (
                    <button onClick={() => choosePlan(p)} disabled={busyPlan === p.id}
                      className="px-3 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 disabled:opacity-50 text-white text-xs font-bold">
                      {busyPlan === p.id ? 'Creating invoice...' : current ? 'Renew' : p.type === 'addon' ? 'Add to my licence' : 'Switch to this plan'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* History */}
      {!compact && paid.length > 0 && (
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-slate-400 mb-2">Payment history</p>
          <div className="rounded-xl border border-slate-700 divide-y divide-slate-700">
            {paid.map(inv => (
              <div key={inv.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <div className="min-w-0">
                  <p className="text-slate-200">{inv.number} <span className="text-xs text-slate-500">{inv.items.map(i => i.description).join(', ')}</span></p>
                  <p className="text-xs text-slate-500">Paid {fmtDate(inv.paid_at)}</p>
                </div>
                <p className="font-bold text-white shrink-0">{fmt(inv.total_minor, inv.currency)}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {(business.support_phone || business.support_email) && (
        <p className="text-xs text-slate-500">Questions about billing? {business.name}: {[business.support_phone, business.support_email].filter(Boolean).join(' - ')}</p>
      )}
    </div>
  );
}
