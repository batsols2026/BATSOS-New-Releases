import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Users, Plus, Edit2, KeyRound, UserX, UserCheck, CalendarCheck, CalendarDays, Wallet, X, Check, ChevronLeft, ChevronRight, ShieldCheck, Briefcase, User } from 'lucide-react';
import Toast from '../components/Toast';
import { useAuth } from '../context/AuthContext';
import { formatPKR, getCurrencySymbol } from '../utils/formatPKR';
import { toISO, formatDisplayDate, formatDateTime } from '../utils/dateHelpers';

const STATUS = [
  { id: 'present',  short: 'P',  label: 'Present',  cls: 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300' },
  { id: 'late',     short: 'LT', label: 'Late',     cls: 'bg-lime-500/20 border-lime-500/50 text-lime-300' },
  { id: 'half_day', short: 'H',  label: 'Half day', cls: 'bg-sky-500/20 border-sky-500/50 text-sky-300' },
  { id: 'absent',   short: 'A',  label: 'Absent',   cls: 'bg-red-500/20 border-red-500/50 text-red-300' },
  { id: 'leave',    short: 'LV', label: 'Leave',    cls: 'bg-amber-500/20 border-amber-500/50 text-amber-300' },
  { id: 'holiday',  short: 'OFF',label: 'Off / Holiday', cls: 'bg-slate-500/20 border-slate-500/50 text-slate-300' },
];
const STATUS_BY_ID = Object.fromEntries(STATUS.map(s => [s.id, s]));
const LEAVE_TYPES = ['casual', 'sick', 'annual', 'unpaid', 'other'];
const PAY_TYPES = { salary: 'Salary payment', advance: 'Advance', bonus: 'Bonus', deduction: 'Deduction' };

const inp = 'w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-slate-200 focus:border-indigo-500 focus:outline-none';
const toMinor = (v) => Math.round((Number(v) || 0) * 100);
const thisMonth = () => toISO(new Date()).slice(0, 7);
const shiftMonth = (ym, delta) => {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
const monthLabel = (ym) => new Date(`${ym}-01T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

function Modal({ title, onClose, children, footer, wide }) {
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
      <div className={`bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl w-full ${wide ? 'max-w-2xl' : 'max-w-md'} max-h-[90vh] flex flex-col`}>
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between">
          <h2 className="text-lg font-bold text-white">{title}</h2>
          <button onClick={onClose} className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800"><X className="w-5 h-5" /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-6 space-y-4">{children}</div>
        {footer && <div className="px-6 py-4 border-t border-slate-800 flex justify-end gap-2">{footer}</div>}
      </div>
    </div>
  );
}

function Field({ label, children, hint }) {
  return (
    <label className="block">
      <span className="block text-[10px] font-bold text-slate-500 uppercase mb-1">{label}</span>
      {children}
      {hint && <span className="block text-[10px] text-slate-500 mt-1">{hint}</span>}
    </label>
  );
}

function RoleBadge({ role }) {
  if (!role) return <span className="text-[10px] text-slate-500">No app login</span>;
  const map = {
    admin: ['bg-indigo-500/20 text-indigo-300', ShieldCheck],
    manager: ['bg-amber-500/20 text-amber-300', Briefcase],
    cashier: ['bg-emerald-500/20 text-emerald-300', User],
  };
  const [cls, Icon] = map[role] || map.cashier;
  return <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${cls}`}><Icon className="w-3 h-3" />{role}</span>;
}

/* ─────────────────────────── Directory ─────────────────────────── */
function StaffForm({ staff, canPayroll, onClose, onSaved, actorId }) {
  const [form, setForm] = useState({
    id: staff?.id,
    name: staff?.name || '',
    phone: staff?.phone || '',
    national_id: staff?.national_id || '',
    address: staff?.address || '',
    designation: staff?.designation || '',
    joining_date: staff?.joining_date || toISO(new Date()),
    salary_type: staff?.salary_type || 'monthly',
    salary_amount: staff?.salary_amount != null ? staff.salary_amount / 100 : '',
    notes: staff?.notes || '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }));

  const save = async () => {
    if (!form.name.trim()) { setError('Name is required.'); return; }
    setBusy(true);
    const res = await window.api.staffSave({ actorId, staff: { ...form, salary_amount: toMinor(form.salary_amount) } });
    setBusy(false);
    if (!res?.success) { setError(res?.error || 'Could not save.'); return; }
    onSaved();
  };

  return (
    <Modal title={staff ? 'Edit Staff Member' : 'Add Staff Member'} onClose={onClose} wide
      footer={<button onClick={save} disabled={busy} className="px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold text-sm">{busy ? 'Saving...' : 'Save'}</button>}>
      {error && <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-sm text-red-300">{error}</div>}
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Full name"><input autoFocus value={form.name} onChange={set('name')} className={inp} /></Field>
        <Field label="Job title / designation"><input value={form.designation} onChange={set('designation')} placeholder="e.g. Sales Assistant" className={inp} /></Field>
        <Field label="Phone"><input value={form.phone} onChange={set('phone')} className={inp} /></Field>
        <Field label="National ID"><input value={form.national_id} onChange={set('national_id')} className={inp} /></Field>
        <Field label="Joining date"><input type="date" value={form.joining_date || ''} onChange={set('joining_date')} className={inp} /></Field>
        <Field label="Address"><input value={form.address} onChange={set('address')} className={inp} /></Field>
      </div>
      {canPayroll && (
        <div className="grid sm:grid-cols-2 gap-4 p-4 rounded-xl bg-slate-800/40 border border-slate-700/60">
          <Field label="Pay type">
            <select value={form.salary_type} onChange={set('salary_type')} className={inp}>
              <option value="monthly">Monthly salary</option>
              <option value="daily">Daily wage</option>
              <option value="hourly">Hourly wage</option>
            </select>
          </Field>
          <Field label={`Amount (${getCurrencySymbol()}) per ${form.salary_type === 'monthly' ? 'month' : form.salary_type === 'daily' ? 'day' : 'hour'}`}>
            <input type="number" min="0" step="any" value={form.salary_amount} onChange={set('salary_amount')} className={inp} />
          </Field>
        </div>
      )}
      <Field label="Notes"><textarea rows={2} value={form.notes} onChange={set('notes')} className={inp} /></Field>
    </Modal>
  );
}

function AccessForm({ staff, isAdmin, actorId, onClose, onSaved }) {
  const [enabled, setEnabled] = useState(!!staff.has_login);
  const [role, setRole] = useState(staff.has_login ? staff.login_role : 'cashier');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const isSelf = staff.user_id === actorId;

  const save = async () => {
    setError('');
    if (enabled && pin && !/^\d{4}$/.test(pin)) { setError('PIN must be exactly 4 digits.'); return; }
    if (enabled && !staff.has_login && !pin) { setError('Set a 4-digit PIN for this login.'); return; }
    setBusy(true);
    const res = await window.api.staffSetAccess({ actorId, staffId: staff.id, enabled, role, pin: pin || null });
    setBusy(false);
    if (!res?.success) { setError(res?.error || 'Could not update access.'); return; }
    onSaved();
  };

  return (
    <Modal title={`App Access - ${staff.name}`} onClose={onClose}
      footer={<button onClick={save} disabled={busy} className="px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold text-sm">{busy ? 'Saving...' : 'Save Access'}</button>}>
      {error && <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-sm text-red-300">{error}</div>}
      <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-800/60 border border-slate-700">
        <span>
          <span className="block text-sm font-bold text-white">Can log in to BATSOS</span>
          <span className="block text-[11px] text-slate-500">Shows on the login screen with a 4-digit PIN.</span>
        </span>
        <input type="checkbox" checked={enabled} disabled={isSelf} onChange={e => setEnabled(e.target.checked)} className="w-5 h-5" />
      </label>
      {enabled && (
        <>
          <Field label="Role" hint="What each role can do is set in Settings > Roles & Access.">
            <select value={role} disabled={isSelf} onChange={e => setRole(e.target.value)} className={inp}>
              <option value="cashier">Cashier</option>
              {isAdmin && <option value="manager">Manager</option>}
              {isAdmin && <option value="admin">Admin (full access)</option>}
            </select>
          </Field>
          <Field label={staff.has_login ? 'New PIN (leave blank to keep current)' : '4-digit PIN'}>
            <input type="password" inputMode="numeric" maxLength={4} value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} className={inp + ' font-mono tracking-[0.5em]'} />
          </Field>
        </>
      )}
      {isSelf && <p className="text-[11px] text-slate-500">You cannot change your own access level.</p>}
    </Modal>
  );
}

function Directory({ actorId, isAdmin, canPayroll, notify }) {
  const [rows, setRows] = useState([]);
  const [showInactive, setShowInactive] = useState(false);
  const [editing, setEditing] = useState(null);
  const [access, setAccess] = useState(null);
  const [confirm, setConfirm] = useState(null);

  const load = useCallback(async () => {
    const res = await window.api.staffList({ actorId, includeInactive: showInactive });
    if (res?.success) setRows(res.data);
    else notify('error', res?.error);
  }, [actorId, showInactive, notify]);
  useEffect(() => { load(); }, [load]);

  const toggleActive = async (s) => {
    const res = await window.api.staffSetActive({ actorId, staffId: s.id, active: !s.active });
    setConfirm(null);
    if (res?.success) { notify('success', s.active ? `${s.name} deactivated` : `${s.name} re-activated`); load(); }
    else notify('error', res?.error);
  };

  const payLabel = (s) => s.salary_amount == null ? '' : `${formatPKR(s.salary_amount)} / ${s.salary_type === 'monthly' ? 'month' : s.salary_type === 'daily' ? 'day' : 'hour'}`;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <label className="flex items-center gap-2 text-xs text-slate-400"><input type="checkbox" checked={showInactive} onChange={e => setShowInactive(e.target.checked)} /> Show former staff</label>
        <button onClick={() => setEditing({})} className="px-4 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-bold text-sm flex items-center gap-2"><Plus className="w-4 h-4" /> Add Staff</button>
      </div>

      <div className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(17rem,1fr))]">
        {rows.map(s => (
          <div key={s.id} className={`rounded-2xl border p-4 space-y-3 ${s.active ? 'bg-slate-800/40 border-slate-700/60' : 'bg-slate-900 border-slate-800 opacity-60'}`}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-white font-bold truncate">{s.name}</p>
                <p className="text-xs text-slate-400 truncate">{s.designation || 'Staff'}</p>
              </div>
              <RoleBadge role={s.has_login ? s.login_role : null} />
            </div>
            <div className="text-[11px] text-slate-400 space-y-0.5">
              {s.phone && <p>Phone: {s.phone}</p>}
              {s.joining_date && <p>Joined: {formatDisplayDate(s.joining_date)}</p>}
              {canPayroll && s.salary_amount != null && <p>Pay: {payLabel(s)}</p>}
            </div>
            <div className="flex gap-1.5 pt-1">
              <button onClick={() => setEditing(s)} className="flex-1 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs font-bold text-slate-300 hover:text-white flex items-center justify-center gap-1"><Edit2 className="w-3 h-3" /> Edit</button>
              {s.active ? (
                <button onClick={() => setAccess(s)} className="flex-1 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs font-bold text-indigo-300 hover:text-indigo-200 flex items-center justify-center gap-1"><KeyRound className="w-3 h-3" /> Access</button>
              ) : null}
              {s.user_id !== actorId && (
                <button onClick={() => setConfirm(s)} title={s.active ? 'Deactivate' : 'Re-activate'} className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs font-bold text-slate-400 hover:text-red-300">
                  {s.active ? <UserX className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
                </button>
              )}
            </div>
          </div>
        ))}
        {rows.length === 0 && <p className="text-sm text-slate-500">No staff yet. Add your first team member.</p>}
      </div>

      {editing && <StaffForm staff={editing.id ? editing : null} canPayroll={canPayroll} actorId={actorId} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); notify('success', 'Staff saved'); load(); }} />}
      {access && <AccessForm staff={access} isAdmin={isAdmin} actorId={actorId} onClose={() => setAccess(null)} onSaved={() => { setAccess(null); notify('success', 'Access updated'); load(); }} />}
      {confirm && (
        <Modal title={confirm.active ? 'Deactivate staff member?' : 'Re-activate staff member?'} onClose={() => setConfirm(null)}
          footer={<button onClick={() => toggleActive(confirm)} className={`px-6 py-2.5 rounded-xl text-white font-bold text-sm ${confirm.active ? 'bg-red-600 hover:bg-red-500' : 'bg-emerald-600 hover:bg-emerald-500'}`}>Confirm</button>}>
          <p className="text-sm text-slate-300">
            {confirm.active
              ? `${confirm.name} will be moved to former staff${confirm.has_login ? ' and can no longer log in' : ''}. Their history (sales, attendance, payments) is kept.`
              : `${confirm.name} will be listed as active staff again. Re-enable their login from Access if needed.`}
          </p>
        </Modal>
      )}
    </div>
  );
}

/* ─────────────────────────── Attendance ─────────────────────────── */
function Attendance({ actorId, canMark, notify }) {
  const [date, setDate] = useState(toISO(new Date()));
  const [rows, setRows] = useState([]);
  const [dirty, setDirty] = useState(false);
  const [month, setMonth] = useState(thisMonth());
  const [monthRows, setMonthRows] = useState([]);

  const load = useCallback(async () => {
    const res = await window.api.attendanceGetDay({ actorId, date });
    if (res?.success) { setRows(res.data); setDirty(false); }
    else notify('error', res?.error);
  }, [actorId, date, notify]);
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    window.api.attendanceMonth({ actorId, month }).then(res => setMonthRows(res?.success ? res.data : []));
  }, [actorId, month, rows]);

  const update = (staffId, patch) => {
    setRows(r => r.map(x => x.staff_id === staffId ? { ...x, ...patch } : x));
    setDirty(true);
  };

  const markAll = (status) => {
    setRows(r => r.map(x => ({ ...x, status: x.status === 'leave' ? 'leave' : status })));
    setDirty(true);
  };

  const save = async () => {
    const res = await window.api.attendanceMark({
      actorId, date,
      entries: rows.map(r => ({ staffId: r.staff_id, status: r.status || null, check_in: r.check_in, check_out: r.check_out, notes: r.notes })),
    });
    if (res?.success) { notify('success', 'Attendance saved'); load(); }
    else notify('error', res?.error);
  };

  const summary = useMemo(() => {
    const by = {};
    monthRows.forEach(a => {
      by[a.staff_id] = by[a.staff_id] || {};
      by[a.staff_id][a.status] = (by[a.staff_id][a.status] || 0) + 1;
    });
    return by;
  }, [monthRows]);

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3 flex-wrap">
        <input type="date" value={date} onChange={e => setDate(e.target.value)} className={inp + ' w-auto'} />
        {canMark && (
          <>
            <button onClick={() => markAll('present')} className="px-3 py-2 rounded-xl bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 text-xs font-bold">Mark all present</button>
            <button onClick={save} disabled={!dirty} className="ml-auto px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-bold text-sm flex items-center gap-2"><Check className="w-4 h-4" /> Save Attendance</button>
          </>
        )}
      </div>

      <div className="rounded-2xl border border-slate-800 overflow-x-auto">
        <table className="w-full text-sm min-w-[720px]">
          <thead className="bg-slate-800/60 text-[10px] uppercase text-slate-500">
            <tr><th className="text-left px-4 py-2">Staff</th><th className="text-left px-4 py-2">Status</th><th className="text-left px-4 py-2">In</th><th className="text-left px-4 py-2">Out</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {rows.map(r => (
              <tr key={r.staff_id}>
                <td className="px-4 py-2"><p className="text-slate-200 font-medium">{r.name}</p><p className="text-[11px] text-slate-500">{r.designation}</p></td>
                <td className="px-4 py-2">
                  <div className="flex flex-wrap gap-1">
                    {STATUS.map(s => (
                      <button key={s.id} disabled={!canMark} title={s.label}
                        onClick={() => update(r.staff_id, { status: r.status === s.id ? null : s.id })}
                        className={`px-2 py-1 rounded-md text-[10px] font-bold border ${r.status === s.id ? s.cls : 'bg-slate-900 border-slate-700 text-slate-500'} disabled:cursor-not-allowed`}>
                        {s.short}
                      </button>
                    ))}
                  </div>
                </td>
                <td className="px-4 py-2"><input type="time" disabled={!canMark} value={r.check_in || ''} onChange={e => update(r.staff_id, { check_in: e.target.value })} className="bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-xs text-slate-200" /></td>
                <td className="px-4 py-2"><input type="time" disabled={!canMark} value={r.check_out || ''} onChange={e => update(r.staff_id, { check_out: e.target.value })} className="bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-xs text-slate-200" /></td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={4} className="px-4 py-6 text-center text-slate-500">No active staff.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-slate-500">{STATUS.map(s => `${s.short} = ${s.label}`).join(' - ')}. Unmarked days count as worked for monthly salaries.</p>

      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <button onClick={() => setMonth(m => shiftMonth(m, -1))} className="p-1.5 rounded-lg bg-slate-800 text-slate-300"><ChevronLeft className="w-4 h-4" /></button>
          <p className="text-sm font-bold text-white w-40 text-center">{monthLabel(month)}</p>
          <button onClick={() => setMonth(m => shiftMonth(m, 1))} className="p-1.5 rounded-lg bg-slate-800 text-slate-300"><ChevronRight className="w-4 h-4" /></button>
          <span className="text-xs text-slate-500 ml-2">Monthly summary</span>
        </div>
        <div className="rounded-2xl border border-slate-800 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-800/60 text-[10px] uppercase text-slate-500">
              <tr><th className="text-left px-4 py-2">Staff</th>{STATUS.map(s => <th key={s.id} className="text-right px-3 py-2">{s.label}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {rows.map(r => (
                <tr key={r.staff_id}>
                  <td className="px-4 py-2 text-slate-200">{r.name}</td>
                  {STATUS.map(s => <td key={s.id} className="px-3 py-2 text-right text-slate-300">{summary[r.staff_id]?.[s.id] || 0}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/* ─────────────────────────── Leaves ─────────────────────────── */
function Leaves({ actorId, canDecide, notify }) {
  const [rows, setRows] = useState([]);
  const [staff, setStaff] = useState([]);
  const [filter, setFilter] = useState('');
  const [form, setForm] = useState(null);

  const load = useCallback(async () => {
    const res = await window.api.leavesList({ actorId, status: filter || undefined });
    if (res?.success) setRows(res.data); else notify('error', res?.error);
  }, [actorId, filter, notify]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { window.api.staffList({ actorId }).then(r => r?.success && setStaff(r.data)); }, [actorId]);

  const decide = async (leaveId, status) => {
    const res = await window.api.leavesDecide({ actorId, leaveId, status });
    if (res?.success) { notify('success', `Leave ${status}`); load(); } else notify('error', res?.error);
  };

  const submit = async () => {
    const res = await window.api.leavesSave({ actorId, leave: { ...form, paid: form.type !== 'unpaid' && form.paid !== false } });
    if (res?.success) { setForm(null); notify('success', 'Leave request added'); load(); } else notify('error', res?.error);
  };

  const badge = { pending: 'bg-amber-500/20 text-amber-300', approved: 'bg-emerald-500/20 text-emerald-300', rejected: 'bg-red-500/20 text-red-300' };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 flex-wrap">
        {['', 'pending', 'approved', 'rejected'].map(s => (
          <button key={s || 'all'} onClick={() => setFilter(s)} className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${filter === s ? 'bg-indigo-500/20 border-indigo-500/50 text-indigo-200' : 'bg-slate-800 border-slate-700 text-slate-400'}`}>{s ? s[0].toUpperCase() + s.slice(1) : 'All'}</button>
        ))}
        {canDecide && <button onClick={() => setForm({ staff_id: staff[0]?.id || '', type: 'casual', start_date: toISO(new Date()), end_date: toISO(new Date()), reason: '', paid: true })} className="ml-auto px-4 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-bold text-sm flex items-center gap-2"><Plus className="w-4 h-4" /> New Leave</button>}
      </div>

      <div className="rounded-2xl border border-slate-800 overflow-x-auto">
        <table className="w-full text-sm min-w-[720px]">
          <thead className="bg-slate-800/60 text-[10px] uppercase text-slate-500">
            <tr><th className="text-left px-4 py-2">Staff</th><th className="text-left px-4 py-2">Type</th><th className="text-left px-4 py-2">Dates</th><th className="text-right px-4 py-2">Days</th><th className="text-left px-4 py-2">Status</th><th className="px-4 py-2"></th></tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {rows.map(l => (
              <tr key={l.id}>
                <td className="px-4 py-2"><p className="text-slate-200">{l.staff_name}</p>{l.reason && <p className="text-[11px] text-slate-500 truncate max-w-xs">{l.reason}</p>}</td>
                <td className="px-4 py-2 text-slate-300 capitalize">{l.type}{l.paid ? '' : ' (unpaid)'}</td>
                <td className="px-4 py-2 text-slate-300 text-xs">{formatDisplayDate(l.start_date)} - {formatDisplayDate(l.end_date)}</td>
                <td className="px-4 py-2 text-right text-slate-300">{l.days}</td>
                <td className="px-4 py-2"><span className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${badge[l.status]}`}>{l.status}</span>{l.decided_by_name && <p className="text-[10px] text-slate-500 mt-0.5">by {l.decided_by_name}</p>}</td>
                <td className="px-4 py-2 text-right whitespace-nowrap">
                  {canDecide && l.status !== 'approved' && <button onClick={() => decide(l.id, 'approved')} className="px-2 py-1 rounded-md bg-emerald-600/20 text-emerald-300 text-[11px] font-bold mr-1">Approve</button>}
                  {canDecide && l.status !== 'rejected' && <button onClick={() => decide(l.id, 'rejected')} className="px-2 py-1 rounded-md bg-red-600/20 text-red-300 text-[11px] font-bold">Reject</button>}
                </td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-500">No leave records.</td></tr>}
          </tbody>
        </table>
      </div>

      {form && (
        <Modal title="New Leave" onClose={() => setForm(null)}
          footer={<button onClick={submit} className="px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-sm">Save</button>}>
          <Field label="Staff member">
            <select value={form.staff_id} onChange={e => setForm(f => ({ ...f, staff_id: Number(e.target.value) }))} className={inp}>
              {staff.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Type">
              <select value={form.type} onChange={e => setForm(f => ({ ...f, type: e.target.value, paid: e.target.value !== 'unpaid' }))} className={inp}>
                {LEAVE_TYPES.map(t => <option key={t} value={t}>{t[0].toUpperCase() + t.slice(1)}</option>)}
              </select>
            </Field>
            <Field label="Paid leave">
              <select value={form.paid ? 'yes' : 'no'} onChange={e => setForm(f => ({ ...f, paid: e.target.value === 'yes' }))} className={inp} disabled={form.type === 'unpaid'}>
                <option value="yes">Paid</option><option value="no">Unpaid (deducted)</option>
              </select>
            </Field>
            <Field label="From"><input type="date" value={form.start_date} onChange={e => setForm(f => ({ ...f, start_date: e.target.value }))} className={inp} /></Field>
            <Field label="To"><input type="date" value={form.end_date} onChange={e => setForm(f => ({ ...f, end_date: e.target.value }))} className={inp} /></Field>
          </div>
          <Field label="Reason"><input value={form.reason} onChange={e => setForm(f => ({ ...f, reason: e.target.value }))} className={inp} /></Field>
        </Modal>
      )}
    </div>
  );
}

/* ─────────────────────────── Payroll ─────────────────────────── */
function Payroll({ actorId, notify }) {
  const [period, setPeriod] = useState(thisMonth());
  const [rows, setRows] = useState([]);
  const [payments, setPayments] = useState([]);
  const [pay, setPay] = useState(null);

  const load = useCallback(async () => {
    const [r, p] = await Promise.all([window.api.payrollGet({ actorId, period }), window.api.staffPayments({ actorId, period })]);
    if (r?.success) setRows(r.data); else notify('error', r?.error);
    if (p?.success) setPayments(p.data);
  }, [actorId, period, notify]);
  useEffect(() => { load(); }, [load]);

  const submitPay = async () => {
    const res = await window.api.payrollRecord({ actorId, staffId: pay.staff_id, type: pay.type, amount: toMinor(pay.amount), period, method: pay.method, notes: pay.notes });
    if (res?.success) { setPay(null); notify('success', `${PAY_TYPES[pay.type]} recorded`); load(); } else notify('error', res?.error);
  };

  const totals = rows.reduce((t, r) => ({ earned: t.earned + r.earned, paid: t.paid + r.salary_paid + r.advance, remaining: t.remaining + Math.max(0, r.remaining) }), { earned: 0, paid: 0, remaining: 0 });
  const att = (a) => `P ${a.present + a.late} / H ${a.half_day} / A ${a.absent} / LV ${a.leave}${a.unpaid_leave ? ` (${a.unpaid_leave} unpaid)` : ''}${a.hours ? ` / ${a.hours}h` : ''}`;

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2 flex-wrap">
        <button onClick={() => setPeriod(m => shiftMonth(m, -1))} className="p-1.5 rounded-lg bg-slate-800 text-slate-300"><ChevronLeft className="w-4 h-4" /></button>
        <p className="text-sm font-bold text-white w-40 text-center">{monthLabel(period)}</p>
        <button onClick={() => setPeriod(m => shiftMonth(m, 1))} className="p-1.5 rounded-lg bg-slate-800 text-slate-300"><ChevronRight className="w-4 h-4" /></button>
        <div className="ml-auto flex gap-3 text-xs">
          <span className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300">Earned <b className="text-white">{formatPKR(totals.earned)}</b></span>
          <span className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300">Paid <b className="text-white">{formatPKR(totals.paid)}</b></span>
          <span className="px-3 py-1.5 rounded-lg bg-amber-500/10 text-amber-300">Still owed <b>{formatPKR(totals.remaining)}</b></span>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-800 overflow-x-auto">
        <table className="w-full text-sm min-w-[980px]">
          <thead className="bg-slate-800/60 text-[10px] uppercase text-slate-500">
            <tr>
              <th className="text-left px-4 py-2">Staff</th><th className="text-left px-3 py-2">Attendance</th>
              <th className="text-right px-3 py-2">Earned</th><th className="text-right px-3 py-2">Bonus</th><th className="text-right px-3 py-2">Deductions</th>
              <th className="text-right px-3 py-2">Advances</th><th className="text-right px-3 py-2">Salary paid</th><th className="text-right px-3 py-2">Remaining</th><th className="px-3 py-2"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {rows.map(r => (
              <tr key={r.staff_id}>
                <td className="px-4 py-2"><p className="text-slate-200 font-medium">{r.name}</p><p className="text-[11px] text-slate-500">{formatPKR(r.rate)} / {r.salary_type === 'monthly' ? 'month' : r.salary_type === 'daily' ? 'day' : 'hour'}</p></td>
                <td className="px-3 py-2 text-[11px] text-slate-400">{att(r.attendance)}</td>
                <td className="px-3 py-2 text-right text-slate-200">{formatPKR(r.earned)}</td>
                <td className="px-3 py-2 text-right text-emerald-300">{formatPKR(r.bonus)}</td>
                <td className="px-3 py-2 text-right text-red-300">{formatPKR(r.deduction)}</td>
                <td className="px-3 py-2 text-right text-amber-300">{formatPKR(r.advance)}</td>
                <td className="px-3 py-2 text-right text-slate-300">{formatPKR(r.salary_paid)}</td>
                <td className={`px-3 py-2 text-right font-bold ${r.remaining > 0 ? 'text-white' : 'text-emerald-400'}`}>{formatPKR(r.remaining)}</td>
                <td className="px-3 py-2 text-right whitespace-nowrap">
                  <button onClick={() => setPay({ staff_id: r.staff_id, name: r.name, type: 'salary', amount: Math.max(0, r.remaining) / 100, method: 'cash', notes: '' })}
                    className="px-2.5 py-1 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold mr-1">Pay</button>
                  <select value="" onChange={e => e.target.value && setPay({ staff_id: r.staff_id, name: r.name, type: e.target.value, amount: '', method: 'cash', notes: '' })}
                    className="bg-slate-800 border border-slate-700 rounded-md text-[11px] text-slate-300 px-1.5 py-1">
                    <option value="">More...</option><option value="advance">Advance</option><option value="bonus">Bonus</option><option value="deduction">Deduction</option>
                  </select>
                </td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={9} className="px-4 py-6 text-center text-slate-500">No staff for this month.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-slate-500">Monthly pay is reduced for absent days, unpaid leave and half days. Daily pay counts worked + paid-leave days; hourly pay uses check-in / check-out times. Salary and advance payments are recorded as cash out in the Ledger.</p>

      {payments.length > 0 && (
        <div className="rounded-2xl border border-slate-800 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-800/60 text-[10px] uppercase text-slate-500"><tr><th className="text-left px-4 py-2">When</th><th className="text-left px-4 py-2">Staff</th><th className="text-left px-4 py-2">Type</th><th className="text-right px-4 py-2">Amount</th><th className="text-left px-4 py-2">By</th></tr></thead>
            <tbody className="divide-y divide-slate-800">
              {payments.map(p => (
                <tr key={p.id}>
                  <td className="px-4 py-2 text-xs text-slate-400">{formatDateTime(p.created_at)}</td>
                  <td className="px-4 py-2 text-slate-200">{p.staff_name}</td>
                  <td className="px-4 py-2 text-slate-300">{PAY_TYPES[p.type]}{p.notes ? ` - ${p.notes}` : ''}</td>
                  <td className="px-4 py-2 text-right text-white font-medium">{formatPKR(p.amount)}</td>
                  <td className="px-4 py-2 text-xs text-slate-400">{p.paid_by_name}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pay && (
        <Modal title={`${PAY_TYPES[pay.type]} - ${pay.name}`} onClose={() => setPay(null)}
          footer={<button onClick={submitPay} className="px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-sm">Record</button>}>
          <Field label={`Amount (${getCurrencySymbol()})`}><input autoFocus type="number" min="0" step="any" value={pay.amount} onChange={e => setPay(p => ({ ...p, amount: e.target.value }))} className={inp} /></Field>
          {(pay.type === 'salary' || pay.type === 'advance') && (
            <Field label="Paid via">
              <select value={pay.method} onChange={e => setPay(p => ({ ...p, method: e.target.value }))} className={inp}>
                <option value="cash">Cash</option><option value="bank">Bank transfer</option><option value="other">Other</option>
              </select>
            </Field>
          )}
          <Field label="Notes"><input value={pay.notes} onChange={e => setPay(p => ({ ...p, notes: e.target.value }))} className={inp} /></Field>
          <p className="text-[11px] text-slate-500">For {monthLabel(period)}. {pay.type === 'bonus' || pay.type === 'deduction' ? 'Changes what is owed; no cash is paid out now.' : 'Recorded as cash out in the Ledger.'}</p>
        </Modal>
      )}
    </div>
  );
}

/* ─────────────────────────── Page ─────────────────────────── */
export default function Staff() {
  const { user, isAdmin, can } = useAuth();
  const canPayroll = can('payroll');
  const canAttendance = can('attendance');
  const [tab, setTab] = useState('directory');
  const [toast, setToast] = useState(null);
  const notify = useCallback((type, message) => setToast({ type, message: message || (type === 'error' ? 'Something went wrong' : 'Done') }), []);

  const tabs = [
    { id: 'directory', label: 'Directory', icon: Users },
    { id: 'attendance', label: 'Attendance', icon: CalendarCheck },
    { id: 'leaves', label: 'Leaves', icon: CalendarDays },
    ...(canPayroll ? [{ id: 'payroll', label: 'Payroll', icon: Wallet }] : []),
  ];

  return (
    <div className="flex flex-col h-full bg-slate-900 overflow-hidden">
      {toast && <Toast type={toast.type} message={toast.message} onClose={() => setToast(null)} />}
      <div className="px-4 xl:px-8 pt-6 pb-4 border-b border-slate-800 shrink-0">
        <h1 className="text-2xl font-bold text-white flex items-center gap-2"><Users className="w-6 h-6 text-brand-500" /> Staff</h1>
        <p className="text-slate-400 text-sm">Team members, app logins, attendance, leaves and payroll</p>
        <div className="flex gap-2 mt-4 overflow-x-auto">
          {tabs.map(t => (
            <button key={t.id} onClick={() => setTab(t.id)}
              className={`px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 whitespace-nowrap border ${tab === t.id ? 'bg-indigo-500/15 border-indigo-500/50 text-indigo-200' : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-white'}`}>
              <t.icon className="w-4 h-4" /> {t.label}
            </button>
          ))}
        </div>
      </div>
      <div className="flex-1 overflow-y-auto px-4 xl:px-8 py-6">
        {tab === 'directory' && <Directory actorId={user.id} isAdmin={isAdmin} canPayroll={canPayroll} notify={notify} />}
        {tab === 'attendance' && <Attendance actorId={user.id} canMark={canAttendance} notify={notify} />}
        {tab === 'leaves' && <Leaves actorId={user.id} canDecide={canAttendance} notify={notify} />}
        {tab === 'payroll' && canPayroll && <Payroll actorId={user.id} notify={notify} />}
      </div>
    </div>
  );
}
