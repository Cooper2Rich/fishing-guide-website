import { localBudgetSql } from '../scripts/local-intake-budget.ts';
import { fixture } from './sqlite-fixture.ts';

export const NOW = Date.UTC(2026, 9, 19, 12);
export function bookingFixture(now = NOW) {
  const f = fixture();
  f.db.exec(localBudgetSql(now, 0));
  const revise = () => {
    f.db.exec(`UPDATE trip_offerings SET details_json=json_set(details_json,'$.halfDay',35000),version=version+1 WHERE id='bass';
      INSERT INTO trip_offering_revisions SELECT id,version,state,details_json,asset_id,updated_by,updated_at FROM trip_offerings WHERE id='bass';
      UPDATE trip_catalog SET version=version+1 WHERE singleton=1;`);
  };
  const count = (table: string) => {
    if (!['inquiries', 'quotes', 'outbox', 'submission_receipts', 'submission_counters', 'budget_reservations', 'calendar_allocations', 'private_access'].includes(table)) throw new Error('Unknown fixture table.');
    return Number(f.db.prepare(`SELECT count(*) n FROM ${table}`).get()?.n);
  };
  return { ...f, revise, count };
}
