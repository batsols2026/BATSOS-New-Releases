/**
 * formatPKR — Pakistani Rupee formatter
 * All amounts are stored as integers in paisa (1 PKR = 100 paisa).
 * Uses Pakistani number grouping: lakhs (1,00,000) and crores (1,00,00,000).
 */

/**
 * Formats a paisa integer to a Pakistani-formatted PKR string.
 * e.g. 12345678 → ₨ 1,23,456.78
 * @param {number} paisa
 * @param {boolean} [showDecimal=false]
 * @returns {string}
 */
export function formatPKR(paisa, showDecimal = false) {
  if (paisa == null || isNaN(paisa)) return '₨ 0';

  const rupees = paisa / 100;

  // Use Intl.NumberFormat with en-IN as a base for South Asian grouping,
  // then manually ensure the ₨ symbol.
  const formatted = new Intl.NumberFormat('en-PK', {
    minimumFractionDigits: showDecimal ? 2 : 0,
    maximumFractionDigits: showDecimal ? 2 : 0,
  }).format(rupees);

  return `₨ ${formatted}`;
}

/**
 * Parses a raw PKR numeric amount to a display string (no ₨ symbol).
 * Useful for chart axis labels.
 */
export function formatPKRShort(paisa) {
  const pkr = paisa / 100;
  if (pkr >= 10000000) return `${(pkr / 10000000).toFixed(1)}Cr`;
  if (pkr >= 100000)   return `${(pkr / 100000).toFixed(1)}L`;
  if (pkr >= 1000)     return `${(pkr / 1000).toFixed(1)}K`;
  return pkr.toFixed(0);
}
