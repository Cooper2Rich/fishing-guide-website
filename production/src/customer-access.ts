import type { AtomicDatabase, PreparedQuery } from './storage/repositories.ts';
import type { AccessRow, ApprovalRow, InquiryRow, QuoteRow } from './storage/records.ts';
import { hashToken, randomToken } from './staff-auth.ts';

export type CustomerScope = 'full-record' | 'payment-only';
export const FULL_AGE = 86400000;
const hex = /^[a-f0-9]{64}$/;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export class CustomerAccessError extends Error { constructor() { super('Private access unavailable.'); } }
export function customerSecret(value: string | undefined): string {
  if (!value || !hex.test(value)) throw new CustomerAccessError(); return value;
}
async function mac(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', Uint8Array.from(secret.match(/../g)!.map(byte => parseInt(byte, 16))), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value))), b => b.toString(16).padStart(2, '0')).join('');
}
type Issuance = AccessRow & { id: string; nonce: string; approval_id: string; created_by: string | null; operation_key: string; key_version: 1 };
export type ApprovedAccess = { inquiry: InquiryRow; approval: ApprovalRow; quote: QuoteRow };
export async function approvedAccess(db: AtomicDatabase, id: string): Promise<ApprovedAccess | null> {
  const inquiry = await db.prepare("SELECT * FROM inquiries WHERE id = ? AND NOT EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=inquiries.id) AND kind <> ? AND business_state NOT IN ('requested','preparing-approval')").bind(id, 'recommendation').first<InquiryRow>();
  if (!inquiry) return null;
  const approval = await db.prepare('SELECT * FROM approvals WHERE inquiry_id = ? ORDER BY revision DESC LIMIT 1').bind(id).first<ApprovalRow>();
  if (!approval) return null;
  const quote = await db.prepare("SELECT * FROM quotes WHERE id = ? AND inquiry_id = ? AND stage = 'approval'").bind(approval.quote_id, id).first<QuoteRow>();
  return quote ? { inquiry, approval, quote } : null;
}
async function eligible(db: AtomicDatabase, row: AccessRow & { approval_id: string }, now: number): Promise<ApprovedAccess | null> {
  if (row.revoked_at !== null || row.created_at > now || row.expires_at <= now) return null;
  const approved = await approvedAccess(db, row.inquiry_id);
  if (!approved || approved.approval.id !== row.approval_id) return null;
  if (row.scope === 'full-record') return row.expires_at <= row.created_at + FULL_AGE ? approved : null;
  if (row.scope !== 'payment-only' || approved.inquiry.business_state !== 'awaiting-deposit' || approved.approval.mode !== 'online'
    || !approved.approval.booking_deadline_at || row.expires_at !== approved.approval.booking_deadline_at
    || approved.approval.booking_deadline_at > approved.approval.created_at + 3 * FULL_AGE
    || approved.approval.booking_deadline_at <= now) return null;
  const paid = await db.prepare("SELECT id FROM payments WHERE inquiry_id = ? AND kind = 'deposit' AND state = 'succeeded' LIMIT 1").bind(row.inquiry_id).first();
  const checkoutPaid=await db.prepare("SELECT id FROM checkout_attempts WHERE inquiry_id=? AND state='paid' LIMIT 1").bind(row.inquiry_id).first();
  return paid || checkoutPaid ? null : approved;
}
function capability(secret: string, row: Issuance) {
  // nonce is 256 random bits but is NOT a bearer or a bearer-equivalent seed:
  // reconstructing the 256-bit PRF output requires the independent secret.
  return mac(secret, JSON.stringify(['customer-capability-v1', row.id, row.nonce, row.inquiry_id, row.scope, row.approval_id, row.created_at, row.expires_at]));
}
export const customerPath = (scope: CustomerScope, id: string) => `/private/${scope === 'full-record' ? 'full' : 'payment'}/${encodeURIComponent(id)}`;
/** Future outbox renderer uses the stored issuance IDs and its fixed provider
 * idempotency key. It must suppress obsolete mail if either link is invalid.
 * Only the ephemeral returned body/authorized response may contain the URL. */
export async function reconstructCustomerLink(db: AtomicDatabase, secret: string, id: string, now: number): Promise<string> {
  customerSecret(secret);
  const row = await db.prepare('SELECT p.*, l.id, l.nonce, l.approval_id, l.created_by, l.operation_key, l.key_version FROM customer_link_issuances l JOIN private_access p ON p.token_hash = l.token_hash WHERE l.id = ?').bind(id).first<Issuance>();
  if (!row || !await eligible(db, row, now)) throw new CustomerAccessError();
  const token = await capability(secret, row);
  if (await hashToken(token) !== row.token_hash) throw new CustomerAccessError();
  return `${customerPath(row.scope as CustomerScope, row.inquiry_id)}#${token}`;
}

/** Internal composition seam: append statements to the future approval/outbox
 * atomic batch, AFTER its approval/business writes. Only issuance IDs belong in
 * outbox payloads. This function never approves, charges or enqueues email. */
export async function customerIssueStatements(db: AtomicDatabase, secret: string, approval: ApprovalRow, scope: CustomerScope, operation: string, now: number, actorId: string | null) {
  customerSecret(secret);
  if (!uuid.test(operation) || !['full-record', 'payment-only'].includes(scope) || !Number.isSafeInteger(now) || now < approval.created_at) throw new CustomerAccessError();
  const expires = scope === 'full-record' ? now + FULL_AGE : approval.booking_deadline_at;
  if (!expires || expires <= now) throw new CustomerAccessError();
  const row: Issuance = { id: crypto.randomUUID(), nonce: randomToken(), token_hash: '', inquiry_id: approval.inquiry_id, scope,
    created_at: now, expires_at: expires, revoked_at: null, approval_id: approval.id, created_by: actorId, operation_key: operation, key_version: 1 };
  row.token_hash = await hashToken(await capability(secret, row));
  // Re-check current approval and payment state INSIDE the transaction. An
  // earlier advisory read must never authorize a stale payment capability.
  const permitted = `EXISTS (SELECT 1 FROM approvals a JOIN inquiries i ON i.id = a.inquiry_id JOIN quotes q ON q.id = a.quote_id AND q.inquiry_id = i.id
    WHERE a.id = ? AND i.id = ? AND i.kind <> 'recommendation' AND q.stage = 'approval' AND i.business_state NOT IN ('requested','preparing-approval')
    AND a.revision = (SELECT MAX(revision) FROM approvals WHERE inquiry_id = i.id)
    AND (? = 'full-record' OR (i.business_state = 'awaiting-deposit' AND a.mode = 'online' AND a.booking_deadline_at = ?
      AND a.booking_deadline_at > ? AND a.booking_deadline_at <= a.created_at + 259200000
      AND NOT EXISTS (SELECT 1 FROM payments WHERE inquiry_id = i.id AND kind = 'deposit' AND state = 'succeeded')
      AND NOT EXISTS (SELECT 1 FROM checkout_attempts WHERE inquiry_id=i.id AND state='paid'))))
    AND (? IS NULL OR EXISTS (SELECT 1 FROM administrators WHERE id = ? AND enabled = 1 AND role IN ('tyson','cooper')))`;
  const statements: PreparedQuery[] = [
    db.prepare(`INSERT INTO private_access(token_hash,inquiry_id,scope,created_at,expires_at) SELECT ?,?,?,?,? WHERE ${permitted}`)
      .bind(row.token_hash, row.inquiry_id, scope, now, expires, approval.id, approval.inquiry_id, scope, expires, now, actorId, actorId),
    db.prepare(`INSERT INTO customer_link_issuances(id,nonce,token_hash,approval_id,created_by,operation_key,key_version)
      SELECT ?,?,?,?,?,?,1 WHERE EXISTS (SELECT 1 FROM private_access WHERE token_hash = ?)`)
      .bind(row.id, row.nonce, row.token_hash, approval.id, actorId, operation, row.token_hash),
    db.prepare(`UPDATE private_access SET revoked_at = ? WHERE inquiry_id = ? AND scope = ? AND token_hash <> ? AND revoked_at IS NULL
      AND EXISTS (SELECT 1 FROM customer_link_issuances WHERE id = ?)`)
      .bind(now, row.inquiry_id, scope, row.token_hash, row.id),
    db.prepare(`INSERT INTO audit_entries(id,actor_id,actor_kind,inquiry_id,action,operation_key,detail_json,created_at)
      SELECT ?,?,?,?,'customer-access.reissue',?,?,? WHERE EXISTS (SELECT 1 FROM customer_link_issuances WHERE id = ?)`)
      .bind(crypto.randomUUID(), actorId, actorId ? 'administrator' : 'system', row.inquiry_id, `customer-access:${operation}`, JSON.stringify({ scope }), now, row.id),
  ];
  return { id: row.id, statements };
}
export async function issueCustomerLink(db: AtomicDatabase, secret: string, id: string, scope: CustomerScope, operation: string, now: number, actor: string) {
  if (!await db.prepare("SELECT id FROM administrators WHERE id = ? AND enabled = 1 AND role IN ('tyson','cooper')").bind(actor).first()) throw new CustomerAccessError();
  const old = await db.prepare('SELECT l.id,l.created_by,p.inquiry_id,p.scope FROM customer_link_issuances l JOIN private_access p ON p.token_hash = l.token_hash WHERE l.operation_key = ?').bind(operation).first<{ id: string; created_by: string | null; inquiry_id: string; scope: string }>();
  if (old) {
    if (old.inquiry_id !== id || old.scope !== scope || old.created_by !== actor) throw new CustomerAccessError();
    return reconstructCustomerLink(db, secret, old.id, now);
  }
  const approved = await approvedAccess(db, id); if (!approved) throw new CustomerAccessError();
  const issue = await customerIssueStatements(db, secret, approved.approval, scope, operation, now, actor);
  await db.batch(issue.statements);
  return reconstructCustomerLink(db, secret, issue.id, now);
}
export async function revokeCustomerLinks(db: AtomicDatabase, id: string, scope: CustomerScope, actor: string, now: number, operation: string) {
  if (!uuid.test(operation) || !['full-record', 'payment-only'].includes(scope) || !await approvedAccess(db, id)
    || !await db.prepare("SELECT id FROM administrators WHERE id = ? AND enabled = 1 AND role IN ('tyson','cooper')").bind(actor).first()) throw new CustomerAccessError();
  const key = `customer-access:${operation}`;
  const old = await db.prepare('SELECT actor_id,inquiry_id,action,detail_json FROM audit_entries WHERE operation_key = ?').bind(key).first<{ actor_id: string | null; inquiry_id: string | null; action: string; detail_json: string }>();
  if (old) {
    if (old.actor_id !== actor || old.inquiry_id !== id || old.action !== 'customer-access.revoke' || old.detail_json !== JSON.stringify({ scope })) throw new CustomerAccessError();
    return;
  }
  const auditId = crypto.randomUUID();
  await db.batch([
    db.prepare(`INSERT INTO audit_entries(id,actor_id,actor_kind,inquiry_id,action,operation_key,detail_json,created_at)
      SELECT ?,?,'administrator',?,'customer-access.revoke',?,?,? WHERE EXISTS (SELECT 1 FROM administrators WHERE id = ? AND enabled = 1 AND role IN ('tyson','cooper'))
      AND EXISTS (SELECT 1 FROM approvals a JOIN inquiries i ON i.id = a.inquiry_id WHERE i.id = ? AND i.kind <> 'recommendation' AND i.business_state NOT IN ('requested','preparing-approval'))`)
      .bind(auditId, actor, id, key, JSON.stringify({ scope }), now, actor, id),
    db.prepare(`UPDATE private_access SET revoked_at = ? WHERE inquiry_id = ? AND scope = ? AND revoked_at IS NULL
      AND EXISTS (SELECT 1 FROM audit_entries WHERE id = ?)`)
      .bind(now, id, scope, auditId),
  ]);
  if (!await db.prepare('SELECT id FROM audit_entries WHERE id = ?').bind(auditId).first()) throw new CustomerAccessError();
}
type Session = { token_hash: string; access_hash: string; created_at: number; expires_at: number; revoked_at: number | null };
async function findAccess(db: AtomicDatabase, tokenHash: string, id: string, scope: CustomerScope, now: number) {
  const row = await db.prepare(`SELECT p.*, l.approval_id FROM private_access p JOIN customer_link_issuances l ON l.token_hash = p.token_hash
    WHERE p.token_hash = ? AND p.inquiry_id = ? AND p.scope = ?`).bind(tokenHash, id, scope).first<AccessRow & { approval_id: string }>();
  const approved = row ? await eligible(db, row, now) : null;
  return row && approved ? { row, approved } : null;
}
export async function exchangeCustomerLink(db: AtomicDatabase, token: string, id: string, scope: CustomerScope, now: number) {
  if (!hex.test(token)) throw new CustomerAccessError();
  const hash = await hashToken(token); const access = await findAccess(db, hash, id, scope, now); if (!access) throw new CustomerAccessError();
  const session = randomToken(); const sessionHash = await hashToken(session); const expires = Math.min(access.row.expires_at, now + FULL_AGE);
  await db.batch([
    // At most five stored sessions per link, including expired/revoked rows.
    // Cleanup is bounded, and rotation never changes the capability lifetime.
    db.prepare(`DELETE FROM customer_sessions WHERE token_hash IN (SELECT token_hash FROM customer_sessions
      WHERE expires_at <= ? OR revoked_at IS NOT NULL ORDER BY expires_at LIMIT 100)`).bind(now),
    db.prepare(`DELETE FROM customer_sessions WHERE token_hash IN (SELECT token_hash FROM customer_sessions
      WHERE access_hash = ? ORDER BY created_at DESC,token_hash DESC LIMIT -1 OFFSET 4)`).bind(hash),
    db.prepare(`INSERT INTO customer_sessions(token_hash,access_hash,created_at,expires_at)
      SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM private_access WHERE token_hash = ? AND revoked_at IS NULL AND expires_at > ?)`)
      .bind(sessionHash, hash, now, expires, hash, now),
  ]);
  // A concurrent state change must fail closed, including after the insert.
  if (!await findAccess(db, hash, id, scope, now) || !await db.prepare('SELECT token_hash FROM customer_sessions WHERE token_hash = ?').bind(sessionHash).first()) throw new CustomerAccessError();
  return { token: session, expires };
}
export async function customerSession(db: AtomicDatabase, token: string, id: string, scope: CustomerScope, now: number) {
  if (!hex.test(token)) return null;
  const row = await db.prepare('SELECT * FROM customer_sessions WHERE token_hash = ?').bind(await hashToken(token)).first<Session>();
  if (!row || row.revoked_at !== null || row.created_at > now || row.expires_at <= now) return null;
  const access = await findAccess(db, row.access_hash, id, scope, now);
  return access ? { ...access.approved, expires: Math.min(row.expires_at, access.row.expires_at) } : null;
}
export async function closeCustomerSession(db: AtomicDatabase, token: string, now: number) {
  await db.prepare('UPDATE customer_sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL').bind(now, await hashToken(token)).run();
}
export const customerCsrf = (secret: string, session: string) => mac(customerSecret(secret), `customer-csrf-v1:${session}`);
