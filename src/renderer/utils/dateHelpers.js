/**
 * Date helpers for the Reporting Dashboard
 * All dates returned as ISO "YYYY-MM-DD" strings for SQLite compatibility.
 * 
 * BUG FIX: Uses local date formatting instead of toISOString() which converts
 * to UTC and causes wrong dates in Pakistan timezone (UTC+5) between midnight-5am.
 */

export function toISO(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getToday() {
  const d = new Date();
  return { start: toISO(d), end: toISO(d) };
}

export function getThisWeek() {
  const now   = new Date();
  const day   = now.getDay(); // 0=Sun
  const start = new Date(now);
  start.setDate(now.getDate() - day);
  return { start: toISO(start), end: toISO(now) };
}

export function getThisMonth() {
  const now   = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  return { start: toISO(start), end: toISO(now) };
}

export function getLast30Days() {
  const end   = new Date();
  const start = new Date();
  start.setDate(end.getDate() - 29);
  return { start: toISO(start), end: toISO(end) };
}

export function getAllTime() {
  const end = new Date();
  return { start: '2000-01-01', end: toISO(end) };
}

export function getCurrentYearMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function formatDisplayDate(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr + 'T00:00:00');
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

// SQLite datetime('now') is UTC but has no zone marker ("YYYY-MM-DD HH:MM:SS").
export function parseDbDate(value) {
  if (!value) return null;
  const s = String(value);
  return new Date(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(s) ? s.replace(' ', 'T') + 'Z' : s);
}

export function formatDateTime(isoStr) {
  if (!isoStr) return '';
  const d = parseDbDate(isoStr);
  return d.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
