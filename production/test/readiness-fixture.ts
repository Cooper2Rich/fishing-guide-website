import { CLOSED_READINESS, SEASONAL_SERVICES } from '../src/readiness.ts';
export function seasonalDraft(version = CLOSED_READINESS, patch: Record<string, string> = {}): Record<string, string> {
  return { version, operation: crypto.randomUUID(), ...Object.fromEntries(SEASONAL_SERVICES.flatMap(([key]) => [
    [`${key}-open`, 'open'], [`${key}-startsOn`, '2026-11-01'], [`${key}-endsOn`, '2026-11-03'],
    [`${key}-approach`, 'Synthetic fixture approach'], [`${key}-equipment`, 'Synthetic fixture equipment'],
  ])), ...patch };
}
