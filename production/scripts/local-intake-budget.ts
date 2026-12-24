/** Offline counted envelopes only. Renewal deliberately carries prior usage and
 * reservations forward: elapsed time never forgives an unknown consumed cost. */
export function localBudgetSql(now: number, localBytes: number) {
  if (![now, localBytes].every(value => Number.isSafeInteger(value) && value >= 0)) throw new RangeError('Invalid local measurement.');
  const day = 86400000; const start = Math.floor(now / day) * day;
  // Include the preceding millisecond conservatively so month/day envelopes have
  // distinct (resource, window_start_at) keys even on the first of the month.
  const date = new Date(now); const monthStart = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1) - 1;
  const monthEnd = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
  const rows = [['intake-requests', 'requests', 100000, 0], ['intake-reads', 'd1-reads', 5000000, 0],
    ['intake-writes', 'd1-writes', 100000, 0], ['intake-storage', 'd1-storage', 250000000, localBytes],
    ['intake-cpu', 'cpu', 100000, 0], ['intake-mail-day', 'resend', 100, 0], ['intake-mail-month', 'resend', 3000, 0]];
  return rows.map(([id, resource, limit, used]) => {
    const monthly = id === 'intake-mail-month';
    return `INSERT INTO usage_budgets
      (id,resource,window_start_at,window_end_at,measured_at,fresh_until_at,used,reserved,limit_units,backup_headroom,state,version)
      VALUES ('${id}','${resource}',${monthly ? monthStart : start},${monthly ? monthEnd : start + day},${now},${now + 300000},${used},0,${limit},0,'fresh',1)
      ON CONFLICT(id) DO UPDATE SET window_start_at=excluded.window_start_at,window_end_at=excluded.window_end_at,
        measured_at=${now},fresh_until_at=${now + 300000},state='fresh',
        used=max(usage_budgets.used,${used}),version=usage_budgets.version+1;`;
  }).join('\n');
}
