import React, { useEffect, useState } from 'react';
import { Download, RefreshCw, X, Zap, ExternalLink } from 'lucide-react';

// Global "new version" notice. The main process checks the admin panel feed
// automatically; this only reflects its state.
export default function UpdateBanner() {
  const [state, setState] = useState(null);
  const [dismissedVersion, setDismissedVersion] = useState(null);

  useEffect(() => {
    let alive = true;
    const poll = () => window.api?.appGetUpdateStatus?.().then(s => { if (alive && s) setState(s); }).catch(() => {});
    poll();
    const id = setInterval(poll, 5000);
    return () => { alive = false; clearInterval(id); };
  }, []);

  if (!state || !state.version) return null;
  const { status, version, percent, mandatory, notes, manualDownloadUrl } = state;
  if (!['available', 'downloading', 'downloaded'].includes(status)) return null;

  const install = () => window.api?.appInstallUpdate?.();
  const download = () => {
    if (manualDownloadUrl) window.api?.openExternal?.(manualDownloadUrl);
    else window.api?.appDownloadUpdate?.();
  };

  // Mandatory + ready: block the app until restart
  if (mandatory && status === 'downloaded') {
    return (
      <div className="fixed inset-0 z-[1000] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
        <div className="bg-slate-800 border border-indigo-500/40 rounded-2xl p-6 max-w-md w-full space-y-4 shadow-2xl">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/20 flex items-center justify-center"><Zap className="w-5 h-5 text-indigo-400" /></div>
            <div>
              <p className="text-white font-bold">Required update: v{version}</p>
              <p className="text-xs text-slate-400">This update must be installed to continue. Your data is not affected.</p>
            </div>
          </div>
          {notes && <p className="text-xs text-slate-300 whitespace-pre-line bg-slate-900/60 rounded-xl p-3 max-h-40 overflow-y-auto">{notes}</p>}
          <button onClick={install} className="w-full py-3 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-bold text-sm flex items-center justify-center gap-2">
            <RefreshCw className="w-4 h-4" /> Restart & Install Now
          </button>
        </div>
      </div>
    );
  }

  if (!mandatory && dismissedVersion === `${version}:${status}`) return null;

  return (
    <div className="shrink-0 flex items-center gap-3 px-4 py-2 bg-indigo-600/15 border-b border-indigo-500/30 text-sm">
      <Zap className="w-4 h-4 text-indigo-400 shrink-0" />
      <div className="flex-1 min-w-0 truncate text-slate-200">
        {status === 'available' && <>New version <b>v{version}</b> is available.</>}
        {status === 'downloading' && <>Downloading update <b>v{version}</b>... {percent || 0}%</>}
        {status === 'downloaded' && <>Update <b>v{version}</b> is ready. Restart to install it.</>}
        {mandatory && <span className="ml-2 text-[10px] font-bold uppercase tracking-widest text-amber-400">Required</span>}
      </div>
      {status === 'downloading' && (
        <div className="w-32 h-1.5 bg-slate-700 rounded-full overflow-hidden shrink-0">
          <div className="h-full bg-indigo-500 transition-all" style={{ width: `${percent || 0}%` }} />
        </div>
      )}
      {status === 'available' && (
        <button onClick={download} className="shrink-0 flex items-center gap-1.5 px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold">
          {manualDownloadUrl ? <ExternalLink className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />} Download
        </button>
      )}
      {status === 'downloaded' && (
        <button onClick={install} className="shrink-0 flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold">
          <RefreshCw className="w-3.5 h-3.5" /> Restart now
        </button>
      )}
      {!mandatory && (
        <button onClick={() => setDismissedVersion(`${version}:${status}`)} className="shrink-0 p-1 text-slate-400 hover:text-white" title="Later">
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}
