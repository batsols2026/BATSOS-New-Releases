import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { Lock, User as UserIcon, Delete } from 'lucide-react';
import Toast from '../components/Toast';
import { BatposWordmark } from '../components/BatposLogo';

export default function Login() {
  const { login } = useAuth();
  const [users, setUsers] = useState([]);
  const [selectedUser, setSelectedUser] = useState(null);
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (!selectedUser || loading) return;

      if (e.key >= '0' && e.key <= '9') {
        handleKeyPress(parseInt(e.key));
      } else if (e.key === 'Backspace') {
        handleBackspace();
      } else if (e.key === 'Escape') {
        handleClear();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedUser, loading, pin]);

  useEffect(() => {
    if (window.api?.authGetUsers) {
      window.api.authGetUsers().then(res => {
        if (res.success) setUsers(res.users);
      });
    }
  }, []);

  const handleKeyPress = (num) => {
    if (!selectedUser) return;
    if (pin.length < 4) {
      setPin(prev => prev + num);
      setError(false);
    }
  };

  const handleBackspace = () => {
    setPin(prev => prev.slice(0, -1));
    setError(false);
  };

  const handleClear = () => {
    setPin('');
    setError(false);
  };

  useEffect(() => {
    const submitLogin = async () => {
      if (pin.length === 4 && selectedUser) {
        setLoading(true);
        const res = await login(selectedUser.id, pin);
        if (!res.success) {
          setError(true);
          setPin('');
          setToast({ type: 'error', message: res.error });
        }
        setLoading(false);
      }
    };
    submitLogin();
  }, [pin, selectedUser, login]);

  return (
    <div className="fixed inset-0 bg-slate-950 flex flex-col md:flex-row items-center justify-center p-4 md:p-10 font-sans overflow-hidden">
      {toast && <Toast type={toast.type} message={toast.message} onClose={() => setToast(null)} />}
      
      {/* Visual Background Decor */}
      <div className="absolute top-0 left-0 w-full h-full opacity-10 pointer-events-none overflow-hidden">
        <div className="absolute -top-20 -left-20 w-80 h-80 bg-indigo-500 rounded-full blur-[120px]" />
        <div className="absolute bottom-40 right-10 w-60 h-60 bg-purple-500 rounded-full blur-[100px]" />
      </div>

      {/* Left Side: User Selection */}
      <div className="w-full md:w-1/2 max-w-lg mb-10 md:mb-0 md:pr-10 z-10">
        <div className="mb-8">
          <BatposWordmark size="lg" className="mb-4" />
          <p className="text-slate-400 text-sm">Please select your profile to continue</p>
        </div>

        <div className="grid grid-cols-2 gap-4">
          {users.map(user => (
            <button
              key={user.id}
              onClick={() => { setSelectedUser(user); setPin(''); setError(false); }}
              className={`p-4 rounded-2xl border transition-all duration-300 flex flex-col items-center gap-3 ${
                selectedUser?.id === user.id
                  ? 'bg-brand-600/20 border-brand-500 shadow-lg shadow-brand-500/10 scale-[1.02]'
                  : 'bg-slate-900/50 border-slate-800 hover:border-slate-700 hover:bg-slate-900'
              }`}
            >
              <div className={`w-12 h-12 rounded-full flex items-center justify-center ${
                selectedUser?.id === user.id ? 'bg-brand-500 text-white' : 'bg-slate-800 text-slate-400'
              }`}>
                <UserIcon className="w-6 h-6" />
              </div>
              <div className="text-center">
                <p className="text-sm font-semibold text-white">{user.name}</p>
                <p className="text-[10px] uppercase tracking-wider text-slate-500 font-bold">{user.role}</p>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Right Side: PIN Pad */}
      <div className={`w-full max-w-xs bg-slate-900/50 backdrop-blur-xl border border-white/5 p-8 rounded-[40px] shadow-2xl z-10 transition-all duration-300 ${
        error ? 'animate-shake' : ''
      }`}>
        <div className="text-center mb-8">
          <div className="w-16 h-16 bg-brand-600/20 rounded-2xl flex items-center justify-center mx-auto mb-4 border border-brand-500/20">
            {loading ? (
               <div className="w-6 h-6 border-2 border-brand-500 border-t-transparent rounded-full animate-spin" />
            ) : (
              <Lock className="w-6 h-6 text-brand-500" />
            )}
          </div>
          <h2 className="text-xl font-bold text-white uppercase tracking-widest">Enter PIN</h2>
          <p className="text-[11px] text-slate-500 mt-1 uppercase font-bold tracking-tighter">Enter 4-digit code</p>
        </div>

        {/* PIN Indicators */}
        <div className="flex justify-center gap-4 mb-10">
          {[...Array(4)].map((_, i) => (
            <div
              key={i}
              className={`w-4 h-4 rounded-full border-2 transition-all duration-300 ${
                pin.length > i 
                  ? 'bg-brand-500 border-brand-500 scale-110' 
                  : error ? 'border-red-500 animate-pulse' : 'border-slate-700'
              }`}
            />
          ))}
        </div>

        {/* Number Pad */}
        <div className="grid grid-cols-3 gap-6">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9].map(num => (
            <button
              key={num}
              onClick={() => handleKeyPress(num)}
              disabled={loading || !selectedUser}
              className="w-14 h-14 rounded-full flex items-center justify-center text-xl font-bold text-white hover:bg-white/5 active:bg-white/10 transition-colors bg-white/0 border border-transparent active:border-white/10"
            >
              {num}
            </button>
          ))}
          <button
            onClick={handleClear}
            disabled={loading || !selectedUser}
            className="w-14 h-14 rounded-full flex items-center justify-center text-xs font-bold text-slate-500 hover:text-slate-300 uppercase tracking-tighter"
          >
            Clear
          </button>
          <button
            onClick={() => handleKeyPress(0)}
            disabled={loading || !selectedUser}
            className="w-14 h-14 rounded-full flex items-center justify-center text-xl font-bold text-white hover:bg-white/5 active:bg-white/10 transition-colors"
          >
            0
          </button>
          <button
            onClick={handleBackspace}
            disabled={loading || !selectedUser}
            className="w-14 h-14 rounded-full flex items-center justify-center text-slate-500 hover:text-slate-300 transition-colors"
          >
            <Delete className="w-6 h-6" />
          </button>
        </div>
      </div>

      <style>{`
        @keyframes shake {
          0%, 100% { transform: translateX(0); }
          25% { transform: translateX(-8px); }
          75% { transform: translateX(8px); }
        }
        .animate-shake { animation: shake 0.2s ease-in-out infinite; animation-iteration-count: 2; }
      `}</style>
    </div>
  );
}
