import { currentStaffSql, staffBindings } from './record-privacy.ts';
import type { AtomicDatabase } from './storage/repositories.ts';
import type { BudgetRow } from './storage/records.ts';
import type { StaffActor } from './staff-auth.ts';
import { capacityStatus } from './storage/capacity.ts';
import { escapeWorkspace as e, recordPath, recordTabPath, workspaceTabs } from './workspace-view.ts';
import { mailStatus } from './mail-status.ts';
import { hashToken as digest } from './staff-auth.ts';

type Usage=BudgetRow & {circuit_paused:number|null;circuit_version:number|null};
const impacts=(r:BudgetRow['resource'])=>r==='r2-class-b'?'No new-work media reads; existing photo responses use protected capacity':r.startsWith('r2-')?'New photo uploads':r==='resend'?'New inquiries and approvals requiring email reservations':'New inquiries, uploads and approvals';
export const OWNER_GATES=[
 ['Domain, registrar, annual and renewal price, DNS','Tyson/business; Cooper assists','Isolated preview; no real customer sends','Verify before sender/public address activation'],
 ['Two actual Google identities, recovery and two-step verification','Tyson and Cooper','No production administrator access','Verify stable subjects and account recovery before workspace activation'],
 ['Provider accounts, scoped credentials, bank/identity checks, invitations','Tyson/business','Provider sandbox or unavailable feature','Verify each integration before activation'],
 ['Privacy/booking terms and cancellation policy','Tyson/business','Draft review; no live deposits','Approve public terms before live checkout'],
 ['Seasonal equipment/windows and trip hours/meeting/gear','Tyson','Unconfigured seasonal service remains call-only','Verify each option and complete each approval'],
 ['Personal story, portrait and genuine testimonials','Tyson','Hide unapproved content; intentional empty collections','Approve each entry before publishing'],
 ['Merch photos, Square listings, stock/mapping, shipping/returns/tax, supplier funding','Tyson/business','Coming-soon showcase; no unverified purchase','Verify real merchandise before sales'],
 ['Resource budgets, native CPU/backup/restore, later events, 72-hour holds and final-window checkout','Implementer; owner reviews','Preview and phone fallback; live disabled','US-028 real provider and account proof; local fixtures do not satisfy it'],
 ['Current TPWD/lake guidance and photo provenance','Tyson/business; implementer checks sources','No invented legal or access promise','Approve related public copy'],
 ['Migration inventory, account register, recovery instructions and launch sign-off','Implementer + Tyson/business','Preserve demo; separate preview','US-027/029 review before explicit public cutover'],
] as const;

export const statusTabs = [['overview','Overview'],['limits','Limits'],['launch','Launch checklist']] as const;
export type StatusTab = typeof statusTabs[number][0];
export async function serviceStatus(db:AtomicDatabase,csrf:string,now:number,tab: StatusTab = 'overview',requestsOn = true):Promise<string>{
 const tabs = workspaceTabs('Service status views', statusTabs.map(([key,name]) => ({name, href: '/guide/status?tab=' + key, current: tab === key})));
 if (tab === 'launch') return tabs + ` <h2>Owner launch checks</h2><p>All ten categories remain owner verification gates. Configuration presence and synthetic tests do not attest real identity, provider or launch readiness.</p>${OWNER_GATES.map(([gate,owner,safe,next])=>`<section><h3>${e(gate)}</h3><p>Owner: ${e(owner)}. Safe behavior: ${e(safe)}. Next: ${e(next)}.</p></section>`).join('')}`;
 if (tab === 'limits') {
 const rows=(await db.prepare(`SELECT b.*,c.paused circuit_paused,c.version circuit_version FROM usage_budgets b LEFT JOIN operational_circuits c ON c.budget_id=b.id ORDER BY b.id LIMIT 100`).all<Usage>()).results;
 const reservations=(await db.prepare("SELECT budget_id,units,expires_at FROM budget_reservations WHERE state='reserved' ORDER BY expires_at,id LIMIT 25").all<{budget_id:string;units:number;expires_at:number}>()).results;
 return tabs + `<h2>Account capacity and operational controls</h2><p>Business account dashboards: <a href="https://dashboard.stripe.com/">Stripe</a> · <a href="https://squareup.com/dashboard/">Square</a> · <a href="https://www.printful.com/dashboard">Printful</a>. Use the owner account register and keep credentials private.</p><p>Tyson: warning thresholds require review. Usage missing or older than five minutes pauses affected admission. Every write repeats capacity checks; this page is an observation, not a quota promise.</p>
 <p><a href="tel:+19032863878">Call Tyson at (903) 286-3878</a> · <a href="/merch">Square shopping</a> · <a href="/guide/history">Retained history and exports</a></p>
 ${rows.map(row=>{const s=capacityStatus(row,now);return `<section class="workspace-card"><h3>${e(row.id)}</h3><p>${e(row.resource)}: <strong>${e(s.level)}</strong>. ${e(s.reason)} ${row.circuit_paused?'Operator circuit: paused.':'Operator circuit: open subject to capacity.'}</p><dl class="workspace-details"><dt>Usage state / measured at</dt><dd>${e(row.state)} / ${e(new Date(row.measured_at).toISOString())}</dd><dt>Fresh until / window ends</dt><dd>${e(new Date(row.fresh_until_at).toISOString())} / ${e(new Date(row.window_end_at).toISOString())}</dd><dt>Used / reserved / backup headroom</dt><dd>${row.used} / ${row.reserved} / ${row.backup_headroom}</dd><dt>Warning / pause / configured limit (units)</dt><dd>${s.warningAt} / ${s.pauseAt} / ${row.limit_units}</dd><dt>Affected capability</dt><dd>${impacts(row.resource)}${s.level==='paused'||s.level==='unavailable'||row.circuit_paused?' paused':' subject to the full cost of each operation'}. Existing financial recovery keeps its separate protected allowance.</dd></dl>
 <form method="post" action="/guide/status"><input type="hidden" name="csrf" value="${e(csrf)}"><input type="hidden" name="operation" value="${crypto.randomUUID()}"><input type="hidden" name="budget" value="${e(row.id)}"><input type="hidden" name="version" value="${row.version}"><input type="hidden" name="circuitVersion" value="${row.circuit_version??0}"><button class="button button-secondary" name="action" value="${row.circuit_paused?'resume-capacity':'pause-capacity'}">${row.circuit_paused?'Re-enable after fresh usage and provider review':'Pause affected new work'}</button></form></section>`;}).join('')||'<p role="alert">No trusted usage measurements exist. New dynamic work remains unavailable; phone and static content remain reachable.</p>'}
 <h2>Outstanding reservations</h2><p>First 25 by expiry; expiration does not prove a provider outcome. Totals above include every active reservation.</p><ul>${reservations.map(r=>`<li>${e(r.budget_id)}: ${r.units} units; ${r.expires_at<=now?'overdue — reconcile original operation, never reset':'reserved until '+e(new Date(r.expires_at).toISOString())}</li>`).join('')||'<li>None recorded.</li>'}</ul>
 <h2>Exact capacity recovery</h2><ol><li>Pause the affected budget's new work above. Check the original provider dashboard/outage and all preview or other account usage.</li><li>After quota reset or provider recovery, ingest a fresh trusted account-wide measurement with its original version through the server-only Capacity measurement integration. Preserve reserved units and backup headroom. This page cannot enter guessed usage or zero counters.</li><li>Reload this page and explicitly re-enable the affected circuit. The server repeats authentication, circuit and measurement versions, freshness and thresholds atomically with an audit receipt. A stale review fails closed. Reconcile outstanding operations individually; never release a reservation merely because its timer elapsed.</li></ol>
 <p>No automatic upgrade, paid overage or live activation is available. App counters cannot limit out-of-band account usage. Free-limit exhaustion can interrupt existing work. Native account/CPU/traffic proof remains US-028; local synthetic measurements are not a spending cap or proof of free-plan fit.</p>
 ${await mailStatus(db,csrf)}<p><a href="/guide/backups">Backup and recovery controls</a></p>
`;
 }
 const eventExceptions=(await db.prepare("SELECT state,exception_code FROM provider_events WHERE state='failed' ORDER BY received_at,id LIMIT 25").all<{inquiry_id?:string;state:string;exception_code:string|null}>()).results;
 const lifecycleExceptions=(await db.prepare("SELECT inquiry_id,exception_code FROM checkout_lifecycles WHERE exception_code IS NOT NULL ORDER BY updated_at,approval_id LIMIT 25").all<{inquiry_id:string;exception_code:string}>()).results;
 const preparations=(await db.prepare("SELECT inquiry_id,state FROM approval_preparations WHERE state IN ('preparing','abandoning') ORDER BY lock_until_at,id LIMIT 25").all<{inquiry_id:string;state:string}>()).results;
 const exceptions=(await db.prepare(`SELECT COALESCE((SELECT inquiry_id FROM checkout_attempts WHERE id=o.target_id),(SELECT inquiry_id FROM payments WHERE id=o.target_id)) inquiry_id,kind,state,exception_code FROM stripe_operations o WHERE state IN ('failed','unknown','reconcile') ORDER BY updated_at,operation_key LIMIT 25`).all<{inquiry_id:string|null;kind:string;state:string;exception_code:string|null}>()).results;
 const paymentReview = eventExceptions.length || lifecycleExceptions.length || preparations.length || exceptions.length;
 return tabs + `<h2>Current service</h2><dl class="workspace-details">
 <dt>Requests</dt><dd>${requestsOn ? 'On. Unpaid requests can be submitted when capacity is available.' : 'Off. Ask customers to call.'}</dd>
 <dt>Online booking and payment</dt><dd>Off. Tyson confirms phone bookings.</dd>
 <dt>Email</dt><dd>Off. Check Requests daily.</dd>
 <dt>Payments needing review</dt><dd>${paymentReview ? 'Payment problems need review.' : 'No payment problems are currently listed.'}</dd></dl>
 <p><a href="/guide/backups">See backup status</a></p> <h2>Financial exceptions</h2><p>Each source shows its first 25 retained exceptions; no exception is deleted by review.</p><ul>${eventExceptions.map(r=>`<li>Signed provider inbox: ${e(r.state)} / ${e(r.exception_code??'unmatched fact')}. Reconcile original event identity and authoritative receipt; retain the fact until resolved.</li>`).join('')}${lifecycleExceptions.map(r=>`<li>Checkout: ${e(r.exception_code)} — <a href="${recordTabPath(r.inquiry_id,'payment')}">Reconcile original checkout</a>. Never release an unknown payment hold.</li>`).join('')}${preparations.map(r=>`<li>Approval ${e(r.state)} — <a href="${recordPath(r.inquiry_id)}">Reconcile preparation or abandon only after verified terminal unpaid truth</a>.</li>`).join('')}${exceptions.map(r=>`<li>${e(r.kind)}: ${e(r.state)} / ${e(r.exception_code??'review required')}${r.inquiry_id?` — <a href="${recordTabPath(r.inquiry_id,'payment')}">Review original trip and reconciliation controls</a>`:''}</li>`).join('')||'<li>No exceptions in this bounded operation view.</li>'}</ul>
 <p>For unknown money, retain holds, history, original provider identifiers and idempotency keys. Reconcile the original Stripe receipt/session from the trip before any replacement checkout, refund or release. Signed provider inboxes remain enabled during admission pauses. Never clear an exception to manufacture capacity.</p>
`;
}

export async function reviewCapacity(db:AtomicDatabase,actor:StaffActor,fields:Record<string,string>,now:number):Promise<void>{
 if(!['pause-capacity','resume-capacity'].includes(fields.action??'')||!/^[a-f0-9-]{36}$/.test(fields.operation??'')||!/^[-a-z0-9]{1,100}$/.test(fields.budget??'')||!/^\d{1,12}$/.test(fields.version??'')||!/^\d{1,12}$/.test(fields.circuitVersion??'')||Object.keys(fields).some(k=>!['action','csrf','operation','budget','version','circuitVersion'].includes(k)))throw new RangeError('Reload capacity review.');
 const row=await db.prepare('SELECT * FROM usage_budgets WHERE id=?').bind(fields.budget!).first<BudgetRow>();
 if(!row||row.version!==Number(fields.version)||(fields.action==='resume-capacity'&&!['ready','warning'].includes(capacityStatus(row,now).level)))throw new RangeError('Fresh trusted recovered usage required.');
 const key=`capacity-review:${fields.operation}`,detail=JSON.stringify({fingerprint:await digest(JSON.stringify({actor:actor.id,...fields,csrf:undefined}))});const nonce=crypto.randomUUID();
 // Unique audit nonce fences both a stale circuit and a replay with changed body.
 const prior=await db.prepare('SELECT actor_id,detail_json FROM audit_entries WHERE operation_key=?').bind(key).first<{actor_id:string;detail_json:string}>();
 if(prior){if(prior.actor_id!==actor.id||prior.detail_json!==detail)throw new RangeError('Review operation changed.');return;}
 await db.batch([
 db.prepare(`INSERT INTO audit_entries(id,actor_id,actor_kind,action,operation_key,detail_json,created_at) VALUES(
 CASE WHEN ${currentStaffSql}
 AND EXISTS(SELECT 1 FROM usage_budgets WHERE id=? AND version=? AND (?='pause-capacity' OR (state='fresh' AND measured_at<=? AND measured_at>=?-300000 AND fresh_until_at>=? AND window_start_at<=? AND window_end_at>? AND used+reserved+MAX(backup_headroom,CASE resource WHEN 'r2-storage' THEN 2097152 WHEN 'r2-class-a' THEN 2 ELSE 0 END)<CASE resource WHEN 'd1-storage' THEN MIN(limit_units,200000000) WHEN 'r2-storage' THEN MIN(limit_units,5999999999) WHEN 'r2-class-a' THEN MIN(limit_units+1,101) WHEN 'resend' THEN MIN(limit_units,CASE WHEN window_end_at-window_start_at<=86400000 THEN 100 ELSE 3000 END)*0.75 ELSE limit_units*0.75 END AND (resource<>'r2-storage' OR backup_headroom>0))))
 AND COALESCE((SELECT version FROM operational_circuits WHERE budget_id=?),0)=? THEN ? ELSE NULL END,?,'administrator','capacity.circuit-reviewed',?,?,?)`)
 .bind(...staffBindings(actor,now),row.id,row.version,fields.action!,now,now,now,now,now,row.id,Number(fields.circuitVersion),nonce,actor.id,key,detail,now),
 db.prepare(`INSERT INTO operational_circuits(budget_id,paused,version,updated_at) SELECT ?,?,1,? WHERE EXISTS(SELECT 1 FROM audit_entries WHERE id=? AND operation_key=?) ON CONFLICT(budget_id) DO UPDATE SET paused=excluded.paused,version=operational_circuits.version+1,updated_at=excluded.updated_at`)
 .bind(row.id,fields.action==='pause-capacity'?1:0,now,nonce,key),
 ]);
}
