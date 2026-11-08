import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(false);

  // Clear any legacy persisted session so the app always launches at the login screen.
  useEffect(() => {
    localStorage.removeItem('vf_auth_user');
  }, []);

  const login = useCallback(async (userId, pin) => {
    if (!window.api?.authLogin) return { success: false, error: 'API not available' };

    const res = await window.api.authLogin({ userId, pin });
    if (res.success) {
      setUser(res.user);
    }
    return res;
  }, []);

  const logout = () => {
    setUser(null);
  };

  const value = {
    user,
    role: user?.role,
    isAdmin: user?.role === 'admin',
    isManager: user?.role === 'manager',
    // convenience: manager has elevated access — all modules — but not store settings or user mgmt
    isElevated: user?.role === 'admin' || user?.role === 'manager',
    login,
    logout,
    loading
  };

  return (
    <AuthContext.Provider value={value}>
      {!loading && children}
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
