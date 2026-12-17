import React, { useState, useEffect } from 'react';
import { Lock, AlertTriangle, RefreshCw, Clock, AlertCircle, KeyRound, WifiOff, CreditCard } from 'lucide-react';
import PlanBilling from './billing/PlanBilling';

export default function SuspensionScreen({ onLicenseActivated, gracePeriodInfo, reason }) {
  const [licenseKey, setLicenseKey] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [daysRemaining, setDaysRemaining] = useState(null);
  const [isGracePeriod, setIsGracePeriod] = useState(false);

  useEffect(() => {
    if (gracePeriodInfo) {
      setIsGracePeriod(true);
      setDaysRemaining(gracePeriodInfo.daysRemaining);
    }
  }, [gracePeriodInfo]);

  const handleActivate = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const trimmedKey = licenseKey.trim();
      const result = await window.api.cloudActivateLicense(trimmedKey);
      if (!result || !result.active) {
        let errorMsg = 'License key is not valid or has expired';
        if (result?.message === 'License has been revoked') errorMsg = 'This license has been revoked by the administrator';
        else if (result?.message === 'License is currently suspended') errorMsg = 'This license is currently suspended';
        else if (result?.message === 'License expired') errorMsg = 'License has expired';
        else if (result?.isDeviceMismatch) errorMsg = 'This license key is already activated on another computer. Contact support to transfer it.';
        else if (result?.message) errorMsg = result.message;
        setError(errorMsg);
        setLoading(false);
        return;
      }
      setLicenseKey('');
      onLicenseActivated();
    } catch (err) {
      setError('Network error. Please check your connection and try again.');
      setLoading(false);
    }
  };

  const isHardBlock = reason === 'suspended' || reason === 'revoked' || reason === 'device_mismatch';
  const isExpired = reason === 'expired';
  const isVerifyMode = reason === 'verify';

  // Header gradient + border color
  const gradientCls = isGracePeriod
    ? 'from-amber-600 to-amber-500'
    : isHardBlock
    ? 'from-red-600 to-red-500'
    : isVerifyMode
    ? 'from-amber-600 to-amber-500'
    : 'from-indigo-600 to-indigo-500';

  const borderCls = isGracePeriod ? 'border-amber-500/30'
    : isHardBlock ? 'border-red-500/30'
    : isVerifyMode ? 'border-amber-500/30'
    : 'border-indigo-500/30';

  const HeaderIcon = isGracePeriod ? Clock
    : isHardBlock ? Lock
    : isVerifyMode ? WifiOff
    : KeyRound;

  const iconRingCls = isGracePeriod ? 'bg-amber-700/30 border-amber-400/50 text-amber-300'
    : isHardBlock ? 'bg-red-700/30 border-red-400/50 text-red-300'
    : isVerifyMode ? 'bg-amber-700/30 border-amber-400/50 text-amber-300'
    : 'bg-indigo-700/30 border-indigo-400/50 text-indigo-300';

  const title = isGracePeriod ? 'Grace Period Active'
    : reason === 'revoked' ? 'License Revoked'
    : reason === 'suspended' ? 'Service Suspended'
    : isExpired ? 'Subscription Expired'
    : reason === 'device_mismatch' ? 'License In Use On Another Device'
    : isVerifyMode ? 'License Verification Needed'
    : 'Activate Your License';

  const subtitle = isGracePeriod
    ? `Your license expired. ${daysRemaining} day${daysRemaining !== 1 ? 's' : ''} remaining to renew.`
    : reason === 'revoked' ? 'This license has been permanently revoked. Please contact support.'
    : reason === 'suspended' ? 'Access has been suspended by the administrator.'
    : isExpired ? 'Pay your invoice below - BATSOS unlocks as soon as the payment is approved.'
    : reason === 'device_mismatch' ? 'Each license key can only be used on one computer.'
    : isVerifyMode ? 'Could not reach the license server. Re-enter your key to verify.'
    : 'Enter the license key provided to you to unlock BATSOS.';

  const alertCls = isHardBlock
    ? 'bg-red-500/10 border-red-500/30 text-red-300 text-red-200'
    : isVerifyMode
    ? 'bg-amber-500/10 border-amber-500/30 text-amber-300 text-amber-200'
    : 'bg-indigo-500/10 border-indigo-500/30 text-indigo-300 text-indigo-200';

  const [alertTitle_text, alertBody_text] = isHardBlock
    ? reason === 'revoked'
      ? ['License Revoked', 'This key has been permanently disabled. You need a new license key.']
      : reason === 'device_mismatch'
      ? ['Already Activated Elsewhere', 'This key is bound to a different computer. To move it to this computer, contact support so they can release the old device - then activate again here.']
      : ['Access Locked', 'POS functionality is locked. Contact your administrator to restore access.']
    : isExpired
    ? ['Payment Needed', 'Your subscription has ended. Pay the invoice below and upload the payment screenshot - or enter a new key underneath.']
    : isVerifyMode
    ? ['Verification Required', 'Re-enter your license key below to re-verify with the server.']
    : ['License Required', 'Enter the license key that was assigned to your store to get started.'];

  return (
    <div className="fixed inset-0 bg-slate-950 flex items-center justify-center z-[999] p-4">
      <div className={`w-full ${isExpired ? 'max-w-3xl max-h-[96vh] overflow-y-auto' : 'max-w-md'}`}>
        <div className={`bg-slate-800 border rounded-2xl overflow-hidden shadow-2xl ${borderCls}`}>
          <div className={`bg-gradient-to-r ${gradientCls} px-6 py-8 text-center`}>
            <div className={`w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4 border-2 ${iconRingCls}`}>
              <HeaderIcon className="w-8 h-8" />
            </div>
            <h1 className="text-2xl font-bold text-white mb-2">{title}</h1>
            <p className="text-sm text-white/80">{subtitle}</p>
          </div>

          <div className="px-6 py-8 space-y-6">
            {isGracePeriod && daysRemaining !== null && (
              <div className={`${daysRemaining <= 2 ? 'bg-red-500/10 border-red-500/30' : 'bg-amber-500/10 border-amber-500/30'} border rounded-xl p-4 flex items-start gap-3`}>
                {daysRemaining <= 2
                  ? <AlertCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
                  : <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />}
                <div>
                  <p className={`text-sm font-bold mb-1 ${daysRemaining <= 2 ? 'text-red-300' : 'text-amber-300'}`}>
                    Grace Period Countdown
                  </p>
                  <p className={`text-xs leading-relaxed ${daysRemaining <= 2 ? 'text-red-200' : 'text-amber-200'}`}>
                    {daysRemaining === 1
                      ? 'Last day! Renew today to avoid service interruption.'
                      : `${daysRemaining} days remaining. After this, new sales will be blocked.`}
                  </p>
                </div>
              </div>
            )}

            {!isGracePeriod && (
              <div className={`border rounded-xl p-4 flex items-start gap-3 ${
                isHardBlock ? 'bg-red-500/10 border-red-500/30'
                : isVerifyMode ? 'bg-amber-500/10 border-amber-500/30'
                : 'bg-indigo-500/10 border-indigo-500/30'
              }`}>
                {isHardBlock
                  ? <AlertTriangle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
                  : isVerifyMode
                  ? <WifiOff className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                  : <AlertCircle className="w-5 h-5 text-indigo-400 shrink-0 mt-0.5" />}
                <div>
                  <p className={`text-sm font-bold mb-1 ${isHardBlock ? 'text-red-300' : isVerifyMode ? 'text-amber-300' : 'text-indigo-300'}`}>
                    {alertTitle_text}
                  </p>
                  <p className={`text-xs leading-relaxed ${isHardBlock ? 'text-red-200' : isVerifyMode ? 'text-amber-200' : 'text-indigo-200'}`}>
                    {alertBody_text}
                  </p>
                </div>
              </div>
            )}

            {isExpired && (
              <div className="space-y-3">
                <p className="text-sm font-bold text-white flex items-center gap-2"><CreditCard className="w-4 h-4 text-indigo-400" /> Plan & Billing</p>
                <PlanBilling compact onLicenseChanged={onLicenseActivated} />
                <button type="button" onClick={onLicenseActivated}
                  className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-lg text-sm flex items-center justify-center gap-2">
                  <RefreshCw className="w-4 h-4" /> Payment approved? Check again
                </button>
                <p className="text-[11px] text-slate-500 text-center pt-2">Or enter a different licence key:</p>
              </div>
            )}

            <form onSubmit={handleActivate} className="space-y-4">
              {error && (
                <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-lg">
                  <p className="text-xs text-red-300 font-medium">{error}</p>
                </div>
              )}
              <div>
                <label className="block text-xs font-bold text-slate-400 mb-2 uppercase tracking-widest">
                  License Key
                </label>
                <input
                  type="text"
                  value={licenseKey}
                  onChange={(e) => setLicenseKey(e.target.value.toUpperCase())}
                  placeholder="Paste or type your license key"
                  autoFocus
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl py-3 px-4 text-slate-200 text-center font-mono text-sm uppercase focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                />
              </div>
              <button
                type="submit"
                disabled={loading || !licenseKey}
                className="w-full py-3 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold rounded-lg uppercase tracking-widest text-sm transition-all flex items-center justify-center gap-2"
              >
                {loading
                  ? <><RefreshCw className="w-4 h-4 animate-spin" /> Verifying...</>
                  : isVerifyMode ? 'Verify License' : 'Activate License'}
              </button>
            </form>

            <div className="pt-4 border-t border-slate-700">
              <p className="text-xs text-slate-400 text-center leading-relaxed font-bold">
                Contact Support: <span className="text-slate-200 font-mono">+92 3218459116</span>
              </p>
            </div>
          </div>
        </div>
        <p className="text-center text-slate-600 text-xs mt-6">BATSOS &copy; 2026</p>
      </div>
    </div>
  );
}
