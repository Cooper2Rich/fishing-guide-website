import { isCalendarDate, selectedTrip, serviceErrors } from './services.ts';
import type { ServiceContext, ServiceSelection } from './services.ts';
import type { TripSeason } from './trip-offerings.ts';
import { openTripSeasons } from './trip-offerings.ts';

export const DEPOSIT_CENTS = 7500;
export type RateKey = 'bassHalf' | 'bassFull' | 'crappieHalf' | 'crappieFull' | 'hybridsHalf' | 'electronics';
export type Rates = Readonly<{ base: Readonly<Record<RateKey, number>>; extraOne: number; extraTwo: number }>;
export type PriceVersion = Readonly<{ id: string; currency: 'USD'; rates: Rates }>;
const RATE_KEYS: readonly RateKey[] = ['bassHalf', 'bassFull', 'crappieHalf', 'crappieFull', 'hybridsHalf', 'electronics'];

/** Copy before freezing so callers retain ownership of their input objects. */
function immutable<T>(value: T): T {
  const copy = structuredClone(value);
  function freeze(item: unknown): void {
    if (item && typeof item === 'object') {
      for (const child of Object.values(item)) freeze(child);
      Object.freeze(item);
    }
  }
  freeze(copy);
  return copy;
}

function cents(value: number, minimum = 0): void {
  if (!Number.isSafeInteger(value) || value < minimum) throw new RangeError('Rates must be safe integer USD cents and cover the $75 deposit.');
}

export function createPriceVersion(id: string, rates: Rates): PriceVersion {
  if (!id.trim() || id.length > 100) throw new RangeError('A bounded price version identifier is required.');
  cents(rates.extraOne);
  cents(rates.extraTwo);
  for (const key of RATE_KEYS) {
    cents(rates.base[key], DEPOSIT_CENTS);
    if (key !== 'electronics') {
      cents(rates.base[key] + rates.extraOne, DEPOSIT_CENTS);
      cents(rates.base[key] + rates.extraTwo, DEPOSIT_CENTS);
    }
  }
  return immutable({ id, currency: 'USD', rates: {
    base: Object.fromEntries(RATE_KEYS.map(key => [key, rates.base[key]])) as Record<RateKey, number>,
    extraOne: rates.extraOne, extraTwo: rates.extraTwo,
  } });
}

export const INITIAL_PRICES = createPriceVersion('initial-2026-10-18', {
  base: { bassHalf: 30000, bassFull: 65000, crappieHalf: 30000, crappieFull: 65000, hybridsHalf: 30000, electronics: 20000 },
  extraOne: 7500, extraTwo: 20000,
});

export type QuoteBreakdown = Readonly<{
  currency: 'USD'; priceVersion: PriceVersion; selection: ServiceSelection;
  baseRateKey: RateKey | 'halfDay' | 'fullDay' | 'appointment'; baseCents: number; additionalAnglers: number;
  surchargeCents: number; totalCents: number; depositCents: 7500; balanceCents: number;
  tripOffering?: { id: string; version: number; catalogVersion: number; seasonMode: string; season: TripSeason | null; seasons?: readonly TripSeason[]; thirdAnglerCents: number };
}>;
export type RequestQuote = Readonly<{ stage: 'request'; requestId: string; revision: number; preferredDate: string; breakdown: QuoteBreakdown }>;
export type ApprovalQuote = Readonly<{
  stage: 'approval'; revision: number; approvedDate: string;
  originalRequest: RequestQuote; breakdown: QuoteBreakdown;
}>;

export function calculateQuote(selection: ServiceSelection, prices: PriceVersion, context: ServiceContext = {}): QuoteBreakdown {
  if (Object.keys(serviceErrors(selection, context)).length) throw new RangeError('Choose an eligible, ready service before quoting.');
  if (prices.currency !== 'USD') throw new RangeError('Only USD rates are supported.');
  const priceVersion = createPriceVersion(prices.id, prices.rates);
  if (context.catalog) {
    const trip = selectedTrip(selection, context.catalog);
    if (!trip) throw new RangeError('This trip is no longer offered.');
    const key = selection.kind === 'electronics' ? 'appointment' : selection.duration === 'half-day' ? 'halfDay' : 'fullDay';
    const baseCents = trip[key];
    if (baseCents === null) throw new RangeError('Choose a currently offered trip length.');
    const additionalAnglers = selection.kind === 'fishing' ? Math.max(0,selection.partySize-2) : 0;
    const surchargeCents = additionalAnglers * context.catalog.thirdAnglerCents;
    const totalCents = baseCents + surchargeCents;
    cents(totalCents, DEPOSIT_CENTS);
    const windows = selection.kind === 'fishing' && trip.seasonMode === 'seasonal'
      ? openTripSeasons(trip).filter(window => (selection.lake === 'discussion' || window.lake === selection.lake) &&
          context.date && window.startsOn <= context.date && context.date <= window.endsOn) : [];
    const discussion = selection.kind === 'fishing' && selection.lake === 'discussion';
    const named: ServiceSelection = selection.kind === 'fishing'
      ? { ...selection, tripName: trip.name, ...(selection.lake === 'discussion' ? {} : { lakeName: trip.lakes.find(lake => lake.id === selection.lake)!.name }) }
      : { ...selection, tripId: trip.id, tripName: trip.name, meetingArea: trip.meetingArea };
    return immutable({ currency: 'USD', priceVersion, selection: named, baseRateKey: key, baseCents, additionalAnglers, surchargeCents, totalCents,
      depositCents: DEPOSIT_CENTS, balanceCents: totalCents - DEPOSIT_CENTS,
      tripOffering: { id: trip.id, version: trip.version, catalogVersion: context.catalog.version, seasonMode: trip.seasonMode,
        season: discussion ? null : windows[0] ?? null, ...(discussion && windows.length ? { seasons:windows } : {}),
        thirdAnglerCents: context.catalog.thirdAnglerCents } });
  }
  let key: RateKey = 'electronics';
  let additionalAnglers = 0;
  if (selection.kind === 'fishing') {
    key = selection.species === 'white-bass-hybrids' ? 'hybridsHalf'
      : selection.species === 'crappie' ? (selection.duration === 'half-day' ? 'crappieHalf' : 'crappieFull')
        : selection.duration === 'half-day' ? 'bassHalf' : 'bassFull';
    additionalAnglers = Math.max(0, selection.partySize - 2);
  }
  const baseCents = priceVersion.rates.base[key];
  const surchargeCents = additionalAnglers === 1 ? priceVersion.rates.extraOne : 0;
  const totalCents = baseCents + surchargeCents;
  cents(totalCents, DEPOSIT_CENTS);
  return immutable({ currency: 'USD', priceVersion, selection, baseRateKey: key, baseCents, additionalAnglers,
    surchargeCents, totalCents, depositCents: DEPOSIT_CENTS, balanceCents: totalCents - DEPOSIT_CENTS });
}

function revisionNumber(revision: number): void {
  if (!Number.isSafeInteger(revision) || revision < 1) throw new RangeError('Quote revision must be a positive safe integer.');
}

/** A stale display returns a revised breakdown for review, never an accepted snapshot. */
export function createRequestQuote(requestId: string, revision: number, selection: ServiceSelection,
  prices: PriceVersion, displayedPriceVersion: string, context: ServiceContext & { date: string }) {
  if (!requestId.trim() || requestId.length > 100) throw new RangeError('A bounded request reference is required.');
  revisionNumber(revision);
  assertQuoteDate(context.date);
  const breakdown = calculateQuote(selection, prices, context);
  if (displayedPriceVersion !== prices.id) return immutable({ ok: false as const, error: 'stale-rates' as const, revisedBreakdown: breakdown });
  const quote: RequestQuote = immutable({ stage: 'request', requestId, revision, preferredDate: context.date, breakdown });
  return { ok: true as const, quote };
}

function assertQuoteDate(date: string): void {
  if (!isCalendarDate(date)) throw new RangeError('A valid calendar date is required.');
}

/** Explicit revisions retain the request's original meaning and exact price table. */
export function createApprovalQuote(originalRequest: RequestQuote, revision: number, selection: ServiceSelection,
  prices: PriceVersion, context: ServiceContext & { date: string }): ApprovalQuote {
  revisionNumber(revision);
  assertQuoteDate(context.date);
  return immutable({ stage: 'approval', revision, approvedDate: context.date, originalRequest,
    breakdown: calculateQuote(selection, prices, { ...context, requestOnly: false }) });
}
