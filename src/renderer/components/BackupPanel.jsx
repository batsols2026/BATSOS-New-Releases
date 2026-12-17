import React, { useEffect, useState } from 'react';
import { DatabaseBackup, Cloud, Download, RefreshCw, FolderOpen, RotateCcw, Trash2, AlertTriangle, CheckCircle, X } from 'lucide-react';
import { formatDateTime } from '../utils/dateHelpers';

const fmtSize = (n) => (n >= 1024 * 1024 ? `${(n / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

// Admin-only: automatic backups, manual backup, cloud copies and restore.
export default function BackupPanel() {
  const [status, setStatus] = useState(null);
  const [cloud, setCloud] = useState({ loading: false, list: null, error: null });
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState(null);
  const [pinFor, setPinFor] = useState(null); // { action: 'restore'|'delete', fileName }
  const [pin, setPin] = useState('');

  const load = async () => {
    const s = await window.api?.backupStatus?.();
    if (s?.success) setStatus(s);
  };

  const loadCloud = async () => {
    setCloud(c => ({ ...c, loading: true, error: null }));
    const r = await window.api?.backupCloudList?.();
    setCloud({ loading: false, list: r?.success ? r.backups : null, error: r?.success ? null : (r?.error || 'Could not load cloud backups') });
  };

  useEffect(() => { load(); }, []);
  useEffect(() => { if (status?.cloudEnabled && cloud.list === null && !cloud.loading) loadCloud(); }, [status?.cloudEnabled]);

  const backupNow = async () => {
    setBusy('backup'); setMessage(null);
    const r = await window.api.backupCreate();
    setBusy('');
    if (!r?.success) setMessage({ ok: false, text: r?.error || 'Backup failed' });
    else if (r.cloud && !r.cloud.success) setMessage({ ok: false, text: `Saved on this computer, but the cloud copy failed: ${r.cloud.error}` });
    else setMessage({ ok: true, text: r.cloud ? 'Backup saved on this computer and in the cloud.' : 'Backup saved on this computer.' });
    load();
    if (r?.cloud?.success) loadCloud();
  };

  const download = async (id) => {
    setBusy(`dl-${id}`); setMessage(null);
    const r = await window.api.backupCloudDownload({ id });
    setBusy('');
    setMessage(r?.success ? { ok: true, text: 'Downloaded. It is now in the list above - press Restore to use it.' } : { ok: false, text: r?.error || 'Download failed' });
    load();
  };

  const confirmPin = async () => {
    const { action, fileName } = pinFor;
    setBusy(action); setMessage(null);
    const r = action === 'restore'
      ? await window.api.backupRestore({ fileName, pin })
      : await window.api.backupDelete({ fileName, pin });
    setBusy('');
    if (!r?.success) { setMessage({ ok: false, text: r?.error || 'Failed' }); return; }
    setPinFor(null); setPin('');
    if (action === 'restore') setMessage({ ok: true, text: 'Restoring - BATSOS will restart in a moment...' });
    else load();
  };

  if (!status) return null;
  const btn = 'px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 disabled:opacity-50';

  return (
    <div className="rounded-2xl p-6 border bg-slate-800/50 border-slate-700/50" id="backups">
      <h2 className="text-sm font-bold uppercase tracking-widest flex items-center gap-2 mb-1 text-indigo-400">
        <DatabaseBackup className="w-4 h-4" /> Backup & Restore
      </h2>
      <p className="text-xs text-slate-500 mb-4">
        BATSOS backs up automatically once a day and keeps the last 14 backups on this computer.
        {status.cloudEnabled ? ' Cloud Backup is on: an encrypted copy is also stored online every day.' : ' Add Cloud Backup in Plan & Billing to also keep an encrypted copy online.'}
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4 text-xs">
        <div className={`rounded-xl p-3 border ${status.overdue ? 'bg-amber-500/10 border-amber-500/30' : 'bg-slate-700/40 border-slate-600'}`}>
          <p className="text-slate-500 font-bold uppercase mb-1">Last backup</p>
          <p className="text-slate-200 font-bold">{status.lastLocalAt ? formatDateTime(status.lastLocalAt) : 'Not yet'}</p>
        </div>
        <div className={`rounded-xl p-3 border ${status.cloudEnabled && status.lastCloudError ? 'bg-red-500/10 border-red-500/30' : 'bg-slate-700/40 border-slate-600'}`}>
          <p className="text-slate-500 font-bold uppercase mb-1 flex items-center gap-1"><Cloud className="w-3 h-3" /> Cloud backup</p>
          <p className="text-slate-200 font-bold">
            {!status.cloudEnabled ? 'Off' : status.lastCloudAt ? formatDateTime(status.lastCloudAt) : 'Waiting for first upload'}
          </p>
          {status.cloudEnabled && status.lastCloudError && <p className="text-red-300 mt-1">{status.lastCloudError}</p>}
        </div>
      </div>

      <div className="flex flex-wrap gap-2 mb-4">
        <button onClick={backupNow} disabled={!!busy} className={`${btn} bg-indigo-600 hover:bg-indigo-500 text-white`}>
          <DatabaseBackup className="w-3.5 h-3.5" /> {busy === 'backup' ? 'Backing up...' : 'Back up now'}
        </button>
        <button onClick={() => window.api.backupOpenFolder()} className={`${btn} bg-slate-700 hover:bg-slate-600 text-slate-200`}>
          <FolderOpen className="w-3.5 h-3.5" /> Open backup folder
        </button>
      </div>

      {message && (
        <div className={`mb-4 p-3 rounded-lg text-xs flex gap-2 ${message.ok ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-300' : 'bg-red-500/10 border border-red-500/30 text-red-300'}`}>
          {message.ok ? <CheckCircle className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />} {message.text}
        </div>
      )}

      <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500 mb-2">On this computer</p>
      {status.backups.length === 0 ? (
        <p className="text-xs text-slate-500 mb-4">No backups yet.</p>
      ) : (
        <div className="divide-y divide-slate-700 border border-slate-700 rounded-xl mb-4 max-h-64 overflow-y-auto">
          {status.backups.map(b => (
            <div key={b.fileName} className="flex items-center gap-2 px-3 py-2 text-xs">
              <div className="flex-1 min-w-0">
                <p className="text-slate-200 font-bold">{formatDateTime(b.created)}</p>
                <p className="text-slate-500 truncate">{b.fileName} - {fmtSize(b.size)}</p>
              </div>
              <button onClick={() => { setPinFor({ action: 'restore', fileName: b.fileName }); setPin(''); }} disabled={!!busy} className={`${btn} bg-amber-500/15 hover:bg-amber-500/25 text-amber-300`}>
                <RotateCcw className="w-3.5 h-3.5" /> Restore
              </button>
              <button onClick={() => { setPinFor({ action: 'delete', fileName: b.fileName }); setPin(''); }} disabled={!!busy} title="Delete" className="p-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-300 disabled:opacity-50">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {status.cloudEnabled && (
        <>
          <div className="flex items-center justify-between mb-2">
            <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">In the cloud</p>
            <button onClick={loadCloud} disabled={cloud.loading} className="text-xs text-indigo-300 flex items-center gap-1 disabled:opacity-50">
              <RefreshCw className={`w-3 h-3 ${cloud.loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </div>
          {cloud.error && <p className="text-xs text-red-300 mb-2">{cloud.error}</p>}
          {cloud.list && cloud.list.length === 0 && <p className="text-xs text-slate-500">No cloud backups yet.</p>}
          {cloud.list && cloud.list.length > 0 && (
            <div className="divide-y divide-slate-700 border border-slate-700 rounded-xl max-h-64 overflow-y-auto">
              {cloud.list.map(b => (
                <div key={b.id} className="flex items-center gap-2 px-3 py-2 text-xs">
                  <div className="flex-1 min-w-0">
                    <p className="text-slate-200 font-bold">{formatDateTime(b.created_at)}</p>
                    <p className="text-slate-500 truncate">{fmtSize(b.size_bytes)}</p>
                  </div>
                  <button onClick={() => download(b.id)} disabled={!!busy} className={`${btn} bg-slate-700 hover:bg-slate-600 text-slate-200`}>
                    <Download className="w-3.5 h-3.5" /> {busy === `dl-${b.id}` ? 'Downloading...' : 'Download'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {pinFor && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-slate-800 border border-slate-700 rounded-2xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-white font-bold">{pinFor.action === 'restore' ? 'Restore this backup?' : 'Delete this backup?'}</h3>
              <button onClick={() => setPinFor(null)} className="text-slate-400 hover:text-white"><X className="w-4 h-4" /></button>
            </div>
            {pinFor.action === 'restore' ? (
              <p className="text-xs text-slate-400 mb-3">
                All data will go back to how it was when this backup was made. Sales and changes made after that will be replaced.
                A copy of the current data is saved first, so this can be undone. BATSOS restarts to finish.
              </p>
            ) : (
              <p className="text-xs text-slate-400 mb-3">This backup file will be removed from this computer.</p>
            )}
            <input
              type="password" inputMode="numeric" maxLength={4} autoFocus value={pin}
              onChange={e => setPin(e.target.value.replace(/\D/g, ''))}
              onKeyDown={e => { if (e.key === 'Enter' && pin.length === 4) confirmPin(); }}
              placeholder="Admin PIN"
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-slate-200 text-center tracking-[0.5em] mb-3 focus:outline-none focus:border-indigo-500"
            />
            <button onClick={confirmPin} disabled={pin.length !== 4 || !!busy}
              className={`w-full py-2.5 rounded-lg text-sm font-bold text-white disabled:opacity-50 ${pinFor.action === 'restore' ? 'bg-amber-600 hover:bg-amber-500' : 'bg-red-600 hover:bg-red-500'}`}>
              {busy ? 'Working...' : pinFor.action === 'restore' ? 'Restore & restart' : 'Delete'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
