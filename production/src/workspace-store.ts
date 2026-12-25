import type { AtomicDatabase, Cursor, Page, PreparedDatabase, SqlValue } from './storage/repositories.ts';
import type { AuditRow, BudgetRow, InquiryRow } from './storage/records.ts';
import { hashToken } from './staff-auth.ts';
import { capacityStatus } from './storage/capacity.ts';
import { INTAKE_COSTS } from './booking-store.ts';

export const WORKSPACE_PAGE_SIZE = 25;
const followUp = "(business_state = 'requested' AND trim(follow_up) = '')";
type CustomerLink = Pick<InquiryRow, 'id' | 'name' | 'reference'> & { needs_follow_up: number };
export type WorkspaceNavigation = { customers: CustomerLink[]; total: number; more: boolean; recordsAttention: boolean };

export async function workspaceNavigation(db: PreparedDatabase, now: number): Promise<WorkspaceNavigation | null> {
  try {
    const [count, customers, usage] = await Promise.all([
      db.prepare(`SELECT total, (
          NOT EXISTS(SELECT 1 FROM backup_manifests WHERE state='complete' AND created_at>=?)
          OR (SELECT state FROM backup_manifests ORDER BY created_at DESC LIMIT 1) IN ('failed','pending')
          OR EXISTS(SELECT 1 FROM backup_alerts WHERE state<>'healthy')
          OR EXISTS(SELECT 1 FROM provider_events WHERE state='failed')
          OR EXISTS(SELECT 1 FROM checkout_lifecycles WHERE exception_code IS NOT NULL)
          OR EXISTS(SELECT 1 FROM approval_preparations WHERE state IN ('preparing','abandoning'))
          OR EXISTS(SELECT 1 FROM stripe_operations WHERE state IN ('failed','unknown','reconcile'))
          OR EXISTS(SELECT 1 FROM operational_circuits WHERE paused=1)
        ) AS attention FROM workspace_follow_up WHERE singleton = 1`)
        .bind(now-26*3600000).first<{ total: number; attention: number }>(),
      db.prepare(`SELECT id, name, reference, ${followUp} AS needs_follow_up FROM inquiries
        WHERE archived = 0 AND NOT EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=inquiries.id)
        ORDER BY ${followUp} DESC, created_at DESC, id DESC LIMIT 26`).all<CustomerLink>(),
      db.prepare('SELECT * FROM usage_budgets ORDER BY id LIMIT 101').all<BudgetRow>(),
    ]);
    const budgetIds = new Set(usage.results.map(row => row.id));
    const capacityAttention = usage.results.length > 100 || usage.results.some(row => capacityStatus(row,now).level !== 'ready') ||
      INTAKE_COSTS.some(cost => !budgetIds.has(cost.budgetId));
    return count ? { customers: customers.results.slice(0, WORKSPACE_PAGE_SIZE), total: count.total,
      more: customers.results.length > WORKSPACE_PAGE_SIZE, recordsAttention: Boolean(count.attention) || capacityAttention } : null;
  } catch { return null; }
}

export type WorkspaceFilter = { archive: 'active' | 'archived' | 'all' | 'follow-up'; kind: '' | InquiryRow['kind']; search: string; cursor?: Cursor };
export function workspaceFilter(params: URLSearchParams, history = false): WorkspaceFilter {
  for (const [key] of params) if (!['archive', 'kind', 'q', 'before', 'id'].includes(key) || params.getAll(key).length !== 1) throw new RangeError('Invalid filter.');
  const archive = params.get('archive') ?? (history ? 'all' : 'active'); const kind = params.get('kind') ?? '';
  const search = (params.get('q') ?? '').trim().toLowerCase();
  if (!['active', 'archived', 'all', 'follow-up'].includes(archive) || !['', 'fishing', 'electronics', 'recommendation'].includes(kind) || search.length > 100) throw new RangeError('Invalid filter.');
  const before = params.get('before'); const id = params.get('id');
  if ((before === null) !== (id === null) || before !== null && (!/^\d{1,15}$/.test(before) || Number(before) > 253402300799999 || !id || id.length > 100)) throw new RangeError('Invalid cursor.');
  return { archive: archive as WorkspaceFilter['archive'], kind: kind as WorkspaceFilter['kind'], search,
    ...(before !== null && id ? { cursor: { createdAt: Number(before), id } } : {}) };
}

/** Each indexed branch returns at most 26 records; merge/dedup is bounded to 156.
 * Prefix search supports customer name, email or reference; no wildcard scans. */
export async function workspaceList(db: PreparedDatabase, filter: WorkspaceFilter): Promise<Page<InquiryRow>> {
  const rows = new Map<string, InquiryRow>();
  for (const archived of filter.archive === 'all' ? [0, 1] : [filter.archive === 'archived' ? 1 : 0]) {
    for (const column of filter.search ? ['name', 'email', 'reference'] : ['']) {
      const values: SqlValue[] = [archived]; let where = '';
      if (filter.archive === 'follow-up') where += ` AND ${followUp} = 1`;
      if (column) { where += ` AND lower(${column}) >= ? AND lower(${column}) < ?`; values.push(filter.search, filter.search + '\uffff'); }
      if (filter.kind) { where += ' AND kind = ?'; values.push(filter.kind); }
      if (filter.cursor) { where += ' AND (created_at, id) < (?, ?)'; values.push(filter.cursor.createdAt, filter.cursor.id); }
      const result = await db.prepare(`SELECT * FROM inquiries WHERE archived = ?${where}
        AND NOT EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=inquiries.id)
        ORDER BY created_at DESC, id DESC LIMIT 26`).bind(...values).all<InquiryRow>();
      for (const row of result.results) rows.set(row.id, row);
    }
  }
  const sorted = [...rows.values()].sort((a, b) => b.created_at - a.created_at || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
  const records = sorted.slice(0, WORKSPACE_PAGE_SIZE); const last = records.at(-1);
  return { records, next: sorted.length > WORKSPACE_PAGE_SIZE && last ? { createdAt: last.created_at, id: last.id } : null };
}
export const workspaceRecord = (db: PreparedDatabase, id: string) => db.prepare('SELECT * FROM inquiries WHERE id = ?').bind(id).first<InquiryRow>();
export const exportableWorkspaceRecord = (db: PreparedDatabase, id: string) =>
  db.prepare('SELECT * FROM inquiries WHERE id=? AND NOT EXISTS(SELECT 1 FROM deletion_jobs WHERE inquiry_id=inquiries.id)').bind(id).first<InquiryRow>();
export type WorkspaceEdit = { action: 'archive' | 'unarchive' | 'follow-up'; value: string; version: number; operation: string };
export function workspaceEdit(fields: Record<string, string>): WorkspaceEdit {
  if (Object.keys(fields).some(key => !['csrf', 'action', 'value', 'version', 'operation'].includes(key))
    || !['archive', 'unarchive', 'follow-up'].includes(fields.action ?? '') || !/^[1-9]\d{0,9}$/.test(fields.version ?? '')
    || !/^[a-f0-9-]{36}$/.test(fields.operation ?? '') || (fields.value ?? '').length > 2000
    || fields.action !== 'follow-up' && (fields.value ?? '') !== '') throw new RangeError('Review the form. Follow-up must be 2,000 characters or fewer.');
  return { action: fields.action as WorkspaceEdit['action'], value: fields.value ?? '', version: Number(fields.version), operation: fields.operation! };
}
/** The update and audit share D1's atomic batch. A retry is scoped to the exact
 * actor, record and payload. Archive changes only visibility/version. */
export async function saveWorkspaceEdit(db: AtomicDatabase, id: string, actorId: string, edit: WorkspaceEdit, now: number): Promise<'saved' | 'stale' | 'conflict'> {
  const key = `workspace:${edit.operation}`; const fingerprint = await hashToken(JSON.stringify({ id, actorId, ...edit }));
  const assignment = edit.action === 'follow-up' ? 'follow_up = ?' : 'archived = ?';
  await db.batch([
    db.prepare(`UPDATE inquiries SET ${assignment}, version = version + 1 WHERE id = ? AND version = ?
      AND NOT EXISTS (SELECT 1 FROM audit_entries WHERE operation_key = ?)`)
      .bind(edit.action === 'follow-up' ? edit.value : edit.action === 'archive' ? 1 : 0, id, edit.version, key),
    db.prepare(`INSERT INTO audit_entries(id,actor_id,actor_kind,inquiry_id,action,operation_key,detail_json,created_at)
      SELECT ?,?,'administrator',?,?,?,?,? WHERE changes() = 1`)
      .bind(crypto.randomUUID(), actorId, id, `workspace.${edit.action}`, key, JSON.stringify({ fingerprint, fromVersion: edit.version, toVersion: edit.version + 1 }), now),
  ]);
  const audit = await db.prepare('SELECT * FROM audit_entries WHERE operation_key = ?').bind(key).first<AuditRow>();
  if (!audit) return 'stale';
  return audit.actor_id === actorId && audit.inquiry_id === id && JSON.parse(audit.detail_json).fingerprint === fingerprint ? 'saved' : 'conflict';
}
