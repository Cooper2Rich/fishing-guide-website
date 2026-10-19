/** Exact display for the entire safe-integer cents domain, without converting
 * cents to a floating-point dollar amount. */
export function decimalUsd(cents: number): string {
  if (!Number.isSafeInteger(cents) || cents < 0) throw new RangeError('Expected nonnegative integer USD cents.');
  const value = BigInt(cents);
  return `${value / 100n}.${String(value % 100n).padStart(2, '0')}`;
}
export function formatUsd(cents: number, omitZeroCents = false): string {
  const [whole = '', fraction = ''] = decimalUsd(cents).split('.');
  return `$${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${omitZeroCents && fraction === '00' ? '' : `.${fraction}`}`;
}
