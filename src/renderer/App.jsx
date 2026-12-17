import React, { useState, useEffect, useRef } from 'react';
import { HashRouter as Router, Routes, Route, useNavigate, Navigate } from 'react-router-dom';
import { createIpcBridge } from './ipcBridge';
import AppShell from './components/AppShell';
import Reports from './pages/Reports';
import Checkout from './pages/Checkout';
import Inventory from './pages/Inventory';
import Ledger from './pages/Ledger';
import Settings from './pages/Settings';
import Staff from './pages/Staff';
import { setMoneyConfig } from './utils/formatPKR';
import Login from './pages/Login';
import SetupWizard from './pages/SetupWizard';
import OnboardingTutorial from './pages/OnboardingTutorial';
import SuspensionScreen from './components/SuspensionScreen';
import CashierLockScreen from './components/CashierLockScreen';
import ErrorBoundary from './components/ErrorBoundary';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';

// Initialize IPC bridge for HTTP-based communication with main process
if (!window.api) {
  window.api = createIpcBridge();
}

// Applies the store currency to every money display in the app
function useStoreCurrency() {
  const [, force] = useState(0);
  useEffect(() => {
    const load = () => window.api?.getStoreSettings?.().then(s => {
      if (s?.currency_code) {
        setMoneyConfig({ currency: s.currency_code });
        force(n => n + 1);
      }
    }).catch(() => {});
    load();
    window.addEventListener('store-settings-changed', load);
    return () => window.removeEventListener('store-settings-changed', load);
  }, []);
}

function RequireAccess({ perm, children }) {
  const { can } = useAuth();
  return can(perm) ? children : <Navigate to="/" replace />;
}

function AppContent() {
  const { user } = useAuth();
  const navigate = useNavigate();
  useStoreCurrency();
  const [setupDone, setSetupDone] = useState(null); // null = loading
  const [subscriptionStatus, setSubscriptionStatus] = useState('loading'); // loading | active | suspended | no-license
  const [licenseReason, setLicenseReason] = useState(''); // suspended | revoked | no-license | verify
  const [gracePeriodInfo, setGracePeriodInfo] = useState(null);
  const [billingNotice, setBillingNotice] = useState(null);
  const [showTutorial, setShowTutorial] = useState(false);
  const [onboardingCompleted, setOnboardingCompleted] = useState(false);
  const [error, setError] = useState(null);
  const prevUserRef = useRef(null);

  // Always land on Register after a fresh login - don't keep the previous user's last route
  useEffect(() => {
    if (user && !prevUserRef.current) {
      navigate('/');
    }
    prevUserRef.current = user;
  }, [user, navigate]);

  useEffect(() => {
    if (!window.api) {
      setError('API not available');
      return;
    }

    // Validate license on startup
    if (window.api.cloudValidateOnStartup) {
      window.api.cloudValidateOnStartup().catch(() => {
        // Silently fail - license will be checked after login
      });
    }

    window.api.setupGetStatus()
      .then(res => {
        setSetupDone(!res.needsSetup);
        setOnboardingCompleted(res.onboarding_completed === true);
        // Tutorial disabled for now - remove this line to re-enable
        // if (!res.needsSetup && !res.onboarding_completed) {
        //   setShowTutorial(true);
        // }
      })
      .catch(err => {
        setError('Failed to check setup status: ' + err.message);
      });
  }, []);

  useEffect(() => {
    if (!user) return;

    Promise.all([
      window.api.cloudGetStatus(),
      window.api.cloudGetGracePeriod?.()
    ])
      .then(([status, grace]) => {
        applyLicenseStatus(status);
        if (grace?.inGracePeriod) {
          setGracePeriodInfo(grace);
        }
      })
      .catch(() => {
        setSubscriptionStatus('active');
      });
  }, [user]);

  // Maps the licence server's answer to what the app shows
  const applyLicenseStatus = (status) => {
    setBillingNotice(status?.active === true && status?.inGrace ? { graceDaysLeft: status.graceDaysLeft || 0 } : null);
    if (status?.active === true) {
      setSubscriptionStatus('active');
      setLicenseReason(status?.needsVerification === true ? 'verify' : '');
    } else if (status?.isDeviceMismatch === true) {
      setSubscriptionStatus('suspended');
      setLicenseReason('device_mismatch');
    } else if (status?.isRevoked === true) {
      setSubscriptionStatus('suspended');
      setLicenseReason('revoked');
    } else if (status?.isSuspended === true) {
      setSubscriptionStatus('suspended');
      setLicenseReason('suspended');
    } else if (status?.isExpired === true) {
      setSubscriptionStatus('suspended');
      setLicenseReason('expired');
    } else if (status?.needsVerification === true) {
      // Network hiccup at startup - cached license is still valid, let them in
      setSubscriptionStatus('active');
      setLicenseReason('verify');
    } else if (status?.hasLicense === false || !status?.key) {
      setSubscriptionStatus('suspended');
      setLicenseReason('no-license');
    } else {
      setSubscriptionStatus('suspended');
      setLicenseReason('verify');
    }
  };

  const handleLicenseActivated = () => {
    setSubscriptionStatus('loading');
    window.api.cloudGetStatus()
      .then(applyLicenseStatus)
      .catch(() => setSubscriptionStatus('active'));
  };

  if (error) {
    return (
      <div className="fixed inset-0 bg-slate-950 flex items-center justify-center p-8">
        <div className="bg-red-900 border border-red-700 rounded-lg p-6 max-w-md text-center">
          <p className="text-red-200 font-bold mb-2">Application Error</p>
          <p className="text-red-100 text-sm mb-4">{error}</p>
          <p className="text-red-300 text-xs">Check browser console (F12) for details</p>
        </div>
      </div>
    );
  }

  if (setupDone === null) {
    return (
      <div className="fixed inset-0 bg-slate-950 flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="w-8 h-8 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
          <p className="text-slate-400 text-sm">Loading...</p>
        </div>
      </div>
    );
  }

  if (!setupDone) {
    return <SetupWizard onComplete={() => {
      setSetupDone(true);
      setShowTutorial(true);
    }} />;
  }

  if (showTutorial) {
    return <OnboardingTutorial onComplete={() => {
      setShowTutorial(false);
      setOnboardingCompleted(true);
    }} />;
  }

  if (!user) {
    return <Login />;
  }

  // Cashiers see a lock screen, admins see license/suspension screens
  if (subscriptionStatus === 'suspended' || subscriptionStatus === 'no-license') {
    if (user?.role === 'cashier') {
      return <CashierLockScreen />;
    }
    return <SuspensionScreen onLicenseActivated={handleLicenseActivated} gracePeriodInfo={gracePeriodInfo} reason={licenseReason} />;
  }

  return (
    <ErrorBoundary>
      <Routes>
        <Route path="/" element={<AppShell billingNotice={billingNotice} />}>
          <Route index element={<Checkout />} />
          <Route path="reports" element={<RequireAccess perm="reports"><Reports /></RequireAccess>} />
          <Route path="inventory" element={<RequireAccess perm="inventory"><Inventory /></RequireAccess>} />
          <Route path="ledger" element={<RequireAccess perm="ledger"><Ledger /></RequireAccess>} />
          <Route path="staff" element={<RequireAccess perm="staff"><Staff /></RequireAccess>} />
          <Route path="settings" element={<RequireAccess perm="settings"><Settings subscriptionStatus={subscriptionStatus} onLicenseActivated={handleLicenseActivated} /></RequireAccess>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </ErrorBoundary>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <Router>
          <AppContent />
        </Router>
      </AuthProvider>
    </ThemeProvider>
  );
}
