import React, { useState, useEffect } from 'react';
import { Outlet, Link, useLocation } from 'react-router-dom';
import { LayoutGrid, BarChart3, Package, Settings, LogOut, ShieldCheck, BookOpen, Sun, Moon, User, Briefcase, Users, AlertTriangle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { BatsosLogoMark } from './BatsosLogo';
import UpdateBanner from './UpdateBanner';

/* ── Inline Theme Toggle Switch ── */
function ThemeSwitch({ theme, onToggle }) {
  const isDark = theme === 'dark';
  return (
    <button
      onClick={onToggle}
      title={isDark ? 'Switch to Day mode' : 'Switch to Night mode'}
      aria-label={isDark ? 'Switch to Day mode' : 'Switch to Night mode'}
      className="w-full flex items-center justify-center xl:justify-between px-3 py-2 rounded-xl transition-all hover:bg-slate-700/20 focus:outline-none focus:ring-2 focus:ring-offset-0 focus:ring-brand-400"
    >
      <div className="flex items-center gap-3">
        <div className={`flex items-center justify-center w-9 h-9 rounded-md shrink-0 ${isDark ? 'bg-slate-700' : 'bg-amber-100'}`}>
          {isDark ? (
            <Sun className="w-5 h-5 text-amber-400" />
          ) : (
            <Moon className="w-5 h-5 text-indigo-600" />
          )}
        </div>
        <div className="hidden xl:block text-left">
          <div className="text-sm font-bold text-surface-400">{isDark ? 'Night' : 'Day'}</div>
          <div className="text-[10px] uppercase tracking-wider text-surface-500">{isDark ? 'Dark Mode' : 'Light Mode'}</div>
        </div>
      </div>

      <div className={`hidden xl:flex relative items-center justify-center w-14 h-7 rounded-full p-1 transition-all duration-300 theme-switch-track ${isDark ? 'bg-slate-700/60 border border-slate-600' : 'bg-indigo-100 border border-indigo-200'}`}>
        <span className={`absolute top-1/2 transform -translate-y-1/2 transition-transform duration-300 theme-switch-thumb ${isDark ? 'left-1' : 'left-8'} w-5 h-5 rounded-full flex items-center justify-center bg-white shadow-md`}>
          {isDark ? <Moon className="w-3 h-3 text-slate-700" /> : <Sun className="w-3 h-3 text-yellow-400" />}
        </span>
      </div>
    </button>
  );
}

const NAV_ITEMS = [
  { name: 'Register',  path: '/',          icon: LayoutGrid },
  { name: 'Reports',   path: '/reports',   icon: BarChart3, accessKey: 'reports' },
  { name: 'Inventory', path: '/inventory', icon: Package,   accessKey: 'inventory' },
  { name: 'Ledger',    path: '/ledger',    icon: BookOpen,  accessKey: 'ledger' },
  { name: 'Staff',     path: '/staff',     icon: Users,     accessKey: 'staff' },
  { name: 'Settings',  path: '/settings',  icon: Settings,  accessKey: 'settings' },
];

export default function AppShell({ billingNotice = null }) {
  const location = useLocation();
  const { user, logout, isAdmin, isManager, can } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [storeInfo, setStoreInfo] = useState({ name: '', logo_base64: null });

  const fetchStoreInfo = () => {
    window.api?.getStoreSettings?.().then(s => {
      if (s) setStoreInfo({ name: s.name || '', logo_base64: s.logo_base64 || null });
    });
  };

  useEffect(() => {
    fetchStoreInfo();
    window.addEventListener('store-settings-changed', fetchStoreInfo);
    return () => window.removeEventListener('store-settings-changed', fetchStoreInfo);
  }, []);

  return (
    <div className="flex h-screen bg-slate-900 text-slate-100 overflow-hidden font-sans">
      {/* Sidebar Navigation: icon rail below xl, full labels from xl up */}
      <nav className="w-20 xl:w-64 bg-slate-800 border-r border-slate-700 flex flex-col justify-between shadow-2xl z-20 transition-all duration-300 shrink-0">
        <div className="min-h-0 overflow-y-auto">
          <div className="flex flex-col items-center xl:items-start xl:px-5 pt-4 pb-3 border-b border-slate-700 shrink-0 gap-1">
            <div className="flex items-center justify-center xl:justify-start gap-2.5 w-full">
              {storeInfo.logo_base64 ? (
                <img
                  src={storeInfo.logo_base64}
                  alt="Store logo"
                  className="w-9 h-9 rounded-lg object-cover shrink-0 border border-slate-600"
                />
              ) : (
                <div className="w-9 h-9 rounded-lg bg-slate-700 border border-slate-600 flex items-center justify-center shrink-0">
                  <span className="text-slate-300 font-black text-base leading-none">
                    {storeInfo.name ? storeInfo.name[0].toUpperCase() : 'S'}
                  </span>
                </div>
              )}
              <div className="hidden xl:block overflow-hidden">
                <p className="text-sm font-bold text-white truncate leading-tight">
                  {storeInfo.name || 'My Store'}
                </p>
              </div>
            </div>

            <div className="hidden xl:flex items-center gap-1.5 mt-1 pl-0.5">
              <BatsosLogoMark size={14} />
              <span className="text-[9px] font-black text-indigo-400 uppercase tracking-[0.2em]">BATSOS</span>
            </div>
          </div>

          <ul className="py-6 space-y-2 px-3">
            {NAV_ITEMS.map((item) => {
              const isActive = item.path === '/' ? location.pathname === '/' : location.pathname.startsWith(item.path);
              const Icon = item.icon;
              const isLocked = item.accessKey && !can(item.accessKey);

              return (
                <li key={item.name}>
                  {isLocked ? (
                    <div className="flex items-center px-4 py-3 rounded-xl text-slate-600 cursor-not-allowed opacity-40 relative group" title={`${item.name} - no access`}>
                      <Icon className="w-5 h-5 mx-auto xl:mx-0" />
                      <span className="ml-3 font-semibold hidden xl:block">{item.name}</span>
                      <div className="absolute left-full ml-4 w-max p-2 bg-slate-950 text-[10px] font-bold uppercase text-white rounded-md opacity-0 group-hover:opacity-100 transition-opacity z-50 shadow-xl border border-slate-700 pointer-events-none tracking-widest">
                        Access Restricted
                      </div>
                    </div>
                  ) : (
                    <Link
                      to={item.path}
                      title={item.name}
                      className={`flex items-center px-4 py-3 rounded-xl transition-all duration-200 ${isActive
                        ? 'bg-brand-500/10 text-brand-400 shadow-[inset_0_0_12px_rgba(30,64,175,0.05)]'
                        : 'text-slate-400 hover:bg-slate-700/50 hover:text-slate-200'
                        }`}
                    >
                      <Icon className={`w-5 h-5 mx-auto xl:mx-0 transition-transform duration-300 ${isActive ? 'drop-shadow-[0_0_8px_rgba(20,184,166,0.3)] scale-110' : ''}`} />
                      <span className="ml-3 font-semibold hidden xl:block">{item.name}</span>
                      {isActive && <div className="ml-auto w-1.5 h-1.5 rounded-full bg-brand-500 hidden xl:block shadow-[0_0_8px_#10b981]" />}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </div>

        <div className="border-t border-slate-700 bg-slate-800/50 backdrop-blur-sm shrink-0">
          <div className="px-3 py-2 border-t border-slate-700">
            <ThemeSwitch theme={theme} onToggle={toggleTheme} />
          </div>

          <div className="p-4 flex items-center justify-center xl:justify-start gap-3">
            <div className="w-10 h-10 rounded-full bg-slate-700 flex items-center justify-center border border-slate-600 shrink-0" title={`${user?.name} (${user?.role})`}>
              {isAdmin ? <ShieldCheck className="w-5 h-5 text-indigo-400" /> : isManager ? <Briefcase className="w-5 h-5 text-amber-400" /> : <User className="w-5 h-5 text-emerald-400" />}
            </div>
            <div className="hidden xl:block overflow-hidden">
              <p className="text-sm font-bold text-white truncate">{user?.name}</p>
              <p className="text-[10px] uppercase font-bold text-slate-500 tracking-tighter">{user?.role}</p>
            </div>
          </div>

          <button
            onClick={logout}
            title="Log Out"
            className="flex items-center justify-center xl:justify-start w-full px-5 py-4 text-slate-400 hover:text-red-400 hover:bg-red-500/5 transition-all group"
          >
            <LogOut className="w-5 h-5 transition-transform group-hover:translate-x-1" />
            <span className="ml-3 font-bold text-sm tracking-tight hidden xl:block">Log Out</span>
          </button>
        </div>
      </nav>

      {/* Main Content Area */}
      <main className="flex-1 min-w-0 relative flex flex-col h-screen overflow-hidden bg-slate-900 border-l border-white/5">
        <UpdateBanner />
        {billingNotice && (
          <div className="shrink-0 flex items-center gap-3 px-4 py-2 bg-amber-500/15 border-b border-amber-500/30 text-sm">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <p className="flex-1 min-w-0 text-amber-100">
              Your BATSOS subscription is overdue. It stops working in <b>{billingNotice.graceDaysLeft} day{billingNotice.graceDaysLeft === 1 ? '' : 's'}</b>.
              {isAdmin ? ' Pay in Settings > Plan & Billing.' : ' Please tell the shop owner.'}
            </p>
            {isAdmin && <Link to="/settings#billing" className="shrink-0 px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-900 text-xs font-bold">Pay now</Link>}
          </div>
        )}
        <div className="flex-1 min-h-0 relative">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
