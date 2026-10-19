import { createPriceVersion, INITIAL_PRICES } from './domain/quotes.ts';
import type { PriceVersion, RateKey } from './domain/quotes.ts';
import type { AtomicDatabase, PreparedDatabase } from './storage/repositories.ts';
import type { AuditRow } from './storage/records.ts';
import { hashToken } from './staff-auth.ts';

export const PRICE_FIELDS = [
  ['bassHalf', 'Bass · half day'], ['bassFull', 'Bass · full day'],
  ['crappieHalf', 'Crappie · half day'], ['crappieFull', 'Crappie · full day'],
  ['hybridsHalf', 'White bass / hybrids · half day'], ['electronics', 'Electronics set-up'],
  ['extraOne', 'One additional fishing angler'], ['extraTwo', 'Two additional fishing anglers · total'],
] as const;
export type PriceEdit = { version: string; operation: string; prices: PriceVersion };

/** A successfully read empty pointer means the approved starting schedule.
 * Missing/malformed storage is an outage, never permission to advertise defaults. */
export async function currentPrices(db: PreparedDatabase): Promise<PriceVersion> {
  const row = await db.prepare(`SELECT c.price_version_id,p.rates_json FROM current_prices c
    LEFT JOIN price_versions p ON p.id = c.price_version_id WHERE c.singleton = 1`)
    .first<{ price_version_id: string | null; rates_json: string | null }>();
  if (!row || row.price_version_id !== null && row.rates_json === null) throw new Error('Current rates unavailable.');
  return row.price_version_id === null ? INITIAL_PRICES : createPriceVersion(row.price_version_id, JSON.parse(row.rates_json!) as PriceVersion['rates']);
}

/** Parse decimal USD using digits only: no float rounding or exponent syntax. */
export function usdCents(raw: string): number {
  if (!/^\d{1,14}(?:\.\d{1,2})?$/.test(raw)) throw new RangeError('Enter each rate in USD using digits and up to two decimal places.');
  const [whole = '', fraction = ''] = raw.split('.');
  const amount = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  if (amount > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError('The rate is too large. Enter a safe USD amount.');
  return Number(amount);
}
export function priceEdit(fields: Record<string, string>): PriceEdit {
  const keys: readonly string[] = PRICE_FIELDS.map(([key]) => key);
  if (Object.keys(fields).some(key => !['csrf', 'version', 'operation', ...keys].includes(key))
    || !fields.version || fields.version.length > 100 || !/^[a-f0-9-]{36}$/.test(fields.operation ?? '')) throw new RangeError('Reload and review the price form.');
  const base = Object.fromEntries(PRICE_FIELDS.slice(0, 6).map(([key]) => [key, usdCents(fields[key] ?? '')])) as Record<RateKey, number>;
  return { version: fields.version, operation: fields.operation!, prices: createPriceVersion(`rates-${fields.operation}`, {
    base, extraOne: usdCents(fields.extraOne ?? ''), extraTwo: usdCents(fields.extraTwo ?? ''),
  }) };
}

/** Version insertion, pointer CAS and audit commit together. No historical
 * snapshots are rewritten. A retry is bound to the actor and exact payload. */
export async function savePrices(db: AtomicDatabase, actorId: string, edit: PriceEdit, now: number): Promise<'saved' | 'stale' | 'conflict'> {
  const prices = createPriceVersion(edit.prices.id, edit.prices.rates);
  if (prices.id !== `rates-${edit.operation}`) throw new RangeError('Invalid price operation.');
  const key = `prices:${edit.operation}`;
  const fingerprint = await hashToken(JSON.stringify({ actorId, version: edit.version, prices }));
  await db.batch([
    db.prepare(`INSERT INTO price_versions(id,currency,rates_json,created_by,created_at)
      SELECT ?,'USD',?,?,? WHERE EXISTS (SELECT 1 FROM current_prices WHERE singleton = 1 AND COALESCE(price_version_id,?) = ?)
      AND NOT EXISTS (SELECT 1 FROM audit_entries WHERE operation_key = ?)`)
      .bind(prices.id, JSON.stringify(prices.rates), actorId, now, INITIAL_PRICES.id, edit.version, key),
    db.prepare(`UPDATE current_prices SET price_version_id = ? WHERE singleton = 1 AND COALESCE(price_version_id,?) = ?
      AND EXISTS (SELECT 1 FROM price_versions WHERE id = ?) AND NOT EXISTS (SELECT 1 FROM audit_entries WHERE operation_key = ?)`)
      .bind(prices.id, INITIAL_PRICES.id, edit.version, prices.id, key),
    db.prepare(`INSERT INTO audit_entries(id,actor_id,actor_kind,action,operation_key,detail_json,created_at)
      SELECT ?,?,'administrator','prices.update',?,?,? WHERE changes() = 1`)
      .bind(crypto.randomUUID(), actorId, key, JSON.stringify({ fingerprint, fromVersion: edit.version, toVersion: prices.id }), now),
  ]);
  const audit = await db.prepare('SELECT * FROM audit_entries WHERE operation_key = ?').bind(key).first<AuditRow>();
  if (!audit) return 'stale';
  return audit.actor_id === actorId && JSON.parse(audit.detail_json).fingerprint === fingerprint ? 'saved' : 'conflict';
}
