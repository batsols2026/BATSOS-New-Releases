import React from 'react';
import { AlertTriangle, Phone, LogOut } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export default function CashierLockScreen() {
  const { logout } = useAuth();

  return (
    <div className="fixed inset-0 bg-slate-950 flex items-center justify-center z-[999] p-4">
      <div className="w-full max-w-md">
        <div className="bg-slate-800 border border-red-500/30 rounded-2xl overflow-hidden shadow-2xl">
          {/* Header */}
          <div className="bg-gradient-to-r from-red-600 to-red-500 px-6 py-8 text-center">
            <div className="w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4 border-2 bg-red-700/30 border-red-400/50">
              <AlertTriangle className="w-8 h-8 text-red-300" />
            </div>
            <h1 className="text-2xl font-bold text-white mb-2">
              Service Temporarily Unavailable
            </h1>
            <p className="text-sm text-white/80">
              Please contact your store owner to resolve this issue.
            </p>
          </div>

          {/* Content */}
          <div className="px-6 py-8 space-y-6">
            <div className="bg-red-500/10 border border-red-500/30 rounded-xl p-4">
              <p className="text-sm text-red-300 leading-relaxed">
                The BATPOS system is currently unavailable. Your store owner needs to contact support to resolve the license issue.
              </p>
            </div>

            <div className="bg-slate-900/50 border border-slate-700/50 rounded-xl p-5 space-y-3">
              <p className="text-xs font-bold text-slate-400 uppercase tracking-widest">Support Contact</p>
              <div className="flex items-center gap-3">
                <Phone className="w-5 h-5 text-indigo-400 shrink-0" />
                <div>
                  <p className="text-sm font-mono font-bold text-slate-200">+92 3218459116</p>
                  <p className="text-xs text-slate-500 mt-1">Available 24/7 for support</p>
                </div>
              </div>
            </div>

            <div className="bg-slate-900/60 border border-slate-700/50 rounded-xl p-4">
              <p className="text-xs text-slate-400 leading-relaxed">
                Please inform your store owner that BATPOS support can be reached at the number above to activate or resolve your license.
              </p>
            </div>

            <button
              onClick={logout}
              className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-slate-700 hover:bg-slate-600 text-slate-200 font-bold rounded-xl transition-colors"
            >
              <LogOut className="w-4 h-4" />
              Log Out
            </button>
            <p className="text-center text-[11px] text-slate-500 -mt-2">
              Store owner can log in here to enter a new license key.
            </p>
          </div>
        </div>

        {/* Footer */}
        <p className="text-center text-slate-600 text-xs mt-6">
          BATPOS v2.0 &copy; 2026
        </p>
      </div>
    </div>
  );
}
