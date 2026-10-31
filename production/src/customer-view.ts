import { layout } from './public-pages.ts';
import { escapeWorkspace as e, readableDetails } from './workspace-view.ts';
import { calendarDisplay } from './calendar-time.ts';
import { formatUsd } from './domain/money.ts';
import { customerPath } from './customer-access.ts';
import type { ApprovedAccess, CustomerScope } from './customer-access.ts';
import type { BalanceSummary } from './balance.ts';
import { paymentSummary } from './payment-view.ts';

export function customerPage(title: string, body: string, status = 200) {
  const html = layout('', title, `<section class="container workspace"><p class="eyebrow">PRIVATE TRIP ACCESS</p><h1>${e(title)}</h1>${body}<p><a href="tel:+19032863878">Call Tyson at (903) 286-3878</a></p></section>`)
    .replace('</head>', '<link rel="stylesheet" href="/assets/workspace.css"><script src="/assets/customer-access.js" defer></script></head>');
  return new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}
export function customerEntry(scope: CustomerScope, id: string, invalid = false) {
  return customerPage(invalid ? 'Private link unavailable' : 'Open your private trip link', `<p>${invalid ? 'This link may have expired, been replaced or been revoked. No trip information is shown. ' : ''}Use the latest link Tyson supplied. Contact Tyson to request a fresh full-record link or review your payment options. A new link never extends a deposit deadline or confirms a reservation.</p>${scope === 'payment-only' ? '<p>Payment-only links also close after verified payment. This page does not confirm a deposit or reservation. Check any confirmation Tyson sends, or call Tyson to verify your payment before trying to pay again.</p>' : ''}
    <p id="access-status" role="status">Your private link opens a secure session. With JavaScript disabled, paste the complete private link below to continue.</p>
    <form method="post" action="${customerPath(scope, id)}/exchange" id="customer-exchange"><div class="field"><label for="private-link">Private link or characters after #</label><input type="password" id="private-link" name="capability" autocomplete="off" maxlength="2048" required></div><button class="button button-primary">Open private trip</button></form>`, invalid ? 404 : 200);
}
export function approvedSummary(access: ApprovedAccess,balance:BalanceSummary|null=null): string {
  let selection: unknown = {};
  try { const snapshot: unknown = JSON.parse(access.quote.snapshot_json); if (snapshot && typeof snapshot === 'object' && 'breakdown' in snapshot) {
    const breakdown = snapshot.breakdown; if (breakdown && typeof breakdown === 'object' && 'selection' in breakdown) selection = breakdown.selection;
  } } catch { /* No raw JSON, notes or historical snapshots enter the summary. */ }
  return `<h2>Approved trip summary</h2>${readableDetails(JSON.stringify({ selection }))}
    <dl class="workspace-details"><dt>Scheduled start</dt><dd>${e(calendarDisplay(access.approval.start_at))}</dd><dt>Scheduled end</dt><dd>${e(calendarDisplay(access.approval.end_at))}</dd>
    <dt>Approved total</dt><dd>${formatUsd(access.quote.total_cents)}</dd><dt>Verified deposit credit on current trip</dt><dd>${formatUsd(balance?(balance.deposit_paid?7500:0):access.approval.mode==='phone'?0:access.quote.deposit_cents)}</dd><dt>${['cancelled','expired-unpaid'].includes(access.inquiry.business_state)?'Historical approved amount before recorded collections':balance?.transferred?'Balance after original transferred deposit':access.approval.mode==='phone'?'Phone arrangement total before recorded collections':'Remaining balance after deposit'}</dt><dd>${formatUsd(balance?balance.balance_cents:access.approval.mode==='phone'?access.quote.total_cents:access.quote.balance_cents)}</dd>
    <dt>Original deposit deadline</dt><dd>${balance?.original_deadline?e(calendarDisplay(balance.original_deadline))+' (original payment receipt; no new checkout)':access.approval.booking_deadline_at ? e(calendarDisplay(access.approval.booking_deadline_at)) : 'Phone arrangement — no online deposit deadline'}</dd></dl>`;
}
export function customerRecord(scope: CustomerScope, id: string, access: ApprovedAccess & { expires: number }, csrf: string, paymentEnabled=false,balance:BalanceSummary|null=null,changes='') {
  const full = scope === 'full-record';
  const own = full ? `<h2>Your original request</h2><dl class="workspace-details"><dt>Name</dt><dd>${e(access.inquiry.name)}</dd><dt>Email</dt><dd>${e(access.inquiry.email)}</dd><dt>Callback</dt><dd>${e(access.inquiry.phone ?? '')}</dd><dt>Your notes</dt><dd class="workspace-copy">${e(access.inquiry.notes)}</dd><dt>Trip state</dt><dd>${e(access.inquiry.business_state)}</dd></dl>${readableDetails(access.inquiry.details_json)}` : '';
  return customerPage(full ? 'Your trip record' : 'Your deposit summary', `${approvedSummary(access,balance)}${balance?paymentSummary(balance):''}${own}${full?changes:''}
    ${full ? '' : `<h2>Deposit and terms</h2><p>The $75 USD deposit is credited toward the approved total. A reservation requires verified payment. Customer cancellation more than 48 hours before the scheduled start qualifies for a full $75 refund; at 48 hours or less the deposit is non-refundable. If Tyson cancels before the trip starts, including weather or safety, you may choose a full $75 refund or transfer to an agreed new date. Call Tyson for changes or cancellation; receipt time determines the policy.</p>
      <p>Booking terms are a preview draft pending business review. ${paymentEnabled?'Sandbox payment only: continue to Stripe-hosted card entry. Your original deadline and approved price stay fixed.':'Online payment is not available in this preview. Call Tyson to review the approved arrangements and cancellation terms before paying. This page cannot create, renew or reopen a checkout.'}</p>
      ${paymentEnabled?`<form method="post" action="${customerPath(scope,id)}/pay"><input type="hidden" name="csrf" value="${csrf}"><button class="button button-primary">Continue to Stripe sandbox — $75 deposit</button></form>`:''}`}
    <p>This session ends ${e(calendarDisplay(access.expires))}. Full-record access lasts at most 24 hours. Payment access always ends at the original approved deadline and ends on payment or cancellation.</p>
    <form method="post" action="${customerPath(scope, id)}/close"><input type="hidden" name="csrf" value="${csrf}"><button class="button button-secondary">Close private session</button></form>`);
}
