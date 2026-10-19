import { isCalendarDate, serviceErrors } from './domain/services.ts';
import type { SeasonalWindow, ServiceContext, ServiceSelection } from './domain/services.ts';
import type { AtomicDatabase, PreparedDatabase } from './storage/repositories.ts';
import type { AuditRow } from './storage/records.ts';
import { hashToken } from './staff-auth.ts';

export const CLOSED_READINESS = 'unconfigured';
export const SEASONAL_SERVICES = [
  ['crappie-athens', 'Crappie · Lake Athens', 'crappie', 'lake-athens'],
  ['crappie-cedar', 'Crappie · Cedar Creek', 'crappie', 'cedar-creek'],
  ['hybrids-cedar', 'White Bass / Hybrids · Cedar Creek', 'white-bass-hybrids', 'cedar-creek'],
] as const;
export type ReadinessEntry = SeasonalWindow & Readonly<{ open: boolean }>;
export type Readiness = Readonly<{ id: string; entries: readonly ReadinessEntry[] }>;
export type ReadinessEdit = { version: string; operation: string; readiness: Readiness };
export function chicagoDate(now: number): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  return ['year', 'month', 'day'].map(key => parts.find(p => p.type === key)?.value).join('-');
}
function entries(value: unknown): readonly ReadinessEntry[] {
  if (!Array.isArray(value) || value.length !== 3) throw new RangeError('Review all three seasonal services.');
  return Object.freeze(SEASONAL_SERVICES.map(([, , species, lake], i) => {
    const entry = value[i] as ReadinessEntry;
    if (!entry || entry.species !== species || entry.lake !== lake || typeof entry.open !== 'boolean') throw new RangeError('Choose an offered seasonal service and lake.');
    for (const key of ['startsOn', 'endsOn', 'approach', 'equipment'] as const) if (typeof entry[key] !== 'string' || entry[key].length > (key.endsWith('On') ? 10 : 2000)) throw new RangeError('Season dates and details must fit the displayed limits.');
    if ((entry.startsOn || entry.endsOn || entry.open) && (!isCalendarDate(entry.startsOn) || !isCalendarDate(entry.endsOn) || entry.startsOn > entry.endsOn)) throw new RangeError('Enter valid season start and end dates in order.');
    if (entry.open && (!entry.approach.trim() || !entry.equipment.trim())) throw new RangeError('Opening a service requires approach and equipment details.');
    return Object.freeze({ species, lake, open: entry.open, startsOn: entry.startsOn, endsOn: entry.endsOn, approach: entry.approach.trim(), equipment: entry.equipment.trim() });
  }));
}
export async function currentReadiness(db: PreparedDatabase): Promise<Readiness> {
  const row = await db.prepare(`SELECT c.version_id,v.configuration_json FROM current_service_readiness c
    LEFT JOIN service_readiness_versions v ON v.id = c.version_id WHERE c.singleton = 1`).first<{ version_id: string | null; configuration_json: string | null }>();
  if (!row || row.version_id !== null && !row.configuration_json) throw new Error('Service readiness unavailable.');
  return Object.freeze({ id: row.version_id ?? CLOSED_READINESS, entries: row.version_id === null ? Object.freeze([]) : entries(JSON.parse(row.configuration_json!)) });
}
export function readinessContext(readiness: Readiness, today: string, date?: string): ServiceContext {
  return { today, ...(date === undefined ? {} : { date }), seasonalWindows: readiness.entries.filter(entry => entry.open && entry.endsOn >= today) };
}
/** Shared current policy for requests and the later approval transaction. The returned
 * version must also guard the write in the same transaction as any acceptance. */
export async function currentServicePolicy(db: PreparedDatabase, selection: ServiceSelection, date: string, now: number) {
  const readiness = await currentReadiness(db);
  const context = readinessContext(readiness, chicagoDate(now), date);
  return { readiness, context, errors: serviceErrors(selection, context), version: readiness.id };
}
export function readinessEdit(fields: Record<string, string>): ReadinessEdit {
  const keys = SEASONAL_SERVICES.flatMap(([key]) => ['open', 'startsOn', 'endsOn', 'approach', 'equipment'].map(field => `${key}-${field}`));
  if (Object.keys(fields).some(key => !['csrf', 'version', 'operation', ...keys].includes(key)) || !fields.version || fields.version.length > 100 || !/^[a-f0-9-]{36}$/.test(fields.operation ?? '')) throw new RangeError('Reload and review the service form.');
  const value = SEASONAL_SERVICES.map(([key, , species, lake]) => {
    const open = fields[`${key}-open`];
    if (!['open', 'closed'].includes(open ?? '')) throw new RangeError('Choose open or closed for each service.');
    return { species, lake, open: open === 'open', startsOn: fields[`${key}-startsOn`] ?? '', endsOn: fields[`${key}-endsOn`] ?? '', approach: fields[`${key}-approach`] ?? '', equipment: fields[`${key}-equipment`] ?? '' };
  });
  return { version: fields.version, operation: fields.operation!, readiness: { id: `readiness-${fields.operation}`, entries: entries(value) } };
}
export async function saveReadiness(db: AtomicDatabase, actorId: string, edit: ReadinessEdit, now: number): Promise<'saved' | 'stale' | 'conflict'> {
  if (edit.readiness.id !== `readiness-${edit.operation}`) throw new RangeError('Invalid service operation.');
  const configuration = entries(edit.readiness.entries); const key = `readiness:${edit.operation}`;
  const fingerprint = await hashToken(JSON.stringify({ actorId, version: edit.version, configuration }));
  await db.batch([
    db.prepare(`INSERT INTO service_readiness_versions(id,configuration_json,created_by,created_at)
      SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM administrators WHERE id = ? AND role = 'tyson' AND enabled = 1)
      AND EXISTS (SELECT 1 FROM current_service_readiness WHERE singleton = 1 AND COALESCE(version_id,?) = ?)
      AND NOT EXISTS (SELECT 1 FROM audit_entries WHERE operation_key = ?)`)
      .bind(edit.readiness.id, JSON.stringify(configuration), actorId, now, actorId, CLOSED_READINESS, edit.version, key),
    db.prepare(`UPDATE current_service_readiness SET version_id = ? WHERE singleton = 1 AND COALESCE(version_id,?) = ?
      AND EXISTS (SELECT 1 FROM service_readiness_versions WHERE id = ? AND created_by = ?)
      AND EXISTS (SELECT 1 FROM administrators WHERE id = ? AND role = 'tyson' AND enabled = 1)
      AND NOT EXISTS (SELECT 1 FROM audit_entries WHERE operation_key = ?)`)
      .bind(edit.readiness.id, CLOSED_READINESS, edit.version, edit.readiness.id, actorId, actorId, key),
    db.prepare(`INSERT INTO audit_entries(id,actor_id,actor_kind,action,operation_key,detail_json,created_at)
      SELECT ?,?,'administrator','service-readiness.update',?,?,? WHERE changes() = 1`)
      .bind(crypto.randomUUID(), actorId, key, JSON.stringify({ fingerprint, fromVersion: edit.version, toVersion: edit.readiness.id, permission: 'tyson' }), now),
  ]);
  const audit = await db.prepare('SELECT * FROM audit_entries WHERE operation_key = ?').bind(key).first<AuditRow>();
  if (!audit) return 'stale';
  return audit.actor_id === actorId && JSON.parse(audit.detail_json).fingerprint === fingerprint ? 'saved' : 'conflict';
}
