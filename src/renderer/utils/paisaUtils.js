import { formatPKR } from './formatPKR';

export function parsePaymentAmount(pkrString) {
  const num = Number(pkrString);
  if (isNaN(num)) throw new Error('Invalid amount: must be a number');
  if (num < 0) throw new Error('Amount cannot be negative');
  const paisa = Math.round(num * 100);
  if (!Number.isInteger(paisa)) throw new Error('Invalid amount calculation');
  return paisa;
}

export function validatePaymentAmount(paisa, maxBalance) {
  if (!Number.isInteger(paisa) || paisa <= 0) {
    throw new Error('Amount must be a whole number greater than zero');
  }
  if (paisa > maxBalance) {
    const maxPkr = formatPKR(maxBalance);
    throw new Error(`Amount cannot exceed outstanding balance of ${maxPkr}`);
  }
}

export function displayPaymentAmount(paisa) {
  return formatPKR(paisa);
}
