import type { AtomicDatabase } from './storage/repositories.ts';
import { balanceSummary } from './balance.ts';
import type { BalanceSummary } from './balance.ts';
import { escapeWorkspace as e,recordPath } from './workspace-view.ts';
import { formatUsd as money,decimalUsd } from './domain/money.ts';
import { calendarDisplay } from './calendar-time.ts';

export function paymentSummary(s:BalanceSummary):string {
 const cancelled=['cancelled','expired-unpaid'].includes(s.business_state);
 return `<h2>Payment and balance</h2><p>${cancelled?`Trip state: ${e(s.business_state)}. There is no active trip collection due. Approved amounts below are historical; review refund or outstanding credit progress separately.`:s.transferred&&s.deposit_paid?`${s.business_state==='confirmed'?'Reservation confirmed':`Trip state: ${e(s.business_state)}`} with the original verified $75 Stripe deposit transferred to this agreed schedule.`:s.mode==='phone'&&!s.deposit_paid?`${s.business_state==='confirmed'?'Reservation confirmed':`Trip state: ${e(s.business_state)}`}  -  phone arrangement; no online deposit required.`:s.deposit_paid?`${s.business_state==='confirmed'?'Reservation confirmed':`Trip state: ${e(s.business_state)}`} — verified $75 deposit credited.`:'Deposit verification pending — reservation is not confirmed.'}</p>
  <dl class="workspace-details"><dt>Approved trip total</dt><dd>${money(s.total_cents)}</dd><dt>Verified deposit credit</dt><dd>${money(s.deposit_paid?7500:0)}</dd>
  <dt>${cancelled?'Historical approved amount before recorded collections':s.mode==='phone'&&!s.deposit_paid?'Approved amount due directly (no deposit credit)':'Balance after verified deposit'}</dt><dd>${money(s.balance_cents)}</dd><dt>Recorded direct collections</dt><dd>${money(s.collected)}</dd>
  <dt>${cancelled?'Active trip amount due':s.mode==='phone'||s.deposit_paid?'Remaining due directly to Tyson at trip start':'Due at trip start after deposit verification'}</dt><dd>${money(cancelled?0:s.balance_cents-s.collected)}</dd></dl>
  <p>${s.mode==='phone'&&!s.deposit_paid?'Phone arrangements carry no verified Stripe deposit credit.':'Processing fees are a business expense. The guest receives the full $75 deposit credit.'} Direct collection records are offline bookkeeping; they do not charge a card or claim Stripe verification.</p>`;
}
/** Preserve an escaped submitted draft even when BOTH a write and its recovery
 * read fail. No stale balance or enabled retry is represented as authoritative. */
export function unavailablePaymentDraft(fields:Record<string,string>,error:string):string {
 return `<h2>Collection needs review</h2><p class="workspace-error" role="alert">${e(error)}</p><p>Current payment data could not be read. Copy your draft below, reload the trip record and review its audit history before retrying the same operation.</p>
  <dl class="workspace-details">${[['amount','Amount (USD)'],['method','Direct method'],['collected','Collected Chicago time'],['offset','UTC offset'],['approval','Original approval'],['operation','Retry operation']].map(([key,label])=>`<dt>${label}</dt><dd class="workspace-copy">${e(fields[key!]??'')}</dd>`).join('')}</dl>`;
}
export async function paymentControls(db:AtomicDatabase,id:string,csrf:string,fields:Record<string,string>={},error=''):Promise<string> {
 const s=await balanceSummary(db,id);
 const exceptions=(await db.prepare(`SELECT e.exception_code,e.received_at FROM provider_events e JOIN stripe_event_details d ON d.event_id=e.id
   LEFT JOIN checkout_attempts c ON c.id=d.checkout_id WHERE e.state='failed' AND
   (c.inquiry_id=? OR json_extract(d.verified_json,'$.booking')=?) ORDER BY e.received_at DESC,e.id DESC LIMIT 10`).bind(id,id)
  .all<{exception_code:string;received_at:number}>()).results;
 const warnings = exceptions.length ? `<h3>Payment exceptions requiring review</h3><ul>${exceptions.map(r=>`<li>${e(r.exception_code)} · received ${e(calendarDisplay(r.received_at))}. Review the original provider event; no additional reservation or refund is implied.</li>`).join('')}</ul>` : '';
 if (!s) return warnings;
 const rows=(await db.prepare(`SELECT p.amount_cents,o.method,o.collected_at,o.recorded_at,a.role FROM offline_collections o
   JOIN payments p ON p.id=o.payment_id JOIN administrators a ON a.id=o.actor_id
   WHERE p.inquiry_id=? ORDER BY o.recorded_at DESC,p.id DESC LIMIT 25`).bind(id)
  .all<{amount_cents:number;method:string;collected_at:number;recorded_at:number;role:string}>()).results;
 const state=await db.prepare('SELECT business_state FROM inquiries WHERE id=?').bind(id).first<{business_state:string}>();
 const allowed=(s.mode==='phone'||s.deposit_paid) && ['confirmed','completed','no-show'].includes(state?.business_state??'') && s.balance_cents>s.collected;
 const input=(name:string)=>e(fields[name]??'');
 return paymentSummary(s)+`${warnings}
  ${rows.length?`<h3>Audited direct collections (latest 25)</h3><ul>${rows.map(r=>`<li>${money(r.amount_cents)} · ${e(r.method)} · collected ${e(calendarDisplay(r.collected_at))} · recorded by ${e(r.role)} at ${e(calendarDisplay(r.recorded_at))}. Offline payment.</li>`).join('')}</ul>`:''}
  ${error?`<p class="workspace-error" role="alert">${e(error)} Your draft is preserved. Reload to review the current balance before trying again.</p>`:''}
  ${allowed||error?`<h3>Record direct balance collection</h3><p>Tyson and Cooper may record money actually collected. Partial collections reduce the balance; concurrent entries cannot exceed it. Use the same operation when retrying a submission.</p>
  <form method="post" action="${recordPath(id)}/balance"><input type="hidden" name="csrf" value="${csrf}"><input type="hidden" name="approval" value="${e(fields.approval??s.approval_id)}"><input type="hidden" name="operation" value="${e(fields.operation??crypto.randomUUID())}">
  <div class="field"><label for="balance-amount">Amount collected (USD)</label><input id="balance-amount" name="amount" type="number" min="0.01" step="0.01" max="${decimalUsd(s.balance_cents-s.collected)}" value="${input('amount')}" required></div>
  <div class="field"><label for="balance-method">Direct collection method</label><select id="balance-method" name="method" required><option value="">Choose a method</option>${[['cash','Cash'],['check','Check'],['bank-transfer','Bank transfer'],['other-direct','Other direct payment']].map(([v,label])=>`<option value="${v}"${fields.method===v?' selected':''}>${label}</option>`).join('')}</select></div>
  <div class="field"><label for="balance-time">Actual collection time (America/Chicago)</label><input id="balance-time" name="collected" type="datetime-local" value="${input('collected')}" required></div>
  <div class="field"><label for="balance-offset">UTC offset if the fall-back hour repeats</label><select id="balance-offset" name="offset"><option value="">Automatic unless ambiguous</option><option value="-05:00"${fields.offset==='-05:00'?' selected':''}>Central daylight (UTC−05:00)</option><option value="-06:00"${fields.offset==='-06:00'?' selected':''}>Central standard (UTC−06:00)</option></select></div>
  <button class="button button-primary">Record offline collection</button></form>`:s.mode==='phone'||s.deposit_paid?'<p>No further direct collection can be recorded for this state or fully collected balance.</p>':'<p>Direct balance recording becomes available after verified deposit confirmation.</p>'}`;
}
