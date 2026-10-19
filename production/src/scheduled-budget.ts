import type { AtomicDatabase, PreparedQuery, SqlValue } from './storage/repositories.ts';
/** Hard statement ceiling across ALL selected phases, including gates and failed
 * attempts. Reject a whole batch before dispatch; never truncate a transaction.
 * Existing durable operations/leases safely resume on a later minute. */
export class ScheduledBudgetExhausted extends Error {}
export function scheduledBudget(database:AtomicDatabase,limit=50){
 let used=0;
 const charge=(n:number)=>{if(used+n>limit)throw new ScheduledBudgetExhausted('Scheduled statement allowance exhausted');used+=n;};
 class Query implements PreparedQuery {
  readonly inner:PreparedQuery;
  constructor(inner:PreparedQuery){this.inner=inner;}
  bind(...values:SqlValue[]){return new Query(this.inner.bind(...values));}
  async first<T>(){charge(1);return this.inner.first<T>();}
  async all<T>(){charge(1);return this.inner.all<T>();}
  async run(){charge(1);return this.inner.run();}
 }
 const db:AtomicDatabase={prepare:sql=>new Query(database.prepare(sql)),batch:async queries=>{
  const native=queries.map(q=>{if(!(q instanceof Query))throw new Error('Wrong scheduler connection');return q.inner;});
  charge(native.length);return database.batch(native);
 }};
 return {db,used:()=>used};
}
/** The same preflight SQL is exercised by native SQLite and actual local D1.
 * No recovery row or any isolated/reconciling state fails closed. */
export async function scheduledPlan(db:AtomicDatabase,now:number){
 return db.prepare(`UPDATE scheduled_phase SET phase=(phase+1)%6
  WHERE singleton=1 AND EXISTS(SELECT 1 FROM recovery_control WHERE singleton=1 AND state='ready')
  RETURNING phase,
   EXISTS(SELECT 1 FROM notification_schedule WHERE handled=0 AND due_at<=? AND due_at>?-60000) reminder,
   EXISTS(SELECT 1 FROM provider_events e JOIN stripe_event_details d ON d.event_id=e.id
    WHERE e.state='received' AND e.event_type='checkout.session.completed' AND d.checkout_id IS NOT NULL) deposit`)
  .bind(now,now).first<{phase:number;reminder:number;deposit:number}>();
}
