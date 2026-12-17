const { ipcMain } = require('electron');
const { getDb } = require('../database');
const { roleHas } = require('../permissions');
const { createUser, updateUser, deactivateUser } = require('./auth');

const ATTENDANCE_STATUSES = ['present', 'absent', 'half_day', 'leave', 'holiday', 'late'];
const PAYMENT_TYPES = ['salary', 'advance', 'bonus', 'deduction'];
const CASH_OUT_SOURCE = { salary: 'Salary', advance: 'Staff Advance' };

function actorOf(db, actorId) {
  return db.prepare('SELECT id, name, role FROM users WHERE id = ? AND active = 1').get(actorId) || null;
}

function requirePerm(db, actorId, key) {
  const actor = actorOf(db, actorId);
  if (!actor || !roleHas(db, actor.role, key)) {
    const err = new Error('You do not have permission for this action.');
    err.expected = true;
    throw err;
  }
  return actor;
}

function wrap(fn) {
  return async (_, payload = {}) => {
    try {
      const data = await fn(getDb(), payload);
      return { success: true, data };
    } catch (e) {
      if (!e.expected) console.error('[STAFF]', e);
      return { success: false, error: e.message };
    }
  };
}

function localDateString(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function datesBetween(start, end) {
  const out = [];
  const d = new Date(`${start}T00:00:00`);
  const last = new Date(`${end}T00:00:00`);
  while (d <= last && out.length < 400) {
    out.push(localDateString(d));
    d.setDate(d.getDate() + 1);
  }
  return out;
}

function hoursBetween(checkIn, checkOut) {
  if (!checkIn || !checkOut) return 0;
  const [h1, m1] = checkIn.split(':').map(Number);
  const [h2, m2] = checkOut.split(':').map(Number);
  let mins = (h2 * 60 + m2) - (h1 * 60 + m1);
  if (mins < 0) mins += 24 * 60; // overnight shift
  return Math.round((mins / 60) * 100) / 100;
}

// Computes what each staff member earned / is owed for a YYYY-MM period.
function computePayroll(db, period) {
  const [year, month] = period.split('-').map(Number);
  const daysInMonth = new Date(year, month, 0).getDate();
  const monthStart = `${period}-01`;
  const monthEnd = `${period}-${String(daysInMonth).padStart(2, '0')}`;

  const staff = db.prepare(`
    SELECT s.*, u.role AS login_role
    FROM staff s LEFT JOIN users u ON u.id = s.user_id
    WHERE s.active = 1 OR EXISTS (SELECT 1 FROM staff_payments p WHERE p.staff_id = s.id AND p.period = ?)
    ORDER BY s.name
  `).all(period);

  return staff.map(s => {
    const att = db.prepare('SELECT date, status, check_in, check_out FROM attendance WHERE staff_id = ? AND date BETWEEN ? AND ?').all(s.id, monthStart, monthEnd);
    const unpaidLeaveDates = new Set();
    db.prepare(`SELECT start_date, end_date FROM leaves WHERE staff_id = ? AND status = 'approved' AND paid = 0 AND end_date >= ? AND start_date <= ?`)
      .all(s.id, monthStart, monthEnd)
      .forEach(l => datesBetween(l.start_date, l.end_date).forEach(d => unpaidLeaveDates.add(d)));

    const counts = { present: 0, late: 0, half_day: 0, absent: 0, leave: 0, unpaid_leave: 0, holiday: 0, hours: 0 };
    for (const a of att) {
      counts[a.status] = (counts[a.status] || 0) + 1;
      if (a.status === 'leave' && unpaidLeaveDates.has(a.date)) counts.unpaid_leave++;
      counts.hours += hoursBetween(a.check_in, a.check_out);
    }
    counts.hours = Math.round(counts.hours * 100) / 100;

    // Days of the month the person was employed
    let employedDays = daysInMonth;
    if (s.joining_date && s.joining_date > monthStart) {
      employedDays = s.joining_date > monthEnd ? 0 : daysInMonth - Number(s.joining_date.slice(8, 10)) + 1;
    }

    const rate = s.salary_amount || 0;
    let earned = 0;
    if (s.salary_type === 'monthly') {
      const perDay = rate / daysInMonth;
      const lostDays = counts.absent + counts.unpaid_leave + counts.half_day * 0.5;
      earned = Math.max(0, perDay * (employedDays - lostDays));
    } else if (s.salary_type === 'daily') {
      const paidDays = counts.present + counts.late + counts.half_day * 0.5 + (counts.leave - counts.unpaid_leave) + counts.holiday;
      earned = rate * paidDays;
    } else {
      earned = rate * counts.hours;
    }
    earned = Math.round(earned);

    const sums = db.prepare(`SELECT type, COALESCE(SUM(amount), 0) AS total FROM staff_payments WHERE staff_id = ? AND period = ? GROUP BY type`).all(s.id, period);
    const by = Object.fromEntries(PAYMENT_TYPES.map(t => [t, 0]));
    sums.forEach(r => { by[r.type] = r.total; });

    const netPayable = earned + by.bonus - by.deduction - by.advance;
    return {
      staff_id: s.id,
      name: s.name,
      designation: s.designation,
      salary_type: s.salary_type,
      rate,
      employed_days: employedDays,
      days_in_month: daysInMonth,
      attendance: counts,
      earned,
      bonus: by.bonus,
      deduction: by.deduction,
      advance: by.advance,
      salary_paid: by.salary,
      net_payable: netPayable,
      remaining: netPayable - by.salary,
    };
  });
}

function registerStaffHandlers(ipcHandlers = {}) {
  const handle = (channel, fn) => {
    const h = wrap(fn);
    ipcMain.handle(channel, h);
    if (ipcHandlers) ipcHandlers[channel] = h;
  };

  // ── Directory ──────────────────────────────────────────────
  handle('staff:list', (db, { actorId, includeInactive }) => {
    const actor = requirePerm(db, actorId, 'staff');
    const showPay = roleHas(db, actor.role, 'payroll');
    const rows = db.prepare(`
      SELECT s.*, u.role AS login_role, u.active AS login_active
      FROM staff s LEFT JOIN users u ON u.id = s.user_id
      ${includeInactive ? '' : 'WHERE s.active = 1'}
      ORDER BY s.active DESC, s.name COLLATE NOCASE
    `).all();
    return rows.map(r => ({
      ...r,
      has_login: !!(r.user_id && r.login_active),
      salary_amount: showPay ? r.salary_amount : null,
    }));
  });

  handle('staff:save', (db, { actorId, staff }) => {
    const actor = requirePerm(db, actorId, 'staff');
    const canPay = roleHas(db, actor.role, 'payroll');
    if (!staff?.name || !String(staff.name).trim()) throw Object.assign(new Error('Name is required.'), { expected: true });
    const salaryType = ['monthly', 'daily', 'hourly'].includes(staff.salary_type) ? staff.salary_type : 'monthly';
    const salaryAmount = Math.max(0, Math.round(Number(staff.salary_amount) || 0));
    const fields = [
      String(staff.name).trim(), staff.phone || '', staff.national_id || '', staff.address || '',
      staff.designation || '', staff.joining_date || null, staff.notes || '',
    ];

    if (staff.id) {
      db.prepare(`UPDATE staff SET name = ?, phone = ?, national_id = ?, address = ?, designation = ?, joining_date = ?, notes = ? WHERE id = ?`)
        .run(...fields, staff.id);
      if (canPay) db.prepare('UPDATE staff SET salary_type = ?, salary_amount = ? WHERE id = ?').run(salaryType, salaryAmount, staff.id);
      const linked = db.prepare('SELECT user_id FROM staff WHERE id = ?').get(staff.id)?.user_id;
      if (linked) db.prepare('UPDATE users SET name = ? WHERE id = ?').run(fields[0], linked);
      return { id: staff.id };
    }

    const res = db.prepare(`
      INSERT INTO staff (name, phone, national_id, address, designation, joining_date, notes, salary_type, salary_amount)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(...fields, canPay ? salaryType : 'monthly', canPay ? salaryAmount : 0);
    return { id: res.lastInsertRowid };
  });

  handle('staff:setActive', (db, { actorId, staffId, active }) => {
    const actor = requirePerm(db, actorId, 'staff');
    const s = db.prepare('SELECT s.*, u.role AS login_role FROM staff s LEFT JOIN users u ON u.id = s.user_id WHERE s.id = ?').get(staffId);
    if (!s) throw Object.assign(new Error('Staff member not found.'), { expected: true });
    if (s.user_id === actor.id && !active) throw Object.assign(new Error('You cannot deactivate yourself.'), { expected: true });
    if (actor.role !== 'admin' && s.login_role && s.login_role !== 'cashier') {
      throw Object.assign(new Error('Only an admin can change admin or manager accounts.'), { expected: true });
    }
    db.transaction(() => {
      if (!active && s.user_id) deactivateUser(db, s.user_id);
      db.prepare('UPDATE staff SET active = ? WHERE id = ?').run(active ? 1 : 0, staffId);
    })();
    return true;
  });

  // Grant / change / revoke an app login for a staff member
  handle('staff:setAccess', async (db, { actorId, staffId, enabled, role, pin }) => {
    const actor = requirePerm(db, actorId, 'staff');
    const s = db.prepare('SELECT s.*, u.role AS login_role, u.active AS login_active FROM staff s LEFT JOIN users u ON u.id = s.user_id WHERE s.id = ?').get(staffId);
    if (!s) throw Object.assign(new Error('Staff member not found.'), { expected: true });
    if (actor.role !== 'admin') {
      const touchesElevated = (s.login_role && s.login_role !== 'cashier') || (enabled && role !== 'cashier');
      if (touchesElevated) throw Object.assign(new Error('Only an admin can grant or change admin / manager access.'), { expected: true });
    }
    if (s.user_id === actor.id && (!enabled || role !== actor.role)) {
      throw Object.assign(new Error('You cannot change your own access level.'), { expected: true });
    }

    if (!enabled) {
      if (s.user_id) deactivateUser(db, s.user_id);
      return true;
    }

    if (s.user_id) {
      if (!s.login_active && !pin) throw Object.assign(new Error('Set a new PIN to re-enable this login.'), { expected: true });
      await updateUser(db, { userId: s.user_id, name: s.name, pin: pin || null, role });
    } else {
      if (!pin) throw Object.assign(new Error('A 4-digit PIN is required.'), { expected: true });
      const userId = await createUser(db, { name: s.name, pin, role });
      db.prepare('UPDATE staff SET user_id = ? WHERE id = ?').run(userId, staffId);
    }
    return true;
  });

  // ── Attendance ─────────────────────────────────────────────
  handle('attendance:getDay', (db, { actorId, date }) => {
    requirePerm(db, actorId, 'staff');
    return db.prepare(`
      SELECT s.id AS staff_id, s.name, s.designation, a.status, a.check_in, a.check_out, a.notes
      FROM staff s
      LEFT JOIN attendance a ON a.staff_id = s.id AND a.date = ?
      WHERE s.active = 1
      ORDER BY s.name COLLATE NOCASE
    `).all(date);
  });

  handle('attendance:mark', (db, { actorId, date, entries }) => {
    requirePerm(db, actorId, 'attendance');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) throw Object.assign(new Error('Invalid date.'), { expected: true });
    const upsert = db.prepare(`
      INSERT INTO attendance (staff_id, date, status, check_in, check_out, notes) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(staff_id, date) DO UPDATE SET status = excluded.status, check_in = excluded.check_in, check_out = excluded.check_out, notes = excluded.notes
    `);
    const remove = db.prepare('DELETE FROM attendance WHERE staff_id = ? AND date = ?');
    db.transaction(() => {
      for (const e of (entries || [])) {
        if (!e.status) { remove.run(e.staffId, date); continue; }
        if (!ATTENDANCE_STATUSES.includes(e.status)) continue;
        upsert.run(e.staffId, date, e.status, e.check_in || null, e.check_out || null, e.notes || null);
      }
    })();
    return true;
  });

  handle('attendance:month', (db, { actorId, month, staffId }) => {
    requirePerm(db, actorId, 'staff');
    const params = [`${month}-01`, `${month}-31`];
    let where = 'a.date BETWEEN ? AND ?';
    if (staffId) { where += ' AND a.staff_id = ?'; params.push(staffId); }
    return db.prepare(`SELECT a.* FROM attendance a WHERE ${where} ORDER BY a.date`).all(...params);
  });

  // ── Leaves ─────────────────────────────────────────────────
  handle('leaves:list', (db, { actorId, status }) => {
    requirePerm(db, actorId, 'staff');
    return db.prepare(`
      SELECT l.*, s.name AS staff_name, u.name AS decided_by_name
      FROM leaves l JOIN staff s ON s.id = l.staff_id LEFT JOIN users u ON u.id = l.decided_by
      ${status ? 'WHERE l.status = ?' : ''}
      ORDER BY l.start_date DESC LIMIT 300
    `).all(...(status ? [status] : []));
  });

  handle('leaves:save', (db, { actorId, leave }) => {
    requirePerm(db, actorId, 'attendance');
    const { staff_id, type, start_date, end_date, reason, paid } = leave || {};
    if (!staff_id || !start_date || !end_date) throw Object.assign(new Error('Staff, start and end date are required.'), { expected: true });
    if (end_date < start_date) throw Object.assign(new Error('End date is before start date.'), { expected: true });
    const days = datesBetween(start_date, end_date).length;
    const res = db.prepare(`INSERT INTO leaves (staff_id, type, start_date, end_date, days, paid, reason) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(staff_id, type || 'casual', start_date, end_date, days, paid === false ? 0 : 1, reason || '');
    return { id: res.lastInsertRowid };
  });

  handle('leaves:decide', (db, { actorId, leaveId, status }) => {
    const actor = requirePerm(db, actorId, 'attendance');
    if (!['approved', 'rejected', 'pending'].includes(status)) throw Object.assign(new Error('Invalid status.'), { expected: true });
    const leave = db.prepare('SELECT * FROM leaves WHERE id = ?').get(leaveId);
    if (!leave) throw Object.assign(new Error('Leave not found.'), { expected: true });
    const dates = datesBetween(leave.start_date, leave.end_date);
    db.transaction(() => {
      db.prepare('UPDATE leaves SET status = ?, decided_by = ? WHERE id = ?').run(status, actor.id, leaveId);
      if (status === 'approved') {
        const upsert = db.prepare(`
          INSERT INTO attendance (staff_id, date, status, notes) VALUES (?, ?, 'leave', ?)
          ON CONFLICT(staff_id, date) DO UPDATE SET status = 'leave', notes = excluded.notes
        `);
        dates.forEach(d => upsert.run(leave.staff_id, d, `${leave.type} leave`));
      } else if (leave.status === 'approved') {
        const del = db.prepare("DELETE FROM attendance WHERE staff_id = ? AND date = ? AND status = 'leave'");
        dates.forEach(d => del.run(leave.staff_id, d));
      }
    })();
    return true;
  });

  // ── Payroll ────────────────────────────────────────────────
  handle('payroll:get', (db, { actorId, period }) => {
    requirePerm(db, actorId, 'payroll');
    if (!/^\d{4}-\d{2}$/.test(period || '')) throw Object.assign(new Error('Invalid period.'), { expected: true });
    return computePayroll(db, period);
  });

  handle('payroll:record', (db, { actorId, staffId, type, amount, period, method, notes }) => {
    const actor = requirePerm(db, actorId, 'payroll');
    if (!PAYMENT_TYPES.includes(type)) throw Object.assign(new Error('Invalid payment type.'), { expected: true });
    const amt = Math.round(Number(amount) || 0);
    if (amt <= 0) throw Object.assign(new Error('Amount must be greater than zero.'), { expected: true });
    const s = db.prepare('SELECT name FROM staff WHERE id = ?').get(staffId);
    if (!s) throw Object.assign(new Error('Staff member not found.'), { expected: true });
    const per = /^\d{4}-\d{2}$/.test(period || '') ? period : localDateString(new Date()).slice(0, 7);

    db.transaction(() => {
      db.prepare(`INSERT INTO staff_payments (staff_id, type, amount, period, method, notes, paid_by) VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(staffId, type, amt, per, method || 'cash', notes || '', actor.id);
      if (CASH_OUT_SOURCE[type]) {
        db.prepare(`INSERT INTO cash_flow_entries (type, amount, source, notes) VALUES ('outgoing', ?, ?, ?)`)
          .run(amt, CASH_OUT_SOURCE[type], `${s.name} - ${per}${notes ? ` - ${notes}` : ''}`);
      }
    })();
    return true;
  });

  handle('staff:payments', (db, { actorId, staffId, period }) => {
    requirePerm(db, actorId, 'payroll');
    const where = [];
    const params = [];
    if (staffId) { where.push('p.staff_id = ?'); params.push(staffId); }
    if (period) { where.push('p.period = ?'); params.push(period); }
    return db.prepare(`
      SELECT p.*, s.name AS staff_name, u.name AS paid_by_name
      FROM staff_payments p JOIN staff s ON s.id = p.staff_id LEFT JOIN users u ON u.id = p.paid_by
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY p.created_at DESC LIMIT 500
    `).all(...params);
  });
}

module.exports = { registerStaffHandlers };
