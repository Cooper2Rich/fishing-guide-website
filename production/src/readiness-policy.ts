import type { SeasonalWindow, ServiceContext } from './domain/services.ts';

/** Pure public service policy: no identity, database or provider imports. */
export const CLOSED_READINESS = 'unconfigured';
export const SEASONAL_SERVICES = [
  ['crappie-athens', 'Crappie · Lake Athens', 'crappie', 'lake-athens'],
  ['crappie-cedar', 'Crappie · Cedar Creek', 'crappie', 'cedar-creek'],
  ['hybrids-cedar', 'White Bass / Hybrids · Cedar Creek', 'white-bass-hybrids', 'cedar-creek'],
] as const;
export type ReadinessEntry = SeasonalWindow & Readonly<{ open: boolean }>;
export type Readiness = Readonly<{ id: string; entries: readonly ReadinessEntry[] }>;
export function chicagoDate(now: number): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  return ['year', 'month', 'day'].map(key => parts.find(p => p.type === key)?.value).join('-');
}
export function readinessContext(readiness: Readiness, today: string, date?: string): ServiceContext {
  return { today, ...(date === undefined ? {} : { date }), seasonalWindows: readiness.entries.filter(entry => entry.open && entry.endsOn >= today) };
}
