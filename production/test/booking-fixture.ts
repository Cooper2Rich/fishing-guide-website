import { INITIAL_PRICES } from '../src/domain/quotes.ts';
import { localBudgetSql } from '../scripts/local-intake-budget.mjs';
import { fixture } from './sqlite-fixture.ts';

export const NOW = Date.UTC(2026, 9, 19, 12);
export function bookingFixture(now = NOW) {
  const f = fixture();
  f.db.exec(localBudgetSql(now, 0));
  const revise = (id = 'reviewed-rate', at = now + 1) => { const result = f.db.prepare(`INSERT INTO price_versions
    (id,currency,rates_json,created_by,created_at) VALUES (?,'USD',?,NULL,?)`)
    .run(id, JSON.stringify({ ...INITIAL_PRICES.rates, base: { ...INITIAL_PRICES.rates.base, bassHalf: 35000 } }), at); f.db.prepare('UPDATE current_prices SET price_version_id = ? WHERE singleton = 1').run(id); return result; };
  const count = (table: string) => {
    if (!['inquiries', 'quotes', 'outbox', 'submission_receipts', 'submission_counters', 'budget_reservations', 'calendar_allocations', 'private_access'].includes(table)) throw new Error('Unknown fixture table.');
    return Number(f.db.prepare(`SELECT count(*) n FROM ${table}`).get()?.n);
  };
  return { ...f, revise, count };
}
