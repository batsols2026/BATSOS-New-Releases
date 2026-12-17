import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [rolePermissions, setRolePermissions] = useState({ manager: [], cashier: [] });

  // Always start at the login screen: clear any legacy persisted user and any main-process session left by a reload.
  useEffect(() => {
    localStorage.removeItem('vf_auth_user');
    window.api?.authLogout?.();
  }, []);

  const loadPermissions = useCallback(() => {
    window.api?.getStoreSettings?.().then(s => {
      try {
        const parsed = JSON.parse(s?.role_permissions || '');
        if (parsed && Array.isArray(parsed.manager) && Array.isArray(parsed.cashier)) setRolePermissions(parsed);
      } catch (e) {
        // keep previous permissions
      }
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!user) return;
    loadPermissions();
    window.addEventListener('store-settings-changed', loadPermissions);
    return () => window.removeEventListener('store-settings-changed', loadPermissions);
  }, [user, loadPermissions]);

  const login = useCallback(async (userId, pin) => {
    if (!window.api?.authLogin) return { success: false, error: 'API not available' };

    const res = await window.api.authLogin({ userId, pin });
    if (res.success) {
      setUser(res.user);
    }
    return res;
  }, []);

  const logout = useCallback(() => {
    setUser(null);
    window.api?.authLogout?.();
  }, []);

  const can = useCallback((key) => {
    if (!user) return false;
    if (user.role === 'admin') return true;
    return (rolePermissions[user.role] || []).includes(key);
  }, [user, rolePermissions]);

  const value = {
    user,
    role: user?.role,
    isAdmin: user?.role === 'admin',
    isManager: user?.role === 'manager',
    isElevated: user?.role === 'admin' || user?.role === 'manager',
    can,
    login,
    logout,
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
