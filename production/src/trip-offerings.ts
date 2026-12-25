import { DEPOSIT_CENTS } from './domain/quotes.ts';
import { isCalendarDate } from './domain/services.ts';
import type { TripCatalog, TripDetails, TripLake, TripOffering, TripSeason } from './domain/trip-offerings.ts';
import { RECOMMENDATION_LAKES } from './domain/validation.ts';
import { usdCents } from './prices.ts';
import { currentStaffSql, staffBindings } from './record-privacy.ts';
import type { StaffActor } from './staff-auth.ts';
import { hashToken } from './staff-auth.ts';
import { Capacity, DAY } from './storage/capacity.ts';
import type { AtomicDatabase, PreparedDatabase } from './storage/repositories.ts';
import { CONTENT_COSTS } from './testimonials.ts';

const tripLimit = 60;
type TripRow = Pick<TripOffering, 'id' | 'kind' | 'state' | 'version'> & { details_json: string };
type CatalogRow = {
  catalog_version: number; third_angler_cents: number; id: string | null;
} & Omit<TripRow, 'id' | 'version'> & { trip_version: number };

const parseTrip = (row: TripRow): TripOffering => ({
  ...JSON.parse(row.details_json) as TripDetails, id: row.id, kind: row.kind, state: row.state, version: row.version,
});
export async function readTrip(db: PreparedDatabase, id: string) {
  const row = await db.prepare('SELECT id,kind,state,version,details_json FROM trip_offerings WHERE id=?').bind(tripId(id)).first<TripRow>();
  return row ? parseTrip(row) : null;
}
export async function readTripRevision(db: PreparedDatabase, id: string, version: number) {
  const row = await db.prepare(`SELECT t.id,t.kind,r.state,r.version,r.details_json FROM trip_offering_revisions r
    JOIN trip_offerings t ON t.id=r.trip_id WHERE r.trip_id=? AND r.version=?`).bind(tripId(id),version).first<TripRow>();
  if (!row) return null;
  const { results } = await db.prepare(`WITH seasons AS (
    SELECT entry.value AS season, ROW_NUMBER() OVER(PARTITION BY json_extract(entry.value,'$.lake') ORDER BY r.version DESC) AS latest
    FROM trip_offering_revisions r, json_each(r.details_json,'$.seasons') entry WHERE r.trip_id=? AND r.version<=?
  ) SELECT season FROM seasons WHERE latest=1`).bind(id,version).all<{ season:string }>();
  return { ...parseTrip(row), seasons:results.map(item => JSON.parse(item.season) as TripSeason) };
}

export async function readTripCatalog(db: PreparedDatabase): Promise<TripCatalog> {
  const { results } = await db.prepare(`SELECT g.version catalog_version,g.third_angler_cents,
    t.id,t.kind,t.state,t.version trip_version,t.details_json
    FROM trip_catalog g
    LEFT JOIN (SELECT * FROM trip_offerings WHERE state<>'removed' ORDER BY updated_at,id LIMIT ${tripLimit+1}) t ON 1=1
    WHERE g.singleton=1 ORDER BY t.updated_at,t.id`).all<CatalogRow>();
  const first = results[0];
  if (!first || results.length > tripLimit) throw new Error('Current trip offerings are unavailable.');
  const offerings = results.flatMap(row => row.id ? [parseTrip({ ...row, id: row.id, version: row.trip_version })] : []);
  return { version: first.catalog_version, thirdAnglerCents: first.third_angler_cents, offerings };
}

const normalized = (value: string) => value.normalize('NFKC').trim().replace(/\s+/g,' ');
const lakeKey = (name: string) => name.toLocaleLowerCase('en-US');
const lakeSlug = (name: string) => lakeKey(name).replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
export const eastTexasLakes: readonly TripLake[] = RECOMMENDATION_LAKES.map(name => ({
  name, id: ({ 'Cedar Creek Reservoir': 'cedar-creek', 'Purtis Creek State Park Lake': 'purtis-creek' } as Record<string, string>)[name] ?? lakeSlug(name),
}));

export function tripId(id: string): string {
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(id)) throw new RangeError('Choose a valid trip reference.');
  return id;
}
export const blankTrip = (id: string, kind: TripOffering['kind']): TripOffering => ({
  id, kind, state: 'draft', version: 0, name: '', description: '', lakes: [], halfDay: null, fullDay: null,
  appointment: null, meetingArea: '', seasonMode: kind === 'fishing' ? 'unset' : 'year-round', seasons: [], photo: null,
});

function money(raw: string, minimum = 0) {
  if (!raw.trim()) return null;
  const cents = usdCents(raw.trim());
  if (cents < minimum) throw new RangeError('Each offered price must cover the $75 deposit.');
  return cents;
}
function thirdAnglerEdit(raw: string): number {
  const amount = money(raw);
  if (amount === null) throw new RangeError('Enter the shared third-angler price.');
  return amount;
}
export const tripLakeOptions = (trip: TripOffering) => [...eastTexasLakes, ...trip.lakes.filter(lake => !eastTexasLakes.some(item => item.id === lake.id))];
export async function tripDetailsEdit(trip: TripOffering, fields: Record<string, string>, photo: TripDetails['photo']): Promise<TripDetails> {
  const text = (key: string, max: number) => {
    const value = (fields[key] ?? '').trim();
    if (value.length > max) throw new RangeError(`Use no more than ${max} characters for ${key}.`);
    return value;
  };
  const options = tripLakeOptions(trip);
  const lakes = options.filter((lake,index) => fields['lake-' + index] === lake.id);
  for (const [key,value] of Object.entries(fields)) {
    if (key.startsWith('lake-') && options[Number(key.slice(5))]?.id !== value) throw new RangeError('Choose lakes from the displayed list.');
  }
  const custom = normalized(text('newLake',100));
  if (custom) {
    const existing = options.find(lake => lakeKey(lake.name) === lakeKey(custom));
    const lake = existing ?? { id: 'custom-' + (await hashToken(lakeKey(custom))).slice(0,32), name: custom };
    if (!lakes.some(item => item.id === lake.id)) lakes.push(lake);
  }
  const selectedLakes = lakes.map(lake => {
    const current = trip.lakes.find(item => item.id === lake.id);
    return current ?? (trip.seasons.some(season => season.lake === lake.id) ? { ...lake, seasonReview:true as const } : lake);
  });
  return {
    name: text('name',100), description: text('description',2000),
    lakes: trip.kind === 'fishing' ? selectedLakes : [],
    halfDay: trip.kind === 'fishing' ? money(fields.halfDay ?? '',DEPOSIT_CENTS) : null,
    fullDay: trip.kind === 'fishing' ? money(fields.fullDay ?? '',DEPOSIT_CENTS) : null,
    appointment: trip.kind === 'electronics' ? money(fields.appointment ?? '',DEPOSIT_CENTS) : null,
    meetingArea: trip.kind === 'electronics' ? text('meetingArea',200) : '',
    seasonMode: trip.seasonMode, seasons: trip.seasons, photo,
  };
}

export function tripSeasonEdit(trip: TripOffering, fields: Record<string, string>): TripDetails {
  if (trip.kind !== 'fishing') throw new RangeError('Season settings apply to fishing trips.');
  if (fields.action === 'season-mode') {
    const mode = fields.seasonMode;
    if (mode !== 'year-round' && mode !== 'seasonal') throw new RangeError('Choose year-round or seasonal.');
    return { ...trip, seasonMode: mode };
  }
  if (!trip.lakes.some(lake => lake.id === fields.lake)) throw new RangeError('Select a lake included in this trip.');
  const season: TripSeason = {
    lake: fields.lake!, startsOn: fields.startsOn ?? '', endsOn: fields.endsOn ?? '',
    approach: (fields.approach ?? '').trim(), equipment: (fields.equipment ?? '').trim(), open: fields.open === '1',
  };
  if ((season.startsOn || season.endsOn || season.open) && (!isCalendarDate(season.startsOn) || !isCalendarDate(season.endsOn)
      || season.startsOn > season.endsOn)) throw new RangeError('Set valid first and last dates in order.');
  if (season.approach.length > 2000 || season.equipment.length > 2000 || season.open && (!season.approach || !season.equipment)) {
    throw new RangeError('An open season requires an approach and equipment, each up to 2,000 characters.');
  }
  const lakes = trip.lakes.map(lake => lake.id === season.lake ? { id: lake.id, name: lake.name } : lake);
  return { ...trip, lakes, seasons: [...trip.seasons.filter(item => item.lake !== season.lake),season] };
}

export function verifyPublishedTrip(kind: TripOffering['kind'], details: TripDetails, extra: number) {
  if (!details.name || !details.description) throw new RangeError('Publishing requires a trip name and description.');
  if (kind === 'fishing' ? !details.lakes.length || details.halfDay === null && details.fullDay === null : !details.meetingArea || details.appointment === null) {
    throw new RangeError(kind === 'fishing' ? 'Publishing requires at least one lake and one offered length with a price.' : 'Publishing requires a meeting area and an appointment price.');
  }
  if (!details.photo?.permission || !details.photo.alt) throw new RangeError('Publishing requires a photo, description and permission.');
  verifyThirdAngler(details, extra);
}
function verifyThirdAngler(details: TripDetails, extra: number) {
  if ([details.halfDay,details.fullDay].some(price => price !== null && !Number.isSafeInteger(price + extra))) throw new RangeError('The price including a third angler is too large.');
}

export type TripEdit = {
  operation: string; version: number; catalogVersion: number; action: string; data: TripDetails; state: TripOffering['state'];
};
export function tripEditVersion(fields: Record<string, string>) {
  if (!/^[a-f0-9-]{36}$/.test(fields.operation ?? '') || !/^\d{1,9}$/.test(fields.version ?? '') ||
      !/^[1-9]\d{0,8}$/.test(fields.catalogVersion ?? '')) throw new RangeError('Reload the trip form before making changes.');
  return { operation: fields.operation!, version: Number(fields.version), catalogVersion: Number(fields.catalogVersion) };
}

export async function saveTrip(
  db: AtomicDatabase, actor: StaffActor, trip: TripOffering, edit: TripEdit, now: number,
): Promise<'saved' | 'stale' | 'conflict'> {
  const key = 'trip:' + edit.operation;
  const asset = edit.data.photo?.kind === 'asset' ? edit.data.photo.key : null;
  const currentDetails: TripDetails = {
    name: edit.data.name, description: edit.data.description, lakes: edit.data.lakes,
    halfDay: edit.data.halfDay, fullDay: edit.data.fullDay, appointment: edit.data.appointment, meetingArea: edit.data.meetingArea,
    seasonMode: edit.data.seasonMode, seasons: edit.data.seasons, photo: edit.data.photo,
  };
  const details = JSON.stringify(currentDetails);
  const revisionDetails = JSON.stringify({ ...currentDetails, seasons:edit.data.seasons.filter(season =>
    JSON.stringify(season) !== JSON.stringify(trip.seasons.find(previous => previous.lake === season.lake))) });
  const fingerprint = await hashToken(JSON.stringify({ actor: actor.id, trip: trip.id, action: edit.action, version: edit.version,
    catalogVersion: edit.catalogVersion, state: edit.state, details }));
  const receipt = () => db.prepare('SELECT actor_id,detail_json FROM audit_entries WHERE operation_key=?').bind(key).first<{actor_id:string; detail_json:string}>();
  const prior = await receipt();
  if (prior) return prior.actor_id === actor.id && JSON.parse(prior.detail_json).fingerprint === fingerprint ? 'saved' : 'conflict';
  const nonce = crypto.randomUUID();
  const seasonEdit = edit.action === 'season-mode' || edit.action === 'season-lake';
  const capacity = new Capacity(db);
  const costs = CONTENT_COSTS.map(cost => cost.budgetId === 'intake-storage' ? { ...cost, units: cost.units + 3 * new TextEncoder().encode(details).byteLength } : cost);
  try {
    await db.batch([
      db.prepare(`INSERT INTO audit_entries(id,actor_id,actor_kind,action,operation_key,detail_json,created_at)
        VALUES(CASE WHEN ${currentStaffSql}
          AND (?=0 OR EXISTS(SELECT 1 FROM administrators WHERE id=? AND role='tyson' AND enabled=1))
          AND EXISTS(SELECT 1 FROM trip_catalog WHERE singleton=1 AND version=?)
          AND COALESCE((SELECT version FROM trip_offerings WHERE id=? AND state<>'removed'),0)=?
          AND (?<>0 OR (SELECT count(*) FROM trip_offerings WHERE state<>'removed')<? AND NOT EXISTS(SELECT 1 FROM trip_offerings WHERE id=?))
          THEN ? ELSE NULL END,?,'administrator',?,?,?,?)`)
        .bind(...staffBindings(actor,now),seasonEdit ? 1 : 0,actor.id,edit.catalogVersion,trip.id,edit.version,edit.version,tripLimit,trip.id,
          nonce,actor.id,'trip.'+edit.action,key,JSON.stringify({ fingerprint, tripId: trip.id, version: edit.version+1 }),now),
      ...capacity.reserveStatements(key,'existing-work',costs,now,now+DAY),
      db.prepare(`INSERT INTO trip_offerings(id,kind,state,version,details_json,asset_id,updated_by,updated_at) VALUES(?,?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET state=excluded.state,version=excluded.version,details_json=excluded.details_json,
          asset_id=excluded.asset_id,updated_by=excluded.updated_by,updated_at=excluded.updated_at`)
        .bind(trip.id,trip.kind,edit.state,edit.version+1,details,asset,actor.id,now),
      db.prepare(`INSERT INTO trip_offering_revisions
        SELECT id,version,state,?,asset_id,updated_by,updated_at FROM trip_offerings WHERE id=?`).bind(revisionDetails,trip.id),
      db.prepare('UPDATE trip_catalog SET version=version+1 WHERE singleton=1').bind(),
      ...(asset ? [db.prepare("UPDATE testimonial_uploads SET state='linked',updated_at=?,trip_draft_json=NULL WHERE asset_id=? AND actor_id=? AND content_id=? AND state='stored'").bind(now,asset,actor.id,trip.id)] : []),
      ...costs.map(cost => capacity.finishStatement(key,cost.budgetId,'settled')),
    ]);
    return 'saved';
  } catch (error) {
    const winner = await receipt();
    if (winner) return winner.actor_id === actor.id && JSON.parse(winner.detail_json).fingerprint === fingerprint ? 'saved' : 'conflict';
    const [current,catalog] = await Promise.all([readTrip(db,trip.id),readTripCatalog(db)]);
    if ((current?.version ?? 0) !== edit.version || catalog.version !== edit.catalogVersion || current?.state === 'removed') return 'stale';
    throw error;
  }
}

export async function saveThirdAngler(db: AtomicDatabase, actor: StaffActor, catalog: TripCatalog, fields: Record<string, string>, now: number) {
  const edit = tripEditVersion(fields);
  const amount = thirdAnglerEdit(fields.thirdAngler ?? '');
  for (const trip of catalog.offerings) verifyThirdAngler(trip,amount);
  const key = 'trip-third-angler:' + edit.operation;
  const detail = JSON.stringify({ version: edit.catalogVersion, amount });
  const receipt = () => db.prepare('SELECT actor_id,detail_json FROM audit_entries WHERE operation_key=?').bind(key).first<{actor_id:string;detail_json:string}>();
  const prior = await receipt();
  if (prior) return prior.actor_id === actor.id && prior.detail_json === detail;
  const capacity = new Capacity(db);
  try {
    await db.batch([
      db.prepare(`INSERT INTO audit_entries(id,actor_id,actor_kind,action,operation_key,detail_json,created_at)
        VALUES(CASE WHEN ${currentStaffSql} AND EXISTS(SELECT 1 FROM trip_catalog WHERE singleton=1 AND version=?)
          THEN ? ELSE NULL END,?,'administrator','trip.third-angler',?,?,?)`)
        .bind(...staffBindings(actor,now),edit.catalogVersion,crypto.randomUUID(),actor.id,key,detail,now),
      ...capacity.reserveStatements(key,'existing-work',CONTENT_COSTS,now,now+DAY),
      db.prepare('UPDATE trip_catalog SET third_angler_cents=?,version=version+1 WHERE singleton=1').bind(amount),
      ...CONTENT_COSTS.map(cost => capacity.finishStatement(key,cost.budgetId,'settled')),
    ]);
    return true;
  } catch (error) {
    const winner = await receipt();
    if (winner) return winner.actor_id === actor.id && winner.detail_json === detail;
    const latest = await db.prepare('SELECT version FROM trip_catalog WHERE singleton=1').first<{version:number}>();
    if (latest && latest.version !== edit.catalogVersion) return false;
    throw error;
  }
}
