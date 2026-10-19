import type { AtomicDatabase } from './storage/repositories.ts';
import { calendarDisplay } from './calendar-time.ts';
import { escapeWorkspace as e, recordPath } from './workspace-view.ts';

export async function checkoutControls(db:AtomicDatabase,id:string,csrf:string) {
 const rows=(await db.prepare(`SELECT c.generation,c.state,c.native_expires_at,c.verified_at FROM checkout_attempts c
   WHERE c.inquiry_id=? ORDER BY c.generation DESC LIMIT 10`).bind(id).all<{generation:number;state:string;native_expires_at:number;verified_at:number|null}>()).results;
 if (!rows.length) return '';
 const state=await db.prepare(`SELECT l.exception_code FROM checkout_lifecycles l JOIN approvals a ON a.id=l.approval_id
   WHERE l.inquiry_id=? ORDER BY a.revision DESC LIMIT 1`).bind(id).first<{exception_code:string|null}>();
 return `<h2>Checkout reconciliation</h2><p>Provider attempts do not change the approved price, original deadline or approval email. A payment awaiting verification keeps the interval protected. Late or conflicting payments require administrator review before confirmation or refund.</p>
   ${state?.exception_code?`<p role="status">Recovery required: ${e(state.exception_code)}. Reconcile the original provider session and operation; do not issue another approval to bypass an unknown payment.</p>`:''}
   <ul>${rows.map(c=>`<li>Attempt ${c.generation}: ${e(c.state)}; native expiry ${e(calendarDisplay(c.native_expires_at))}; ${c.verified_at?`last verified ${e(calendarDisplay(c.verified_at))}`:'verification pending'}.</li>`).join('')}</ul>
   <form method="post" action="${recordPath(id)}/checkout"><input type="hidden" name="csrf" value="${csrf}"><button class="button button-secondary">Reconcile checkout and original deadline</button></form>`;
}
