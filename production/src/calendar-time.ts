/** Calendar input is a wall-clock time in Chicago, never the browser's zone.
 * Enumerating both actual offsets makes gaps/folds explicit without guessing. */
export const CALENDAR_ZONE = 'America/Chicago';
const parts = new Intl.DateTimeFormat('en-CA', { timeZone: CALENDAR_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export function chicagoInput(time: number): string {
  const p = Object.fromEntries(parts.formatToParts(time).map(part => [part.type, part.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
export const chicagoDay = (time: number) => chicagoInput(time).slice(0, 10);
export function calendarDate(raw: string): number {
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(raw)) throw new RangeError('Use a valid calendar date between 2000 and 2099.');
  const time = Date.parse(raw + 'T00:00:00Z');
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== raw) throw new RangeError('Use a valid calendar date.');
  return time;
}
export function chicagoTime(raw: string, offset = ''): number {
  if (!/^20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(raw)) throw new RangeError('Enter an actual start and end, in America/Chicago.');
  calendarDate(raw.slice(0, 10));
  if (!['', '-05:00', '-06:00'].includes(offset)) throw new RangeError('Review the Chicago UTC offset.');
  const candidates = ['-05:00', '-06:00'].map(value => ({ value, time: Date.parse(raw + value) })).filter(candidate => Number.isFinite(candidate.time) && chicagoInput(candidate.time) === raw);
  if (!candidates.length) throw new RangeError('That Chicago time does not exist during the daylight-saving change. Choose another time.');
  if (candidates.length > 1 && !offset) throw new RangeError('That Chicago time occurs twice. Choose CDT (UTC−05:00) or CST (UTC−06:00) and review both times.');
  const selected = candidates.find(candidate => !offset || candidate.value === offset);
  if (!selected) throw new RangeError('The selected UTC offset does not apply to that Chicago time. Review the time and offset.');
  return selected.time;
}
export function chicagoOffset(time: number): string { return Math.round((Date.parse(chicagoInput(time) + 'Z') - time) / 3600000) === -5 ? '-05:00' : '-06:00'; }
export function calendarInterval(start: number, end: number): void {
  if (![start, end].every(value => Number.isSafeInteger(value) && value >= 0 && value <= 253402300799999) || end <= start) throw new RangeError('End must be later than start. Enter the actual times; package names do not set hours.');
}
export const calendarDisplay = (time: number) => new Intl.DateTimeFormat('en-US', { timeZone: CALENDAR_ZONE, dateStyle: 'medium', timeStyle: 'long' }).format(time);
