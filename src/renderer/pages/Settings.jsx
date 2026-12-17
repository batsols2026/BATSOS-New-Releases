import React, { useState, useEffect, useRef } from 'react';
import { Navigate, Link, useLocation } from 'react-router-dom';
import { Settings as SettingsIcon, Save, Store, Users, Plus, Key, Shield, Briefcase, Edit2, Trash2, AlertTriangle, Database, X, Delete, Printer, Upload, ImageIcon, Tag, Percent, ToggleLeft, ToggleRight, Cloud, Lock, CheckCircle, Clock, PackageOpen, FileDown, RefreshCw, Download, Zap, Globe, Smartphone, CreditCard } from 'lucide-react';
import Toast from '../components/Toast';
import { useAuth } from '../context/AuthContext';
import { MODULE_PERMISSIONS, ACTION_PERMISSIONS } from '../utils/permissions';
import { formatDateTime } from '../utils/dateHelpers';
import PlanBilling from '../components/billing/PlanBilling';
import BackupPanel from '../components/BackupPanel';

const CURRENCIES = [
  ['PKR', 'Pakistani Rupee'], ['INR', 'Indian Rupee'], ['BDT', 'Bangladeshi Taka'], ['LKR', 'Sri Lankan Rupee'], ['NPR', 'Nepalese Rupee'],
  ['AED', 'UAE Dirham'], ['SAR', 'Saudi Riyal'], ['QAR', 'Qatari Riyal'], ['KWD', 'Kuwaiti Dinar'], ['OMR', 'Omani Rial'], ['BHD', 'Bahraini Dinar'],
  ['USD', 'US Dollar'], ['CAD', 'Canadian Dollar'], ['GBP', 'British Pound'], ['EUR', 'Euro'], ['AUD', 'Australian Dollar'], ['NZD', 'New Zealand Dollar'],
  ['TRY', 'Turkish Lira'], ['EGP', 'Egyptian Pound'], ['NGN', 'Nigerian Naira'], ['KES', 'Kenyan Shilling'], ['ZAR', 'South African Rand'],
  ['MYR', 'Malaysian Ringgit'], ['IDR', 'Indonesian Rupiah'], ['PHP', 'Philippine Peso'], ['SGD', 'Singapore Dollar'], ['THB', 'Thai Baht'],
  ['CNY', 'Chinese Yuan'], ['JPY', 'Japanese Yen'], ['KRW', 'South Korean Won'], ['BRL', 'Brazilian Real'], ['MXN', 'Mexican Peso'],
];

const PLAN_DISPLAY = {
  // Multiple format support for admin panel responses
  '7days': { name: '7-Day Trial', cloudBackup: false },
  '7-day': { name: '7-Day Trial', cloudBackup: false },
  'trial': { name: '7-Day Trial', cloudBackup: false },

  '30days': { name: '30-Day Monthly Plan', cloudBackup: true },
  '30-day': { name: '30-Day Monthly Plan', cloudBackup: true },
  'monthly': { name: '30-Day Monthly Plan', cloudBackup: true },
  '1month': { name: '30-Day Monthly Plan', cloudBackup: true },

  '90days': { name: '90-Day Quarterly Plan', cloudBackup: true },
  '90-day': { name: '90-Day Quarterly Plan', cloudBackup: true },
  'quarterly': { name: '90-Day Quarterly Plan', cloudBackup: true },
  '3month': { name: '90-Day Quarterly Plan', cloudBackup: true },

  '180days': { name: '6-Month Plan', cloudBackup: true },
  '180-day': { name: '6-Month Plan', cloudBackup: true },
  '6month': { name: '6-Month Plan', cloudBackup: true },

  '365days': { name: '12-Month Annual Plan', cloudBackup: true },
  '365-day': { name: '12-Month Annual Plan', cloudBackup: true },
  'annual': { name: '12-Month Annual Plan', cloudBackup: true },
  '12month': { name: '12-Month Annual Plan', cloudBackup: true },
  'yearly': { name: '12-Month Annual Plan', cloudBackup: true },

  '730days': { name: '24-Month Plan', cloudBackup: true },
  '730-day': { name: '24-Month Plan', cloudBackup: true },
  '24month': { name: '24-Month Plan', cloudBackup: true },

  'lifetime': { name: 'Lifetime License', cloudBackup: true },
  'permanent': { name: 'Lifetime License', cloudBackup: true }
};

export default function Settings({ subscriptionStatus = 'loading', onLicenseActivated = () => {} }) {
  const { isAdmin, can, user: currentUser } = useAuth();
  const location = useLocation();

  useEffect(() => {
    if (location.hash !== '#billing') return;
    const t = setTimeout(() => document.getElementById('billing')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
    return () => clearTimeout(t);
  }, [location.hash]);
  const [store, setStore] = useState({ name: '', address: '', phone: '', ntn: '', strn: '', region: '', country: '', receipt_footer: '', receipt_printer: '', logo_base64: null, cash_tax_rate: 0, card_tax_rate: 0, allow_credit: 1, allow_partial_payments: 1, require_shift: 0, currency_code: 'PKR', tax_label: 'Tax', tax_id_label: 'Tax ID', tax_id2_label: 'Reg. No.', invoice_prefix: 'INV-' });
  const [perms, setPerms] = useState({ manager: [], cashier: [] });
  const [savingPerms, setSavingPerms] = useState(false);
  const [categories, setCategories] = useState([]);
  const [catInput, setCatInput] = useState('');
  const [printers, setPrinters] = useState([]);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState(null);
  const logoInputRef = useRef(null);
  

  // Category delete confirmation state
  const [catToDelete, setCatToDelete] = useState(null);


  // Reset transactions modal state

  // Cloud Backup state
  const [licenseKey, setLicenseKey] = useState('');
  const [activatingLicense, setActivatingLicense] = useState(false);
  const [loadingLicense, setLoadingLicense] = useState(true);
  const [licenseInfo, setLicenseInfo] = useState({
    keyLastChars: '****',
    plan: 'unknown',
    planName: 'Unknown Plan',
    fullKey: '',
    daysRemaining: 0,
    expiresAt: null,
    paymentStatus: 'active',
    daysUntilSuspension: null,
    active: false,
    isSuspended: false,
    isRevoked: false
  });
  const [cloudBackupEnabled, setCloudBackupEnabled] = useState(false);
  const [showResetModal, setShowResetModal] = useState(false);
  const [resetStep, setResetStep] = useState(1); // 1 = warning, 2 = pin entry
  const [resetPin, setResetPin] = useState('');
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [resetting, setResetting] = useState(false);

  // Full factory reset modal state
  const [showFullResetModal, setShowFullResetModal] = useState(false);
  const [fullResetStep, setFullResetStep] = useState(1);
  const [fullResetPin, setFullResetPin] = useState('');
  const [fullResetConfirmText, setFullResetConfirmText] = useState('');
  const [fullResetting, setFullResetting] = useState(false);

  const [catalogWorking, setCatalogWorking] = useState(false);
  const [appVersion, setAppVersion] = useState('');
  const [updateStatus, setUpdateStatus] = useState({ status: 'idle', version: null, percent: 0, error: null });

const loadLicenseInfo = async () => {
    setLoadingLicense(true);
    try {
      // Get license status from main process via IPC
      // The main process keeps licenseStatus in memory after validation
      const status = await window.api?.cloudGetStatus?.();

      console.log('[Settings] License status from main process:', status);

      console.log('[Settings] License condition check:', {
        'status?.active': status?.active,
        'status?.isSuspended': status?.isSuspended,
        'status?.isRevoked': status?.isRevoked,
        'result': status?.active || status?.isSuspended || status?.isRevoked
      });

      if (status?.active || status?.isSuspended || status?.isRevoked) {
        console.log('[Settings] ✅ SHOWING LICENSE INFO (condition passed)');
        // Show license info for: active, suspended, or revoked licenses
        const fullKey = status.key || '';
        const lastChars = fullKey ? fullKey.slice(-4) : '****';
        const planId = status.plan ? String(status.plan).toLowerCase().trim() : 'unknown';
        const planName = status.planName || PLAN_DISPLAY[planId]?.name || 'Unknown Plan';
        const daysRemaining = typeof status.daysRemaining === 'number' ? status.daysRemaining : 0;
        const expiresAt = status.expiresAt || null;
        const paymentStatus = status.paymentStatus || 'active';
        const daysUntilSuspension = status.daysUntilSuspension || null;
        const isCloudBackupEnabled = status.requires_cloud_backup === true;

        setLicenseInfo({
          keyLastChars: lastChars,
          fullKey: fullKey,
          plan: planId,
          planName: planName,
          daysRemaining: daysRemaining,
          expiresAt: expiresAt,
          paymentStatus: paymentStatus,
          daysUntilSuspension: daysUntilSuspension,
          active: status.active || false,
          isSuspended: status.isSuspended || false,
          isRevoked: status.isRevoked || false
        });

        setCloudBackupEnabled(isCloudBackupEnabled);

        console.log('[Settings] License info updated:', {
          planId,
          planName,
          active: status.active,
          suspended: status.isSuspended,
          revoked: status.isRevoked,
          daysRemaining,
          expiresAt
        });
      } else {
        // No license or invalid license
        setLicenseInfo({
          keyLastChars: '****',
          fullKey: '',
          plan: 'unknown',
          planName: 'No Active License',
          daysRemaining: 0,
          expiresAt: null,
          paymentStatus: 'inactive',
          daysUntilSuspension: null,
          active: false,
          isSuspended: false,
          isRevoked: false
        });
        setCloudBackupEnabled(false);
        console.log('[Settings] No license found');
      }
    } catch (err) {
      console.error('[Settings] Failed to load license info:', err);
      setLicenseInfo({
        keyLastChars: '****',
        fullKey: '',
        plan: 'unknown',
        planName: 'Unknown',
        daysRemaining: 0,
        expiresAt: null,
        paymentStatus: 'inactive',
        daysUntilSuspension: null,
        active: false,
        isSuspended: false,
        isRevoked: false
      });
    } finally {
      setLoadingLicense(false);
    }
  };

  const loadCategories = () => {
    window.api?.posGetCategories?.().then(r => { if (r?.success) setCategories(r.categories); });
  };

  useEffect(() => {
    if (window.api?.getStoreSettings) window.api.getStoreSettings().then(s => {
      if (!s) return;
      setStore(prev => ({ ...prev, ...s, region: s.region ?? s.province ?? '' }));
      try {
        const parsed = JSON.parse(s.role_permissions || '');
        if (parsed?.manager && parsed?.cashier) setPerms(parsed);
      } catch (e) {}
    });
    if (window.api?.getPrinters) window.api.getPrinters().then(list => setPrinters(list || []));
    loadCategories();
    window.api?.appGetVersion?.().then(v => { if (v) setAppVersion(v); });

    // Poll update status while on this page
    const pollUpdate = setInterval(() => {
      window.api?.appGetUpdateStatus?.().then(s => { if (s) setUpdateStatus(s); });
    }, 1500);

    loadLicenseInfo();
    return () => clearInterval(pollUpdate);
  }, []);

  const handleSaveStore = async () => {
    setSaving(true);
    const res = await window.api.saveStoreSettings(store);
    setSaving(false);
    if (res?.success) {
      setToast({ type: 'success', message: 'Store settings saved!' });
      window.dispatchEvent(new CustomEvent('store-settings-changed'));
    } else {
      setToast({ type: 'error', message: res?.error || 'Failed to save' });
    }
  };

  const handleActivateLicense = async () => {
    const key = licenseKey.trim();
    if (!key) return;

    setActivatingLicense(true);
    try {
      console.log('[Settings] Activating license:', { keyLength: key.length });

      const res = await window.api.cloudActivateLicense(key);

      console.log('[Settings] Activation response:', {
        active: res?.active,
        plan: res?.plan,
        daysRemaining: res?.daysRemaining,
        requires_cloud_backup: res?.requires_cloud_backup
      });

      if (res?.active) {
        setLicenseKey('');
        setToast({ type: 'success', message: 'License activated successfully!' });
        await loadLicenseInfo();
        onLicenseActivated();
      } else {
        const errorMsg = res?.isDeviceMismatch
          ? 'This key is already activated on another computer. Contact support to transfer it.'
          : (res?.message || 'Failed to activate license');
        console.error('[Settings] Activation failed:', errorMsg);
        setToast({ type: 'error', message: errorMsg });
      }
    } catch (e) {
      console.error('[Settings] Activation error:', e);
      setToast({ type: 'error', message: `Error: ${e.message}` });
    } finally {
      setActivatingLicense(false);
    }
  };

  const handleAddCategory = async () => {
    const name = catInput.trim();
    if (!name) return;
    try {
      const res = await window.api.posAddCategory({ name });
      if (res?.success) {
        setCatInput('');
        loadCategories();
        setToast({ type: 'success', message: `Category "${name}" added.` });
      } else {
        setToast({ type: 'error', message: res?.error || 'Failed to add category' });
      }
    } catch (e) {
      setToast({ type: 'error', message: `Error: ${e.message}` });
    }
  };

  const handleRemoveCategory = async (name) => {
    const res = await window.api.posRemoveCategory({ name });
    if (res?.success) loadCategories();
    else setToast({ type: 'error', message: res?.error || 'Failed to remove category' });
  };

  const handleExportCatalog = async () => {
    setCatalogWorking(true);
    try {
      const res = await window.api.posExportCatalog();
      if (res?.canceled) return;
      if (res?.success) setToast({ type: 'success', message: `Exported ${res.count} product${res.count !== 1 ? 's' : ''} to file.` });
      else setToast({ type: 'error', message: res?.error || 'Export failed.' });
    } catch (e) {
      setToast({ type: 'error', message: e.message || 'Export failed.' });
    } finally {
      setCatalogWorking(false);
    }
  };

  const handleImportCatalog = async () => {
    setCatalogWorking(true);
    try {
      const res = await window.api.posImportCatalog();
      if (res?.canceled) return;
      if (res?.success) setToast({ type: 'success', message: `Imported ${res.imported} product${res.imported !== 1 ? 's' : ''}. ${res.skipped} skipped (already exist).` });
      else setToast({ type: 'error', message: res?.error || 'Import failed.' });
    } catch (e) {
      setToast({ type: 'error', message: e.message || 'Import failed.' });
    } finally {
      setCatalogWorking(false);
    }
  };

  const handleCheckUpdate = async () => {
    setUpdateStatus({ status: 'checking', version: null, percent: 0, error: null });
    await window.api.appCheckUpdate();
  };

  const handleDownloadUpdate = async () => {
    setUpdateStatus(s => ({ ...s, status: 'downloading', percent: 0 }));
    await window.api.appDownloadUpdate();
  };

  const handleInstallUpdate = () => {
    window.api.appInstallUpdate();
  };

  const openResetModal = () => {
    setResetStep(1);
    setResetPin('');
    setResetConfirmText('');
    setResetting(false);
    setShowResetModal(true);
  };

  const closeResetModal = () => {
    setShowResetModal(false);
    setResetPin('');
    setResetConfirmText('');
    setResetStep(1);
    setResetting(false);
  };

  const handleResetPinKey = (num) => {
    if (resetPin.length < 8) setResetPin(prev => prev + num);
  };

  const handleResetDB = async () => {
    if (resetConfirmText.trim().toUpperCase() !== 'RESET') {
      setToast({ type: 'error', message: 'You must type RESET to confirm.' });
      return;
    }
    if (!resetPin) {
      setToast({ type: 'error', message: 'Admin PIN is required.' });
      return;
    }

    setResetting(true);
    try {
      const res = await window.api.resetDatabase({ adminPin: resetPin });
      if (res?.success) {
        setToast({ type: 'success', message: 'All transactions and sales have been reset.' });
        closeResetModal();
      } else {
        setToast({ type: 'error', message: res?.error || 'Unauthorized or reset failed.' });
        setResetting(false);
      }
    } catch (err) {
      console.error('Reset error:', err);
      setToast({ type: 'error', message: 'Connection error. Could not reach backend.' });
      setResetting(false);
    }
  };

  const openFullResetModal = () => {
    setFullResetStep(1);
    setFullResetPin('');
    setFullResetConfirmText('');
    setFullResetting(false);
    setShowFullResetModal(true);
  };

  const closeFullResetModal = () => {
    setShowFullResetModal(false);
    setFullResetPin('');
    setFullResetConfirmText('');
    setFullResetStep(1);
    setFullResetting(false);
  };

  const handleLogoUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { setToast({ type: 'error', message: 'Logo must be under 5 MB.' }); return; }
    const reader = new FileReader();
    reader.onload = (ev) => setStore(s => ({ ...s, logo_base64: ev.target.result }));
    reader.readAsDataURL(file);
  };

  const handleFullResetDB = async () => {
    if (fullResetConfirmText.trim().toUpperCase() !== 'RESET') {
      setToast({ type: 'error', message: 'You must type RESET to confirm.' });
      return;
    }
    if (!fullResetPin) {
      setToast({ type: 'error', message: 'Admin PIN is required.' });
      return;
    }
    setFullResetting(true);
    try {
      const res = await window.api.resetFullDatabase({ adminPin: fullResetPin });
      if (res?.success) {
        // Relaunch the app — setup wizard will appear on restart
        await window.api.requestRelaunch();
      } else {
        setToast({ type: 'error', message: res?.error || 'Unauthorized or reset failed.' });
        setFullResetting(false);
      }
    } catch (err) {
      console.error('Full reset error:', err.message);
      setToast({ type: 'error', message: `Reset failed: ${err.message || 'Unknown error.'}` });
      setFullResetting(false);
    }
  };

  if (!can('settings')) {
    return <Navigate to="/" replace />;
  }

  const togglePerm = (role, key) => {
    setPerms(p => {
      const list = p[role] || [];
      return { ...p, [role]: list.includes(key) ? list.filter(k => k !== key) : [...list, key] };
    });
  };

  const handleSavePermissions = async () => {
    setSavingPerms(true);
    const res = await window.api.saveRolePermissions({ userId: currentUser.id, permissions: perms });
    setSavingPerms(false);
    if (res?.success) {
      setPerms(res.permissions);
      setToast({ type: 'success', message: 'Roles & access saved. Changes apply immediately.' });
      window.dispatchEvent(new CustomEvent('store-settings-changed'));
    } else {
      setToast({ type: 'error', message: res?.error || 'Failed to save permissions' });
    }
  };

  const inputClass = "w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 text-slate-200 focus:border-indigo-500 focus:outline-none transition-colors";

  return (
    <div className="flex flex-col h-full bg-slate-900 overflow-y-auto px-8 py-6">
      {toast && <Toast type={toast.type} message={toast.message} onClose={() => setToast(null)} />}
      
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-white flex items-center gap-2"><SettingsIcon className="w-6 h-6 text-brand-500" /> Settings</h1>
        <p className="text-slate-400 text-sm">{isAdmin ? 'Store configuration, roles & access, license and updates' : 'Store configuration'}</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 max-w-5xl mb-8">
        {/* Store Settings */}
        <div className="bg-slate-800/50 border border-slate-700/50 rounded-2xl p-6">
          <h2 className="text-sm font-bold text-indigo-400 uppercase tracking-widest flex items-center gap-2 mb-6"><Store className="w-4 h-4" /> Store Information</h2>
          <div className="space-y-4">
            {/* Logo upload */}
            <div>
              <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5 flex items-center gap-1.5">
                <ImageIcon className="w-3.5 h-3.5" /> Shop Logo
              </label>
              <div className="flex items-center gap-4">
                <div className="w-16 h-16 rounded-xl border-2 border-dashed border-slate-600 flex items-center justify-center bg-slate-800 overflow-hidden shrink-0">
                  {store.logo_base64 ? (
                    <img src={store.logo_base64} alt="Logo" className="w-full h-full object-cover" />
                  ) : (
                    <Upload className="w-5 h-5 text-slate-600" />
                  )}
                </div>
                <div className="flex-1 space-y-2">
                  <input ref={logoInputRef} type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
                  <button type="button" onClick={() => logoInputRef.current?.click()}
                    className="w-full flex items-center justify-center gap-2 py-2 bg-slate-700 hover:bg-slate-600 text-slate-200 rounded-xl text-xs font-bold uppercase tracking-widest transition-all border border-slate-600">
                    <Upload className="w-3.5 h-3.5" /> Upload Logo
                  </button>
                  {store.logo_base64 && (
                    <button type="button" onClick={() => setStore(s => ({ ...s, logo_base64: null }))}
                      className="w-full py-1.5 text-xs font-bold text-red-400 hover:text-red-300 uppercase tracking-widest">
                      Remove Logo
                    </button>
                  )}
                  <p className="text-[10px] text-slate-600">PNG or JPG, max 5 MB. Appears in the sidebar.</p>
                </div>
              </div>
            </div>

            <div><label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">Store Name</label><input type="text" value={store.name} onChange={e => setStore({...store, name: e.target.value})} className={inputClass} /></div>
            <div><label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">Address</label><input type="text" value={store.address || ''} onChange={e => setStore({...store, address: e.target.value})} className={inputClass} /></div>
            <div className="grid grid-cols-2 gap-4">
              <div><label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">Phone</label><input type="text" value={store.phone || ''} onChange={e => setStore({...store, phone: e.target.value})} className={inputClass} /></div>
              <div><label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">State / Province / Region</label>
                <input type="text" value={store.region || ''} onChange={e => setStore({...store, region: e.target.value})} className={inputClass} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div><label className="block text-xs font-bold text-slate-500 uppercase mb-1.5 truncate">{store.tax_id_label || 'Tax ID'}</label><input type="text" value={store.ntn || ''} onChange={e => setStore({...store, ntn: e.target.value})} className={inputClass} /></div>
              <div><label className="block text-xs font-bold text-slate-500 uppercase mb-1.5 truncate">{store.tax_id2_label || 'Reg. No.'}</label><input type="text" value={store.strn || ''} onChange={e => setStore({...store, strn: e.target.value})} className={inputClass} /></div>
            </div>
            <div><label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">Receipt Footer</label>
              <textarea value={store.receipt_footer || ''} onChange={e => setStore({...store, receipt_footer: e.target.value})} rows={2} className={inputClass} placeholder="Thank you for shopping!" />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5 flex items-center gap-1.5">
                <Printer className="w-3.5 h-3.5" /> Receipt Printer
              </label>
              <select
                value={store.receipt_printer || ''}
                onChange={e => setStore({...store, receipt_printer: e.target.value})}
                className={inputClass}
              >
                <option value="">— Show print dialog each time —</option>
                {printers.map(p => (
                  <option key={p.name} value={p.name}>
                    {p.name}{p.isDefault ? ' (Default)' : ''}
                  </option>
                ))}
              </select>
              <p className="text-[10px] text-slate-500 mt-1.5">Select your thermal receipt printer to enable silent printing. Leave blank to pick a printer manually each time.</p>
            </div>
            <button onClick={handleSaveStore} disabled={saving} className="w-full bg-brand-600 hover:bg-brand-500 text-white py-3 rounded-xl font-bold flex items-center justify-center gap-2 transition-all disabled:opacity-50">
              <Save className="w-4 h-4" /> {saving ? 'Saving...' : 'Save Settings'}
            </button>
          </div>
        </div>

        {/* User Management & System Tools — admin only */}
        {isAdmin && <div className="space-y-8">
          <div className="bg-slate-800/50 border border-slate-700/50 rounded-2xl p-6">
            <h2 className="text-sm font-bold text-indigo-400 uppercase tracking-widest flex items-center gap-2 mb-3"><Users className="w-4 h-4" /> Users & Logins</h2>
            <p className="text-xs text-slate-400 mb-4 leading-relaxed">App logins (admin, manager, cashier) are part of each staff member's profile. Add people, give them a login and PIN, or remove access from the Staff page.</p>
            <Link to="/staff" className="w-full flex items-center justify-center gap-2 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-bold text-xs uppercase tracking-widest transition-all">
              <Users className="w-3.5 h-3.5" /> Open Staff
            </Link>
          </div>

          {/* System Reset Section */}
          <div className="bg-red-500/5 border border-red-500/20 rounded-2xl p-6">
            <h2 className="text-sm font-bold text-red-400 uppercase tracking-widest flex items-center gap-2 mb-4"><AlertTriangle className="w-4 h-4" /> Danger Zone</h2>
            <button
              onClick={openResetModal}
              className="w-full flex items-center justify-center gap-2 py-3 bg-red-700 hover:bg-red-600 text-white border border-red-800 rounded-xl text-xs font-bold uppercase tracking-widest transition-all group"
            >
              <Database className="w-4 h-4 group-hover:animate-bounce" /> Reset All Transactions & Sales
            </button>
            <button
              onClick={openFullResetModal}
              className="w-full flex items-center justify-center gap-2 py-3 bg-red-700 hover:bg-red-600 text-white border border-red-800 rounded-xl text-xs font-bold uppercase tracking-widest transition-all group mt-3"
            >
              <AlertTriangle className="w-4 h-4 group-hover:animate-bounce" /> Reset Database (Full Factory Reset)
            </button>
          </div>

          <BackupPanel />

          {/* License Status & Cloud Backup Section */}
          <div className={`rounded-2xl p-6 border ${subscriptionStatus === 'active' ? 'bg-emerald-500/5 border-emerald-500/20' : 'bg-slate-800/50 border-slate-700/50'}`}>
            <h2 className={`text-sm font-bold uppercase tracking-widest flex items-center gap-2 mb-5 ${subscriptionStatus === 'active' ? 'text-emerald-400' : 'text-indigo-400'}`}>
              {subscriptionStatus === 'active' ? <CheckCircle className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
              License Status
              {loadingLicense && <div className="ml-auto w-4 h-4 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />}
            </h2>

            {loadingLicense ? (
              <div className="py-12 flex flex-col items-center justify-center gap-3">
                <div className="w-8 h-8 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
                <p className="text-sm text-slate-400">Loading license information...</p>
              </div>
            ) : (licenseInfo.active || licenseInfo.isSuspended || licenseInfo.isRevoked) ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4 mb-4">
                  <div className={`rounded-xl p-4 border ${
                    licenseInfo.isRevoked ? 'bg-red-900/20 border-red-500/30' :
                    licenseInfo.isSuspended ? 'bg-red-500/10 border-red-500/30' :
                    licenseInfo.active ? 'bg-slate-700/50 border-slate-600' :
                    'bg-slate-700/50 border-slate-600'
                  }`}>
                    <p className="text-xs text-slate-500 font-bold uppercase mb-1">Status</p>
                    <p className={`flex items-center gap-2 text-sm font-bold ${
                      licenseInfo.isRevoked ? 'text-red-400' :
                      licenseInfo.isSuspended ? 'text-red-400' :
                      licenseInfo.active ? 'text-emerald-400' :
                      'text-slate-400'
                    }`}>
                      {licenseInfo.isRevoked ? '⛔ Revoked' :
                       licenseInfo.isSuspended ? '⚠️ Suspended' :
                       licenseInfo.active ? (<><CheckCircle className="w-4 h-4" /> Active</>) :
                       'Inactive'}
                    </p>
                  </div>
                  <div className={`rounded-xl p-4 border ${cloudBackupEnabled ? 'bg-emerald-500/10 border-emerald-500/30' : 'bg-slate-700/50 border-slate-600'}`}>
                    <p className="text-xs text-slate-500 font-bold uppercase mb-1">Cloud Backup</p>
                    <p className={`flex items-center gap-2 text-sm font-bold ${cloudBackupEnabled ? 'text-emerald-400' : 'text-slate-400'}`}>
                      <Cloud className="w-4 h-4" /> {cloudBackupEnabled ? 'On' : 'Off'}
                    </p>
                  </div>
                </div>
                <div className="bg-slate-700/50 rounded-xl p-4 border border-slate-600">
                  <p className="text-xs text-slate-500 font-bold uppercase mb-3">License Information</p>
                  <div className="space-y-4 text-xs">
                    <div>
                      <p className="text-slate-400 font-bold mb-1">Current Plan</p>
                      <p className="text-slate-200 text-sm font-bold">
                        {licenseInfo.planName || PLAN_DISPLAY[licenseInfo.plan]?.name || 'Active License'}
                      </p>
                    </div>

                    {licenseInfo.expiresAt && licenseInfo.plan !== 'lifetime' && (
                      <div>
                        <p className="text-slate-400 font-bold mb-1">Next Payment Due</p>
                        <p className="text-emerald-400 text-sm font-bold">
                          {(() => {
                            try {
                              const date = new Date(licenseInfo.expiresAt);
                              return !isNaN(date.getTime()) ? date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : 'Invalid Date';
                            } catch {
                              return 'Invalid Date';
                            }
                          })()}
                        </p>
                      </div>
                    )}

                    {licenseInfo.plan === 'lifetime' && (
                      <div>
                        <p className="text-slate-400 font-bold mb-1">License Type</p>
                        <p className="text-emerald-400 text-sm font-bold">Lifetime (Never expires)</p>
                      </div>
                    )}

                    {licenseInfo.deviceName && (
                      <div>
                        <p className="text-slate-400 font-bold mb-1 flex items-center gap-1"><Smartphone className="w-3 h-3" /> Activated On</p>
                        <p className="text-slate-200 text-sm font-bold truncate">{licenseInfo.deviceName}</p>
                      </div>
                    )}

                    {licenseInfo.needsVerification && (
                      <div className="bg-amber-500/10 border border-amber-500/30 rounded-lg p-3">
                        <p className="text-amber-300 font-bold text-xs">Offline - showing last verified license{licenseInfo.validatedAt ? ` (${formatDateTime(licenseInfo.validatedAt)})` : ''}</p>
                      </div>
                    )}

                    {licenseInfo.plan === '7days' && (
                      <div className="bg-amber-500/10 border border-amber-500/30 rounded-lg p-3">
                        <p className="text-amber-300 font-bold text-xs mb-1">Trial Period</p>
                        <p className="text-amber-200 text-xs">7 days - Upgrade to a paid plan to continue using BATSOS</p>
                      </div>
                    )}

                    {licenseInfo.paymentStatus === 'overdue' && licenseInfo.daysUntilSuspension !== null && (
                      <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-3">
                        <p className="text-red-300 font-bold text-xs mb-1">⚠️ Payment Overdue</p>
                        <p className="text-red-200 text-xs">
                          {licenseInfo.daysUntilSuspension} days remaining before suspension. Contact support to pay.
                        </p>
                      </div>
                    )}

                    {licenseInfo.plan !== 'lifetime' && licenseInfo.daysRemaining !== undefined && (
                      <div className="border-t border-slate-600 pt-3">
                        <p className="text-slate-400 font-bold mb-2">Days Left in Renewal</p>
                        <p className={`text-sm font-bold ${
                          licenseInfo.daysRemaining > 30 ? 'text-emerald-400' :
                          licenseInfo.daysRemaining > 7 ? 'text-amber-400' :
                          'text-red-400'
                        }`}>
                          {licenseInfo.daysRemaining} days
                        </p>
                      </div>
                    )}
                  </div>
                </div>
                <div className="pt-2 space-y-2">
                  {/* Revoked License Warning */}
                  {licenseInfo.isRevoked && (
                    <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-3">
                      <p className="text-xs font-bold text-red-300 mb-1">⛔ License Revoked</p>
                      <p className="text-xs text-red-200 leading-relaxed">
                        Your license has been revoked. You cannot renew this license. Please contact support at +92 3218459116 to get a new license key.
                      </p>
                    </div>
                  )}

                  {/* Suspended License Warning */}
                  {licenseInfo.isSuspended && !licenseInfo.isRevoked && (
                    <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-3">
                      <p className="text-xs font-bold text-red-300 mb-1">⚠️ License Suspended</p>
                      <p className="text-xs text-red-200 leading-relaxed">
                        Your license has been suspended. Please renew your license immediately by contacting support at +92 3218459116.
                      </p>
                    </div>
                  )}

                  {/* Payment Renewal Warning */}
                  {!licenseInfo.isSuspended && !licenseInfo.isRevoked && licenseInfo.daysRemaining !== undefined && licenseInfo.daysRemaining <= 7 && (
                    <div className="bg-amber-500/10 border border-amber-500/30 rounded-lg p-3">
                      <p className="text-xs font-bold text-amber-300 mb-1">⏰ Renewal Due Soon</p>
                      <p className="text-xs text-amber-200 leading-relaxed">
                        Your license renewal is due in {licenseInfo.daysRemaining} days. Contact support to renew before suspension. After 3 days of expiry, your license will be suspended.
                      </p>
                    </div>
                  )}

                  {/* Active License Info */}
                  {licenseInfo.active && !licenseInfo.isSuspended && !licenseInfo.isRevoked && licenseInfo.daysRemaining !== undefined && licenseInfo.daysRemaining > 7 && (
                    <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-lg p-3">
                      <p className="text-xs text-emerald-300 leading-relaxed">
                        ✅ Your license is active. Your data is stored on this computer and backed up automatically every day.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center py-6 gap-4 text-center">
                <div className="w-12 h-12 rounded-2xl border flex items-center justify-center bg-slate-700/60 border-slate-600">
                  <Lock className="w-5 h-5 text-slate-500" />
                </div>
                <div>
                  <p className="text-sm font-bold text-slate-300">Not Activated</p>
                  <p className="text-xs text-slate-500 mt-1 max-w-[220px] leading-relaxed">
                    Activate your license to start using BATSOS.
                  </p>
                </div>
                <input
                  type="text"
                  placeholder="Enter license key..."
                  value={licenseKey}
                  onChange={e => setLicenseKey(e.target.value.toUpperCase())}
                  onKeyDown={e => e.key === 'Enter' && handleActivateLicense()}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl py-2.5 px-4 text-sm text-slate-200 focus:outline-none focus:border-indigo-500 font-mono tracking-widest text-center"
                />
                <button
                  onClick={handleActivateLicense}
                  disabled={activatingLicense || !licenseKey.trim()}
                  className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-xl text-xs font-bold uppercase tracking-widest transition-all"
                >
                  {activatingLicense ? 'Activating...' : 'Activate License'}
                </button>
              </div>
            )}
          </div>
        </div>}
      </div>

      {/* ── Plan & Billing — admin only ── */}
      {isAdmin && (
        <div id="billing" className="max-w-5xl mb-8">
          <div className="bg-slate-800/50 border border-slate-700/50 rounded-2xl p-6">
            <h2 className="text-sm font-bold text-indigo-400 uppercase tracking-widest flex items-center gap-2 mb-1"><CreditCard className="w-4 h-4" /> Plan & Billing</h2>
            <p className="text-xs text-slate-500 mb-6">Your BATSOS plan, invoices and payments. Pay by bank / JazzCash / Easypaisa and upload the payment screenshot here.</p>
            <PlanBilling onLicenseChanged={() => { loadLicenseInfo(); onLicenseActivated(); }} />
          </div>
        </div>
      )}

      {/* ── Categories + Tax Rates Row ── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 max-w-5xl mb-8">
        {/* Categories Management */}
        <div className="bg-slate-800/50 border border-slate-700/50 rounded-2xl p-6">
          <h2 className="text-sm font-bold text-indigo-400 uppercase tracking-widest flex items-center gap-2 mb-5"><Tag className="w-4 h-4" /> Category Management</h2>
          <div className="flex gap-2 mb-4">
            <input
              type="text"
              value={catInput}
              onChange={e => setCatInput(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleAddCategory()}
              placeholder="New category name..."
              className={inputClass + ' flex-1'}
            />
            <button
              onClick={handleAddCategory}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-bold text-xs uppercase tracking-wider transition-all flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" /> Add
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {categories.length === 0 && (
              <p className="text-xs text-slate-500 italic">No categories yet. Add some above.</p>
            )}
            {categories.map(cat => (
              <div key={cat} className="flex items-center gap-1.5 bg-slate-700/60 border border-slate-600 px-3 py-1.5 rounded-full text-sm text-slate-200 font-medium">
                <span>{cat}</span>
                {catToDelete === cat ? (
                  <span className="flex items-center gap-1.5 ml-1">
                    <button
                      onClick={() => { handleRemoveCategory(cat); setCatToDelete(null); }}
                      className="text-[10px] font-bold text-red-400 hover:text-red-300 transition-colors"
                    >Delete</button>
                    <button
                      onClick={() => setCatToDelete(null)}
                      className="text-[10px] font-bold text-slate-500 hover:text-slate-300 transition-colors"
                    >Cancel</button>
                  </span>
                ) : (
                  <button
                    onClick={() => setCatToDelete(cat)}
                    className="text-slate-500 hover:text-red-400 transition-colors ml-0.5"
                    title="Remove"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Tax Rates */}
        <div className="bg-slate-800/50 border border-slate-700/50 rounded-2xl p-6">
          <h2 className="text-sm font-bold text-indigo-400 uppercase tracking-widest flex items-center gap-2 mb-5"><Percent className="w-4 h-4" /> Tax Rates</h2>
          <div className="space-y-5">
            {/* Cash Tax Rate */}
            <div>
              <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">Cash Payment Tax Rate (%)</label>
              <div className="flex gap-2 mb-2">
                {[0, 5, 8, 17].map(v => (
                  <button key={v} onClick={() => setStore(s => ({ ...s, cash_tax_rate: v }))}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold uppercase tracking-widest transition-all border ${store.cash_tax_rate === v ? 'bg-indigo-600 border-indigo-500 text-white' : 'bg-slate-700 border-slate-600 text-slate-400 hover:border-slate-500'}`}>
                    {v}%
                  </button>
                ))}
              </div>
              <input
                type="number"
                min="0"
                max="100"
                value={store.cash_tax_rate ?? 0}
                onChange={e => setStore(s => ({ ...s, cash_tax_rate: Number(e.target.value) }))}
                className={inputClass}
              />
              <p className="text-[10px] text-slate-500 mt-1.5">Applied when customer pays with cash.</p>
            </div>
            {/* Card Tax Rate */}
            <div>
              <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">Card Payment Tax Rate (%)</label>
              <div className="flex gap-2 mb-2">
                {[0, 5, 8, 17].map(v => (
                  <button key={v} onClick={() => setStore(s => ({ ...s, card_tax_rate: v }))}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold uppercase tracking-widest transition-all border ${store.card_tax_rate === v ? 'bg-indigo-600 border-indigo-500 text-white' : 'bg-slate-700 border-slate-600 text-slate-400 hover:border-slate-500'}`}>
                    {v}%
                  </button>
                ))}
              </div>
              <input
                type="number"
                min="0"
                max="100"
                value={store.card_tax_rate ?? 17}
                onChange={e => setStore(s => ({ ...s, card_tax_rate: Number(e.target.value) }))}
                className={inputClass}
              />
              <p className="text-[10px] text-slate-500 mt-1.5">Applied when customer pays by card.</p>
            </div>
            <button onClick={handleSaveStore} disabled={saving} className="w-full bg-brand-600 hover:bg-brand-500 text-white py-3 rounded-xl font-bold flex items-center justify-center gap-2 transition-all disabled:opacity-50">
              <Save className="w-4 h-4" /> {saving ? 'Saving...' : 'Save Tax Rates'}
            </button>
          </div>
        </div>
      </div>

      {/* ── Regional & Invoice ── */}
      <div className="max-w-5xl mb-8">
        <div className="bg-slate-800/50 border border-slate-700/50 rounded-2xl p-6">
          <h2 className="text-sm font-bold text-indigo-400 uppercase tracking-widest flex items-center gap-2 mb-1"><Globe className="w-4 h-4" /> Regional & Invoice</h2>
          <p className="text-xs text-slate-500 mb-6">Currency, tax naming and invoice numbering used on receipts, reports and exports.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">Currency</label>
              <select value={store.currency_code || 'PKR'} onChange={e => setStore(s => ({ ...s, currency_code: e.target.value }))} className={inputClass}>
                {!CURRENCIES.some(([c]) => c === store.currency_code) && store.currency_code && <option value={store.currency_code}>{store.currency_code}</option>}
                {CURRENCIES.map(([code, name]) => <option key={code} value={code}>{code} - {name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">Country</label>
              <input type="text" value={store.country || ''} onChange={e => setStore(s => ({ ...s, country: e.target.value }))} className={inputClass} />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">Invoice number prefix</label>
              <input type="text" maxLength={12} value={store.invoice_prefix ?? ''} onChange={e => setStore(s => ({ ...s, invoice_prefix: e.target.value }))} className={inputClass} placeholder="INV-" />
              <p className="text-[10px] text-slate-500 mt-1">Next invoice e.g. {(store.invoice_prefix ?? '')}000123. Numbering never restarts.</p>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">Tax name</label>
              <input type="text" value={store.tax_label || ''} onChange={e => setStore(s => ({ ...s, tax_label: e.target.value }))} className={inputClass} placeholder="GST / VAT / Sales Tax" />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">Tax ID label</label>
              <input type="text" value={store.tax_id_label || ''} onChange={e => setStore(s => ({ ...s, tax_id_label: e.target.value }))} className={inputClass} placeholder="NTN / VAT No. / GSTIN" />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">Second ID label</label>
              <input type="text" value={store.tax_id2_label || ''} onChange={e => setStore(s => ({ ...s, tax_id2_label: e.target.value }))} className={inputClass} placeholder="STRN / Trade licence" />
            </div>
          </div>
          <button onClick={handleSaveStore} disabled={saving} className="mt-6 bg-brand-600 hover:bg-brand-500 text-white px-6 py-2.5 rounded-xl font-bold text-xs uppercase tracking-widest flex items-center gap-2 transition-all disabled:opacity-50">
            <Save className="w-3.5 h-3.5" /> {saving ? 'Saving...' : 'Save Regional Settings'}
          </button>
        </div>
      </div>

      {/* ── Sales Rules + Roles & Access — admin only ── */}
      {isAdmin && <div className="max-w-5xl mb-8 space-y-8">
        <div className="bg-slate-800/50 border border-slate-700/50 rounded-2xl p-6">
          <h2 className="text-sm font-bold text-indigo-400 uppercase tracking-widest flex items-center gap-2 mb-1"><Tag className="w-4 h-4" /> Sales Rules</h2>
          <p className="text-xs text-slate-500 mb-6">Store-wide checkout options.</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
            {[
              { key: 'allow_credit', title: 'Credit Sales', desc: 'Customers can buy on credit (khata).' },
              { key: 'allow_partial_payments', title: 'Split Payments', desc: 'Pay part now in cash/card, rest on credit.' },
              { key: 'require_shift', title: 'Require Shifts', desc: 'Users must open a shift (cash float) before selling.' },
            ].map(({ key, title, desc }) => (
              <div key={key} className="bg-slate-900/60 border border-slate-700 rounded-xl p-4">
                <div className="flex items-center justify-between mb-2">
                  <p className="text-xs font-bold text-white">{title}</p>
                  <button
                    type="button"
                    onClick={() => setStore(s => ({ ...s, [key]: s[key] ? 0 : 1 }))}
                    className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold uppercase tracking-widest border transition-all ${store[key] ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-400' : 'bg-slate-700 border-slate-600 text-slate-500'}`}
                  >
                    {store[key] ? <ToggleRight className="w-3.5 h-3.5" /> : <ToggleLeft className="w-3.5 h-3.5" />}
                    {store[key] ? 'On' : 'Off'}
                  </button>
                </div>
                <p className="text-[10px] text-slate-500">{desc}</p>
              </div>
            ))}
          </div>
          <button onClick={handleSaveStore} disabled={saving} className="bg-brand-600 hover:bg-brand-500 text-white px-6 py-2.5 rounded-xl font-bold text-xs uppercase tracking-widest flex items-center gap-2 transition-all disabled:opacity-50">
            <Save className="w-3.5 h-3.5" /> {saving ? 'Saving...' : 'Save Sales Rules'}
          </button>
        </div>

        <div className="bg-slate-800/50 border border-slate-700/50 rounded-2xl p-6">
          <h2 className="text-sm font-bold text-indigo-400 uppercase tracking-widest flex items-center gap-2 mb-1"><Shield className="w-4 h-4" /> Roles & Access</h2>
          <p className="text-xs text-slate-500 mb-6">Choose what managers and cashiers can see and do. Admins always have full access. The Register is always available to everyone.</p>
          {[['Modules', MODULE_PERMISSIONS], ['Actions', ACTION_PERMISSIONS]].map(([group, items]) => (
            <div key={group} className="mb-6 border border-slate-700/60 rounded-xl overflow-x-auto">
              <table className="w-full text-sm min-w-[520px]">
                <thead className="bg-slate-900/60 text-[10px] uppercase text-slate-500">
                  <tr>
                    <th className="text-left px-4 py-2">{group}</th>
                    <th className="px-4 py-2 w-28"><span className="inline-flex items-center gap-1 text-amber-300"><Briefcase className="w-3 h-3" /> Manager</span></th>
                    <th className="px-4 py-2 w-28"><span className="inline-flex items-center gap-1 text-emerald-300"><Key className="w-3 h-3" /> Cashier</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {items.map(item => (
                    <tr key={item.key}>
                      <td className="px-4 py-2.5"><p className="text-slate-200 font-medium text-xs">{item.label}</p><p className="text-[10px] text-slate-500">{item.desc}</p></td>
                      {['manager', 'cashier'].map(role => {
                        const locked = role === 'cashier' && item.managerOnly;
                        const on = !locked && (perms[role] || []).includes(item.key);
                        return (
                          <td key={role} className="px-4 py-2.5 text-center">
                            <button
                              type="button"
                              disabled={locked}
                              onClick={() => togglePerm(role, item.key)}
                              title={locked ? 'Not available for cashiers' : ''}
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold uppercase tracking-widest border transition-all disabled:opacity-30 disabled:cursor-not-allowed ${on ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-400' : 'bg-slate-700 border-slate-600 text-slate-500'}`}
                            >
                              {on ? <ToggleRight className="w-3.5 h-3.5" /> : <ToggleLeft className="w-3.5 h-3.5" />}
                              {on ? 'On' : 'Off'}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
          <button onClick={handleSavePermissions} disabled={savingPerms} className="bg-brand-600 hover:bg-brand-500 text-white px-6 py-2.5 rounded-xl font-bold text-xs uppercase tracking-widest flex items-center gap-2 transition-all disabled:opacity-50">
            <Save className="w-3.5 h-3.5" /> {savingPerms ? 'Saving...' : 'Save Roles & Access'}
          </button>
        </div>
      </div>}

      {/* ── Product Catalog Transfer ── */}
      <div className="max-w-5xl mb-8">
        <div className="bg-slate-800/50 border border-slate-700/50 rounded-2xl p-6">
          <h2 className="text-sm font-bold text-indigo-400 uppercase tracking-widest flex items-center gap-2 mb-1"><PackageOpen className="w-4 h-4" /> Product Catalog</h2>
          <p className="text-xs text-slate-500 mb-6">Export your products from this store and import them into another BATSOS installation. Existing products are never overwritten.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="bg-slate-900/60 border border-slate-700 rounded-xl p-5">
              <div className="flex items-center gap-3 mb-3">
                <div className="w-9 h-9 rounded-xl bg-indigo-500/20 flex items-center justify-center shrink-0">
                  <FileDown className="w-4 h-4 text-indigo-400" />
                </div>
                <div>
                  <p className="text-sm font-bold text-white">Export Catalog</p>
                  <p className="text-[10px] text-slate-500 uppercase tracking-widest">Save to JSON file</p>
                </div>
              </div>
              <p className="text-xs text-slate-400 mb-4 leading-relaxed">Saves all products and variants from this store to a file you can share with other stores.</p>
              <button
                onClick={handleExportCatalog}
                disabled={catalogWorking}
                className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-xl font-bold text-xs uppercase tracking-widest flex items-center justify-center gap-2 transition-all"
              >
                {catalogWorking ? <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : <FileDown className="w-3.5 h-3.5" />}
                {catalogWorking ? 'Working...' : 'Export Products'}
              </button>
            </div>

            <div className="bg-slate-900/60 border border-slate-700 rounded-xl p-5">
              <div className="flex items-center gap-3 mb-3">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/20 flex items-center justify-center shrink-0">
                  <PackageOpen className="w-4 h-4 text-emerald-400" />
                </div>
                <div>
                  <p className="text-sm font-bold text-white">Import Catalog</p>
                  <p className="text-[10px] text-slate-500 uppercase tracking-widest">Load from JSON file</p>
                </div>
              </div>
              <p className="text-xs text-slate-400 mb-4 leading-relaxed">Loads products from an exported catalog file. Products already in this store are skipped automatically.</p>
              <button
                onClick={handleImportCatalog}
                disabled={catalogWorking}
                className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-xl font-bold text-xs uppercase tracking-widest flex items-center justify-center gap-2 transition-all"
              >
                {catalogWorking ? <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : <PackageOpen className="w-3.5 h-3.5" />}
                {catalogWorking ? 'Working...' : 'Import Products'}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ── Software Updates ── */}
      <div className="max-w-5xl mb-8">
        <div className="bg-slate-800/50 border border-slate-700/50 rounded-2xl p-6">
          <div className="flex items-center justify-between mb-1">
            <h2 className="text-sm font-bold text-indigo-400 uppercase tracking-widest flex items-center gap-2"><Zap className="w-4 h-4" /> Software Updates</h2>
            {appVersion && <span className="text-xs text-slate-500 font-mono">v{appVersion}</span>}
          </div>
          <p className="text-xs text-slate-500 mb-1">BATSOS checks for updates automatically when it starts and every 4 hours, and lets you know when a new version is ready. Updates replace only the app files - your products, sales and settings are never touched.</p>
          <p className="text-[10px] text-slate-600 mb-6">{updateStatus.lastCheckedAt ? `Last checked: ${formatDateTime(updateStatus.lastCheckedAt)}` : 'Not checked yet this session.'}</p>
          {updateStatus.notes && ['available', 'downloading', 'downloaded'].includes(updateStatus.status) && (
            <div className="mb-4 bg-slate-900/60 border border-slate-700 rounded-xl p-3">
              <p className="text-[10px] uppercase font-bold text-slate-500 mb-1">What's new{updateStatus.mandatory ? ' - required update' : ''}</p>
              <p className="text-xs text-slate-300 whitespace-pre-line">{updateStatus.notes}</p>
            </div>
          )}

          <div className="flex items-center gap-4 flex-wrap">
            {/* Idle / not-available */}
            {(updateStatus.status === 'idle' || updateStatus.status === 'not-available') && (
              <>
                {updateStatus.status === 'not-available' && (
                  <div className="flex items-center gap-2 text-emerald-400 text-sm font-bold">
                    <CheckCircle className="w-4 h-4" /> You are on the latest version
                  </div>
                )}
                <button
                  onClick={handleCheckUpdate}
                  className="flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-bold text-xs uppercase tracking-widest transition-all"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Check Now
                </button>
              </>
            )}

            {/* Checking */}
            {updateStatus.status === 'checking' && (
              <div className="flex items-center gap-2 text-slate-300 text-sm">
                <div className="w-4 h-4 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
                Checking for updates...
              </div>
            )}

            {/* Update available */}
            {updateStatus.status === 'available' && (
              <div className="flex items-center gap-4 flex-wrap">
                <div className="bg-indigo-500/10 border border-indigo-500/30 rounded-xl px-4 py-2.5">
                  <p className="text-sm font-bold text-indigo-300">Update available: v{updateStatus.version}</p>
                  <p className="text-xs text-slate-400 mt-0.5">Download and install to get the latest features and fixes.</p>
                </div>
                <button
                  onClick={handleDownloadUpdate}
                  className="flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-bold text-xs uppercase tracking-widest transition-all"
                >
                  <Download className="w-3.5 h-3.5" /> Download Update
                </button>
              </div>
            )}

            {/* Downloading */}
            {updateStatus.status === 'downloading' && (
              <div className="flex-1 min-w-[200px]">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm text-slate-300 font-bold">Downloading v{updateStatus.version}...</span>
                  <span className="text-sm text-indigo-400 font-mono font-bold">{updateStatus.percent}%</span>
                </div>
                <div className="w-full bg-slate-700 rounded-full h-2">
                  <div
                    className="bg-indigo-500 h-2 rounded-full transition-all duration-300"
                    style={{ width: `${updateStatus.percent}%` }}
                  />
                </div>
              </div>
            )}

            {/* Downloaded - ready to install */}
            {updateStatus.status === 'downloaded' && (
              <div className="flex items-center gap-4 flex-wrap">
                <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl px-4 py-2.5">
                  <p className="text-sm font-bold text-emerald-300">v{updateStatus.version} ready to install</p>
                  <p className="text-xs text-slate-400 mt-0.5">The app will restart to apply the update.</p>
                </div>
                <button
                  onClick={handleInstallUpdate}
                  className="flex items-center gap-2 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-bold text-xs uppercase tracking-widest transition-all"
                >
                  <Zap className="w-3.5 h-3.5" /> Restart & Install
                </button>
              </div>
            )}

            {/* Error */}
            {updateStatus.status === 'error' && (
              <div className="flex items-center gap-4 flex-wrap">
                <div className="bg-red-500/10 border border-red-500/30 rounded-xl px-4 py-2.5">
                  <p className="text-sm font-bold text-red-300">Update check failed</p>
                  <p className="text-xs text-slate-400 mt-0.5 max-w-xs">{updateStatus.error}</p>
                </div>
                <button
                  onClick={handleCheckUpdate}
                  className="flex items-center gap-2 px-5 py-2.5 bg-slate-700 hover:bg-slate-600 text-white rounded-xl font-bold text-xs uppercase tracking-widest transition-all"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Retry
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── Reset Confirmation Modal ── */}
      {showResetModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md bg-slate-900 border border-red-500/30 rounded-2xl shadow-2xl overflow-hidden">
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-red-500/5">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-red-500/20 flex items-center justify-center">
                  <AlertTriangle className="w-5 h-5 text-red-400" />
                </div>
                <div>
                  <p className="text-sm font-bold text-white">Reset Transactions & Sales</p>
                  <p className="text-[10px] text-red-400 font-bold uppercase tracking-widest">Irreversible Action</p>
                </div>
              </div>
              <button onClick={closeResetModal} className="text-slate-500 hover:text-white transition-colors p-1">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              {resetStep === 1 ? (
                <>
                  <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-4 text-sm text-red-300 space-y-2 leading-relaxed">
                    <p className="font-bold text-red-400">The following will be permanently deleted:</p>
                    <ul className="list-disc list-inside text-xs space-y-1 text-red-300/80">
                      <li>All sales records and line items</li>
                      <li>All void logs and audit trail</li>
                      <li>All Khata / credit transactions</li>
                      <li>FBR invoice sequence (resets to 0)</li>
                      <li>All customer balances (reset to 0)</li>
                    </ul>
                    <p className="text-[11px] text-slate-400 pt-1">Products, inventory, and user accounts are NOT affected.</p>
                  </div>
                  <div className="flex gap-3">
                    <button onClick={closeResetModal} className="flex-1 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl font-bold text-xs uppercase tracking-widest transition-all">
                      Cancel
                    </button>
                    <button
                      onClick={() => setResetStep(2)}
                      className="flex-1 py-2.5 bg-red-600 hover:bg-red-500 text-white rounded-xl font-bold text-xs uppercase tracking-widest transition-all"
                    >
                      I Understand, Continue
                    </button>
                  </div>
                </>
              ) : (
                <>
                  {/* PIN Entry */}
                  <div>
                    <p className="text-[10px] text-slate-500 uppercase tracking-widest font-bold mb-3">Step 1 · Enter Admin PIN</p>
                    <div className="flex justify-center gap-3 mb-4">
                      {[...Array(Math.max(resetPin.length, 4))].map((_, i) => (
                        <div key={i} className={`w-3.5 h-3.5 rounded-full border-2 transition-all ${resetPin.length > i ? 'bg-red-500 border-red-500' : 'border-slate-600'}`} />
                      ))}
                    </div>
                    <div className="grid grid-cols-3 gap-3 max-w-[200px] mx-auto">
                      {[1,2,3,4,5,6,7,8,9].map(n => (
                        <button key={n} onClick={() => handleResetPinKey(String(n))} className="h-11 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-lg transition-colors border border-slate-700">
                          {n}
                        </button>
                      ))}
                      <button onClick={() => setResetPin('')} className="h-11 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-500 font-bold text-xs uppercase tracking-tighter transition-colors border border-slate-700">
                        Clear
                      </button>
                      <button onClick={() => handleResetPinKey('0')} className="h-11 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-lg transition-colors border border-slate-700">
                        0
                      </button>
                      <button onClick={() => setResetPin(p => p.slice(0, -1))} className="h-11 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 transition-colors border border-slate-700 flex items-center justify-center">
                        <Delete className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Confirm text */}
                  <div>
                    <p className="text-[10px] text-slate-500 uppercase tracking-widest font-bold mb-2">Step 2 · Type RESET to confirm</p>
                    <input
                      type="text"
                      value={resetConfirmText}
                      onChange={e => setResetConfirmText(e.target.value)}
                      placeholder="Type RESET here"
                      className="w-full bg-slate-800 border border-slate-700 focus:border-red-500 rounded-xl px-4 py-3 text-slate-200 font-mono uppercase tracking-widest focus:outline-none transition-colors"
                    />
                  </div>

                  <div className="flex gap-3">
                    <button onClick={closeResetModal} disabled={resetting} className="flex-1 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl font-bold text-xs uppercase tracking-widest transition-all disabled:opacity-50">
                      Cancel
                    </button>
                    <button
                      onClick={handleResetDB}
                      disabled={resetting || resetConfirmText.trim().toUpperCase() !== 'RESET' || !resetPin}
                      className="flex-1 py-2.5 bg-red-600 hover:bg-red-500 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-xl font-bold text-xs uppercase tracking-widest transition-all flex items-center justify-center gap-2"
                    >
                      {resetting ? (
                        <><div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" /> Resetting...</>
                      ) : (
                        <><Database className="w-3.5 h-3.5" /> Confirm Reset</>
                      )}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
      {/* ── Full Factory Reset Modal ── */}
      {showFullResetModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md bg-slate-900 border border-red-500/30 rounded-2xl shadow-2xl overflow-hidden">
            {/* Header - match Reset modal header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-red-500/5">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-red-500/20 flex items-center justify-center">
                  <AlertTriangle className="w-5 h-5 text-red-400" />
                </div>
                <div>
                  <p className="text-sm font-bold text-white">Full Factory Reset</p>
                  <p className="text-[10px] text-red-400 font-bold uppercase tracking-widest">Deletes Everything — Cannot Be Undone</p>
                </div>
              </div>
              <button onClick={closeFullResetModal} className="text-slate-500 hover:text-white transition-colors p-1">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              {fullResetStep === 1 ? (
                <>
                  <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-4 text-sm text-red-300 space-y-2 leading-relaxed">
                    <p className="font-bold text-red-400">ALL of the following will be permanently deleted:</p>
                    <ul className="list-disc list-inside text-xs space-y-1 text-red-300/80">
                      <li>All sales, transactions and line items</li>
                      <li>All products and variants (catalog)</li>
                      <li>All customers and Khata records</li>
                      <li>All void logs and audit trail</li>
                      <li>FBR invoice sequence (resets to 0)</li>
                    </ul>
                    <p className="text-[11px] text-slate-400 pt-1">The app will restart and launch the setup wizard so you can configure it fresh.</p>
                  </div>
                  <div className="flex gap-3">
                    <button onClick={closeFullResetModal} className="flex-1 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl font-bold text-xs uppercase tracking-widest transition-all">Cancel</button>
                    <button onClick={() => setFullResetStep(2)} className="flex-1 py-2.5 bg-red-600 hover:bg-red-500 text-white rounded-xl font-bold text-xs uppercase tracking-widest transition-all">
                      I Understand, Continue
                    </button>
                  </div>
                </>
              ) : (
                <>
                  {/* PIN Entry */}
                  <div>
                    <p className="text-[10px] text-slate-500 uppercase tracking-widest font-bold mb-3">Step 1 · Enter Admin PIN</p>
                    <div className="flex justify-center gap-3 mb-4">
                      {[...Array(Math.max(fullResetPin.length, 4))].map((_, i) => (
                        <div key={i} className={`w-3.5 h-3.5 rounded-full border-2 transition-all ${fullResetPin.length > i ? 'bg-red-500 border-red-500' : 'border-slate-600'}`} />
                      ))}
                    </div>
                    <div className="grid grid-cols-3 gap-3 max-w-[200px] mx-auto">
                      {[1,2,3,4,5,6,7,8,9].map(n => (
                        <button key={n} onClick={() => setFullResetPin(p => p.length < 8 ? p + String(n) : p)} className="h-11 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-lg transition-colors border border-slate-700">{n}</button>
                      ))}
                      <button onClick={() => setFullResetPin('')} className="h-11 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-500 font-bold text-xs uppercase tracking-tighter transition-colors border border-slate-700">Clear</button>
                      <button onClick={() => setFullResetPin(p => p.length < 8 ? p + '0' : p)} className="h-11 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-lg transition-colors border border-slate-700">0</button>
                      <button onClick={() => setFullResetPin(p => p.slice(0, -1))} className="h-11 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 transition-colors border border-slate-700 flex items-center justify-center">
                        <Delete className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Confirm text */}
                  <div>
                    <p className="text-[10px] text-slate-500 uppercase tracking-widest font-bold mb-2">Step 2 · Type RESET to confirm</p>
                    <input type="text" value={fullResetConfirmText} onChange={e => setFullResetConfirmText(e.target.value)}
                      placeholder="Type RESET here"
                      className="w-full bg-slate-800 border border-slate-700 focus:border-red-500 rounded-xl px-4 py-3 text-slate-200 font-mono uppercase tracking-widest focus:outline-none transition-colors" />
                  </div>
                  <div className="flex gap-3">
                    <button onClick={closeFullResetModal} disabled={fullResetting} className="flex-1 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl font-bold text-xs uppercase tracking-widest transition-all disabled:opacity-50">Cancel</button>
                    <button onClick={handleFullResetDB}
                      disabled={fullResetting || fullResetConfirmText.trim().toUpperCase() !== 'RESET' || !fullResetPin}
                      className="flex-1 py-2.5 bg-red-600 hover:bg-red-500 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-xl font-bold text-xs uppercase tracking-widest transition-all flex items-center justify-center gap-2">
                      {fullResetting
                        ? <><div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" /> Resetting...</>
                        : <><AlertTriangle className="w-3.5 h-3.5" /> Factory Reset</>}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
