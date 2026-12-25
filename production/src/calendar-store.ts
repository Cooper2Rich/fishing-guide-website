import type { AllocationRow, AuditRow } from './storage/records.ts';
import type { AtomicDatabase, PreparedDatabase, SqlValue } from './storage/repositories.ts';
import { hashToken } from './staff-auth.ts';
import { calendarDate, calendarInterval, chicagoDay, chicagoTime } from './calendar-time.ts';

export type CalendarRow = AllocationRow & { block_purpose: string | null; label: string; notes: string; reference: string | null; customer_name: string | null; trip_name: string | null; archived: number | null; mode: string | null };
const selection = `SELECT a.*,i.reference,i.name AS customer_name,i.archived,p.mode,
  COALESCE(json_extract(q.snapshot_json,'$.breakdown.selection.tripName'),
    CASE json_extract(q.snapshot_json,'$.breakdown.selection.species') WHEN 'bass' THEN 'Bass' WHEN 'crappie' THEN 'Crappie'
      WHEN 'white-bass-hybrids' THEN 'White bass / hybrids' ELSE CASE json_extract(q.snapshot_json,'$.breakdown.selection.kind')
        WHEN 'electronics' THEN 'Electronics set-up' END END) AS trip_name
  FROM calendar_allocations a LEFT JOIN inquiries i ON i.id=a.inquiry_id LEFT JOIN approvals p ON p.id=a.approval_id
  LEFT JOIN quotes q ON q.id=p.quote_id`;
export const calendarRecord = (db: PreparedDatabase, id: string) => db.prepare(selection + ' WHERE a.id = ?').bind(id).first<CalendarRow>();
export type CalendarRange = { from: string; to: string; start: number; end: number; month?: string; after?: { start: number; id: string } };
export function shiftMonth(month: string, offset: number): string {
  const date = new Date(calendarDate(month + '-01'));
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}
export function calendarRange(params: URLSearchParams, now: number): CalendarRange {
  for (const [key] of params) if (!['month', 'from', 'to', 'after', 'id', 'block'].includes(key) || params.getAll(key).length !== 1) throw new RangeError('Invalid calendar range.');
  const custom = params.has('from') || params.has('to');
  if (custom && params.has('month') || params.has('block') && params.get('block') !== '1') throw new RangeError('Invalid calendar selection.');
  const currentDay = chicagoDay(now);
  const month = custom ? '' : params.get('month') ?? currentDay.slice(0, 7);
  if (!custom) calendarDate(month + '-01');
  const from = params.get('from') ?? (custom ? currentDay : month + '-01');
  const to = params.get('to') ?? (custom ? new Date(calendarDate(from) + 7 * 86400000).toISOString().slice(0, 10) : shiftMonth(month, 1) + '-01');
  const endOfCalendar = to === '2100-01-01';
  const days = ((endOfCalendar ? Date.UTC(2100,0,1) : calendarDate(to)) - calendarDate(from)) / 86400000;
  if (days < 1 || days > 31) throw new RangeError('Choose a calendar range of 1 to 31 days. The end date is exclusive.');
  const after = params.get('after'); const id = params.get('id');
  if ((after === null) !== (id === null) || after !== null && (!/^\d{1,15}$/.test(after) || Number(after) > 253402300799999 || !id || id.length > 100)) throw new RangeError('Invalid calendar page.');
  return { from, to, start: chicagoTime(from + 'T00:00'), end: endOfCalendar ? Date.UTC(2100,0,1,6) : chicagoTime(to + 'T00:00'),
    ...(month ? { month } : {}), ...(after !== null && id ? { after: { start: Number(after), id } } : {}) };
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
