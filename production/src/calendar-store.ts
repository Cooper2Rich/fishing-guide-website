import type { AllocationRow, AuditRow } from './storage/records.ts';
import type { AtomicDatabase, PreparedDatabase, SqlValue } from './storage/repositories.ts';
import { hashToken, StaffAuthError } from './staff-auth.ts';
import { calendarDate, calendarInterval, chicagoDay, chicagoTime } from './calendar-time.ts';

export type CalendarRow = AllocationRow & { block_purpose: string | null; label: string; notes: string; reference: string | null; archived: number | null; mode: string | null };
const selection = 'SELECT a.*, i.reference, i.archived, p.mode FROM calendar_allocations a LEFT JOIN inquiries i ON i.id = a.inquiry_id LEFT JOIN approvals p ON p.id = a.approval_id';
export const calendarRecord = (db: PreparedDatabase, id: string) => db.prepare(selection + ' WHERE a.id = ?').bind(id).first<CalendarRow>();
export type CalendarRange = { from: string; to: string; start: number; end: number; after?: { start: number; id: string } };
export function calendarRange(params: URLSearchParams, now: number): CalendarRange {
  for (const [key] of params) if (!['from', 'to', 'after', 'id'].includes(key) || params.getAll(key).length !== 1) throw new RangeError('Invalid calendar range.');
  const from = params.get('from') ?? chicagoDay(now);
  const to = params.get('to') ?? new Date(calendarDate(from) + 7 * 86400000).toISOString().slice(0, 10);
  const days = (calendarDate(to) - calendarDate(from)) / 86400000;
  if (days < 1 || days > 31) throw new RangeError('Choose a calendar range of 1 to 31 days. The end date is exclusive.');
  const after = params.get('after'); const id = params.get('id');
  if ((after === null) !== (id === null) || after !== null && (!/^\d{1,15}$/.test(after) || Number(after) > 253402300799999 || !id || id.length > 100)) throw new RangeError('Invalid calendar page.');
  return { from, to, start: chicagoTime(from + 'T00:00'), end: chicagoTime(to + 'T00:00'), ...(after !== null && id ? { after: { start: Number(after), id } } : {}) };
}
export async function calendarList(db: PreparedDatabase, range: CalendarRange): Promise<{ records: CalendarRow[]; more: boolean }> {
  const values: SqlValue[] = [range.end, range.start];
  const cursor = range.after ? ' AND (a.start_at,a.id) > (?,?)' : '';
  if (range.after) values.push(range.after.start, range.after.id);
  const { results } = await db.prepare(selection + ` WHERE a.resource = 'tyson' AND a.start_at < ? AND a.end_at > ?${cursor} ORDER BY a.start_at,a.id LIMIT 101`).bind(...values).all<CalendarRow>();
  return { records: results.slice(0, 100), more: results.length > 100 };
}
export type BlockEdit = { action: 'create' | 'edit' | 'release'; purpose: 'travel' | 'preparation' | 'time-off' | 'buffer'; label: string; notes: string; start: number; end: number; version: number; operation: string };
export function blockEdit(fields: Record<string, string>): BlockEdit {
  if (Object.keys(fields).some(key => !['csrf', 'action', 'purpose', 'label', 'notes', 'start', 'end', 'startOffset', 'endOffset', 'version', 'operation'].includes(key))
    || !['create', 'edit', 'release'].includes(fields.action ?? '') || !['travel', 'preparation', 'time-off', 'buffer'].includes(fields.purpose ?? '')
    || !(fields.label ?? '').trim() || fields.label!.length > 100 || (fields.notes ?? '').length > 2000
    || !/^[1-9]\d{0,9}$/.test(fields.version ?? '') || !/^[a-f0-9-]{36}$/.test(fields.operation ?? '')) throw new RangeError('Review the block form: label is required (100 characters maximum), notes 2,000 maximum.');
  const start = chicagoTime(fields.start ?? '', fields.startOffset); const end = chicagoTime(fields.end ?? '', fields.endOffset); calendarInterval(start, end);
  return { action: fields.action as BlockEdit['action'], purpose: fields.purpose as BlockEdit['purpose'], label: fields.label!.trim(), notes: fields.notes ?? '', start, end, version: Number(fields.version), operation: fields.operation! };
}
export class CalendarConflict extends Error {}
async function conflictError(db: PreparedDatabase, start: number, end: number, now: number, exclude = ''): Promise<CalendarConflict> {
  const unresolved = await db.prepare(`SELECT id FROM calendar_allocations WHERE resource = 'tyson' AND state = 'active' AND start_at < ? AND end_at > ? AND id <> ? AND expires_at <= ? LIMIT 1`).bind(end, start, exclude, now).first();
  return new CalendarConflict(unresolved ? 'An elapsed hold or provisional lock still needs provider reconciliation. Ask Tyson to review the provider outcome before reusing this interval; a calendar block cannot release it.' : 'This interval overlaps an active reservation, hold or block. Review the calendar and choose conflict-free times. Adjacent times are allowed when no buffer overlaps.');
}
async function auditResult(db: PreparedDatabase, key: string, fingerprint: string, actor: string): Promise<'saved' | 'stale' | 'conflict'> {
  const audit = await db.prepare('SELECT * FROM audit_entries WHERE operation_key = ?').bind(key).first<AuditRow>();
  return !audit ? 'stale' : audit.actor_id === actor && JSON.parse(audit.detail_json).fingerprint === fingerprint ? 'saved' : 'conflict';
}
/** D1 serializes the write+trigger+audit batch. No optimistic expiry release.
 * Block maintenance never changes inquiry, approval or financial state. */
export async function saveBlock(db: AtomicDatabase, id: string, actor: string, edit: BlockEdit, now: number): Promise<'saved' | 'stale' | 'conflict'> {
  const key = `calendar:${edit.operation}`; const fingerprint = await hashToken(JSON.stringify({ id, actor, ...edit }));
  const kind = edit.purpose === 'buffer' ? 'buffer' : 'block';
  const mutation = edit.action === 'create'
    ? db.prepare(`INSERT INTO calendar_allocations(id,resource,kind,state,start_at,end_at,operation_key,created_by,created_at,block_purpose,label,notes)
      SELECT ?,'tyson',?,'active',?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM administrators WHERE id = ? AND enabled = 1) AND NOT EXISTS (SELECT 1 FROM audit_entries WHERE operation_key = ?)`)
      .bind(id, kind, edit.start, edit.end, key, actor, now, edit.purpose, edit.label, edit.notes, actor, key)
    : db.prepare(`UPDATE calendar_allocations SET kind = CASE WHEN ? = 'release' THEN kind ELSE ? END, state = ?, start_at = CASE WHEN ? = 'release' THEN start_at ELSE ? END, end_at = CASE WHEN ? = 'release' THEN end_at ELSE ? END, block_purpose = CASE WHEN ? = 'release' THEN block_purpose ELSE ? END, label = CASE WHEN ? = 'release' THEN label ELSE ? END, notes = CASE WHEN ? = 'release' THEN notes ELSE ? END, version = version + 1
      WHERE id = ? AND version = ? AND state = 'active' AND kind IN ('block','buffer') AND inquiry_id IS NULL AND approval_id IS NULL
      AND EXISTS (SELECT 1 FROM administrators WHERE id = ? AND enabled = 1) AND NOT EXISTS (SELECT 1 FROM audit_entries WHERE operation_key = ?)`)
      .bind(edit.action, kind, edit.action === 'release' ? 'released' : 'active', edit.action, edit.start, edit.action, edit.end, edit.action, edit.purpose, edit.action, edit.label, edit.action, edit.notes, id, edit.version, actor, key);
  try { await db.batch([mutation, db.prepare(`INSERT INTO audit_entries(id,actor_id,actor_kind,action,operation_key,detail_json,created_at)
    SELECT ?,?,'administrator',?,?,?,? WHERE changes() = 1`).bind(crypto.randomUUID(), actor, `calendar.block.${edit.action}`, key, JSON.stringify({ fingerprint, allocation: id, fromVersion: edit.action === 'create' ? 0 : edit.version }), now)]); }
  catch (error) { if (String(error).includes('calendar interval conflicts')) throw await conflictError(db, edit.start, edit.end, now, edit.action === 'create' ? '' : id); throw error; }
  return auditResult(db, key, fingerprint, actor);
}

export type BookingAllocation = { id: string; inquiryId: string; approvalId: string | null; kind: 'provisional' | 'hold' | 'reservation'; start: number; end: number; expiresAt: number | null; operation: string };
/** Internal allocation seam for later approval/phone workflows, with no HTTP
 * confirmation bypass. Caller must persist the approved quote/arrangements first.
 * This records capacity only; it never claims a payment or confirms an inquiry. */
export async function allocateBookingInterval(db: AtomicDatabase, actor: string, input: BookingAllocation, now: number): Promise<'saved' | 'stale' | 'conflict'> {
  calendarInterval(input.start, input.end);
  if (!/^[a-f0-9-]{36}$/.test(input.operation) || !input.id || input.id.length > 100 || !input.inquiryId || input.inquiryId.length > 100 || !['provisional', 'hold', 'reservation'].includes(input.kind)
    || input.kind !== 'provisional' && !input.approvalId || input.kind === 'provisional' && input.approvalId !== null
    || input.kind === 'reservation' && input.expiresAt !== null
    || input.kind !== 'reservation' && (!Number.isSafeInteger(input.expiresAt) || input.expiresAt! <= now || input.expiresAt! > input.start)
    || input.kind === 'provisional' && input.expiresAt! > now + 300000) throw new RangeError('Review the allocation, actual times and expiry (provisional maximum five minutes).');
  const owner = await db.prepare("SELECT id FROM administrators WHERE id = ? AND enabled = 1 AND role = 'tyson'").bind(actor).first();
  if (!owner) throw new StaffAuthError(403);
  const key = `allocation:${input.operation}`; const fingerprint = await hashToken(JSON.stringify({ actor, ...input }));
  try { await db.batch([
    db.prepare(`INSERT INTO calendar_allocations(id,resource,inquiry_id,approval_id,kind,state,start_at,end_at,expires_at,operation_key,created_by,created_at)
      SELECT ?,'tyson',?,?,?,'active',?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM audit_entries WHERE operation_key = ?)
      AND EXISTS (SELECT 1 FROM administrators WHERE id = ? AND enabled = 1 AND role = 'tyson')
      AND (? = 'provisional' OR EXISTS (SELECT 1 FROM approvals WHERE id = ? AND inquiry_id = ? AND start_at = ? AND end_at = ? AND (? = 'reservation' OR booking_deadline_at = ?)))`)
      .bind(input.id, input.inquiryId, input.approvalId, input.kind, input.start, input.end, input.expiresAt, key, actor, now, key, actor, input.kind, input.approvalId, input.inquiryId, input.start, input.end, input.kind, input.expiresAt),
    db.prepare(`INSERT INTO audit_entries(id,actor_id,actor_kind,inquiry_id,action,operation_key,detail_json,created_at) SELECT ?,?,'administrator',?,'calendar.allocate',?,?,? WHERE changes() = 1`)
      .bind(crypto.randomUUID(), actor, input.inquiryId, key, JSON.stringify({ fingerprint, allocation: input.id }), now),
  ]); } catch (error) { if (String(error).includes('calendar interval conflicts')) throw await conflictError(db, input.start, input.end, now); throw error; }
  return auditResult(db, key, fingerprint, actor);
}
