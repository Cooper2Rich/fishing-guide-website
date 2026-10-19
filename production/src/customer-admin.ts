import type { RuntimeEnv } from './env.ts';
import type { AtomicDatabase } from './storage/repositories.ts';
import type { StaffActor } from './staff-auth.ts';
import { approvedAccess, customerSecret, issueCustomerLink, revokeCustomerLinks } from './customer-access.ts';
import { escapeWorkspace as e, recordPath } from './workspace-view.ts';

export async function customerAccessControls(db: AtomicDatabase, id: string, csrf: string, env: RuntimeEnv, now: number) {
  const access = await approvedAccess(db, id);
  if (!access) return '<h2>Customer private links</h2><p>Private links require a previously approved trip. No customer link is created before approval.</p>';
  let configured = true; try { customerSecret(env.CUSTOMER_ACCESS_SECRET); } catch { configured = false; }
  return `<h2>Customer private links</h2>${configured ? '' : '<p>Reissue is unavailable until the separate server secret is configured. Existing access can still be revoked.</p>'}<p>Reissue replaces the previous link and its sessions in that scope. Full-record links last 24 hours; payment links retain the original deadline. Reissuing never changes the quote, trip state, reserved interval or checkout.</p>${(['full-record', 'payment-only'] as const).map(scope => {
    const paymentAvailable = access.approval.mode === 'online' && access.inquiry.business_state === 'awaiting-deposit' && (access.approval.booking_deadline_at ?? 0) > now;
    const label = scope === 'full-record' ? 'full-record' : 'payment-only';
    return `<form method="post" action="${recordPath(id)}/access"><input type="hidden" name="csrf" value="${csrf}"><input type="hidden" name="scope" value="${scope}"><input type="hidden" name="operation" value="${crypto.randomUUID()}">${configured && (scope === 'full-record' || paymentAvailable) ? `<button name="action" value="reissue" class="button button-primary">Reissue ${label} link</button>` : '<p>Reissue is unavailable for this scope or configuration.</p>'}<button name="action" value="revoke" class="button button-secondary">Revoke ${label} access</button></form>`;
  }).join('')}`;
}
export async function customerAdminAction(request: Request, db: AtomicDatabase, env: RuntimeEnv, actor: StaffActor, id: string, fields: Record<string, string>, now: number, page: (title: string, body: string, status?: number) => Response) {
  if (request.method !== 'POST') return page('Private link controls', `<p>Use the controls on the <a href="${recordPath(id)}">trip record</a>.</p>`, 405);
  if (!['full-record', 'payment-only'].includes(fields.scope ?? '') || !['reissue', 'revoke'].includes(fields.action ?? '')) return page('Private link unavailable', '<p>Review the trip record and try again.</p>', 400);
  const scope = fields.scope === 'full-record' ? 'full-record' : 'payment-only';
  try {
    if (fields.action === 'revoke') {
      await revokeCustomerLinks(db, id, scope, actor.id, now, fields.operation ?? '');
      return page('Private access revoked', `<p>The ${scope} link and its sessions no longer grant access.</p><p><a href="${recordPath(id)}">Return to the trip record</a></p>`);
    }
    const path = await issueCustomerLink(db, customerSecret(env.CUSTOMER_ACCESS_SECRET), id, scope, fields.operation ?? '', now, actor.id);
    const link = new URL(path, request.url).href;
    return page('Private link reissued', `<p>This ${scope} link replaces earlier access in the same scope. No email was sent. Share only with the intended customer.</p><p class="workspace-copy"><a href="${e(link)}" rel="noreferrer">${e(link)}</a></p><p>The booking deadline, price, trip state and checkout are unchanged.</p><p><a href="${recordPath(id)}">Return to the trip record</a></p>`);
  } catch { return page('Private link unavailable', `<p>This trip or scope is not currently eligible, or access could not be verified. Review the approved record and original deadline. No checkout was created or renewed.</p><p><a href="${recordPath(id)}">Return to the trip record</a></p>`, 409); }
}
