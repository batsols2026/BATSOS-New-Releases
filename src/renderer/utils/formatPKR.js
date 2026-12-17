/**
 * Money formatting for every currency.
 * All amounts are stored as integers in minor units (amount x 100).
 * The active currency is set once from store settings via setMoneyConfig();
 * formatPKR keeps its old name so existing call sites keep working.
 */

let moneyConfig = { currency: 'PKR', locale: undefined };

export function setMoneyConfig({ currency } = {}) {
  if (currency && /^[A-Z]{3}$/.test(currency)) moneyConfig = { ...moneyConfig, currency };
}

export function getCurrencyCode() {
  return moneyConfig.currency;
}

const formatterCache = new Map();
function getFormatter(decimals) {
  const key = `${moneyConfig.currency}|${decimals}`;
  if (!formatterCache.has(key)) {
    let fmt;
    try {
      fmt = new Intl.NumberFormat(moneyConfig.locale, {
        style: 'currency',
        currency: moneyConfig.currency,
        currencyDisplay: 'narrowSymbol',
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      });
    } catch (e) {
      fmt = new Intl.NumberFormat(moneyConfig.locale, { style: 'currency', currency: moneyConfig.currency, minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    }
    formatterCache.set(key, fmt);
  }
  return formatterCache.get(key);
}

export function getCurrencySymbol() {
  try {
    return getFormatter(0).formatToParts(0).find(p => p.type === 'currency')?.value || moneyConfig.currency;
  } catch (e) {
    return moneyConfig.currency;
  }
}

/**
 * @param {number} minor amount x 100
 * @param {boolean} [showDecimal=false] force 2 decimals; otherwise decimals shown only when non-zero
 */
export function formatPKR(minor, showDecimal = false) {
  const value = (minor == null || isNaN(minor)) ? 0 : Number(minor) / 100;
  const hasFraction = Math.round(value * 100) % 100 !== 0;
  return getFormatter(showDecimal || hasFraction ? 2 : 0).format(value);
}

export const formatMoney = formatPKR;

/** Compact number for chart axes (no currency symbol). */
export function formatPKRShort(minor) {
  const v = minor / 100;
  const abs = Math.abs(v);
  if (abs >= 1e9) return `${(v / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `${(v / 1e3).toFixed(1)}K`;
  return v.toFixed(0);
}

/** Quantity with up to 3 decimals (for kg / litre / metre items). */
export function formatQty(qty) {
  const n = Number(qty) || 0;
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 1000) / 1000);
}
