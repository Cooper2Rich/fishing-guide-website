import type { TripCatalog, TripOffering } from './trip-offerings.ts';

/** Historic P-007 matrix. Durations are package labels, never inferred hours. */
export type Species = 'bass' | 'crappie' | 'white-bass-hybrids';
export type Lake = 'lake-athens' | 'purtis-creek' | 'cedar-creek';
export type FishingSelection = Readonly<{
  kind: 'fishing'; species: string; lake: string; tripName?: string; lakeName?: string;
  duration: 'half-day' | 'full-day'; partySize: 1 | 2 | 3;
}>;
export type ElectronicsSelection = Readonly<{ kind: 'electronics'; location: 'athens-area'; tripId?: string; tripName?: string; meetingArea?: string }>;
export type ServiceSelection = FishingSelection | ElectronicsSelection;
export type FieldErrors = Readonly<Record<string, string>>;
export type SeasonalWindow = Readonly<{
  species: Exclude<Species, 'bass'>; lake: Lake;
  startsOn: string; endsOn: string; approach: string; equipment: string;
}>;
export type ServiceContext = Readonly<{ date?: string; today?: string; seasonalWindows?: readonly SeasonalWindow[]; requestOnly?: boolean; catalog?: TripCatalog }>;

export const selectedTripId = (selection: ServiceSelection) => selection.kind === 'fishing' ? selection.species : selection.tripId || 'electronics';
export const selectedTrip = (selection: ServiceSelection, catalog: TripCatalog) =>
  catalog.offerings.find(trip => trip.id === selectedTripId(selection) && trip.kind === selection.kind && trip.state === 'published');

function catalogErrors(selection: ServiceSelection, context: ServiceContext, trip: TripOffering | undefined): FieldErrors {
  if (!trip) return { [selection.kind === 'electronics' ? 'tripId' : 'species']: 'This trip is no longer offered. Choose a current trip or call Tyson.' };
  if (selection.kind === 'electronics') return selection.location === 'athens-area' ? {} : { location: 'Choose a current appointment.' };
  const errors: Record<string, string> = {};
  if (!(selection.duration === 'half-day' && trip.halfDay !== null || selection.duration === 'full-day' && trip.fullDay !== null)) errors.duration = 'Choose a length offered for this trip.';
  if (![1, 2, 3].includes(selection.partySize)) errors.partySize = 'Choose 1 to 3 anglers.';
  if (selection.lake !== 'discussion' && !trip.lakes.some(lake => lake.id === selection.lake)) errors.lake = 'This trip is not offered on this lake. Choose one of its lakes or Discussion / no preference.';
  if (!context.requestOnly && trip.seasonMode !== 'year-round' && !trip.seasons.some(window =>
    trip.seasonMode === 'seasonal' && window.open && (selection.lake === 'discussion' || selection.lake === window.lake)
    && trip.lakes.some(lake => lake.id === window.lake) && Boolean(window.approach.trim() && window.equipment.trim())
    && isCalendarDate(window.startsOn) && isCalendarDate(window.endsOn) && Boolean(context.date)
    && window.startsOn <= context.date! && context.date! <= window.endsOn
    && (!context.today || context.today <= window.endsOn))) {
    errors.species = 'Tyson must set an eligible season for this lake before a booking can be confirmed. You may call or send an unconfirmed request.';
  }
  return errors;
}

export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return year >= 1 && month >= 1 && month <= 12 && day >= 1 && day <= (days[month - 1] ?? 0);
}

function compatible(species: Species, lake: Lake): boolean {
  return species === 'bass' || (species === 'crappie' && lake !== 'purtis-creek')
    || (species === 'white-bass-hybrids' && lake === 'cedar-creek');
}

/** Also validates runtime values: TypeScript types are not a server trust boundary. */
export function serviceErrors(selection: ServiceSelection, context: ServiceContext = {}): FieldErrors {
  if (context.catalog) return catalogErrors(selection, context, selectedTrip(selection, context.catalog));
  const errors: Record<string, string> = {};
  if (selection.kind === 'electronics') {
    if (selection.location !== 'athens-area') errors.location = 'Electronics appointments require an Athens-area meeting arrangement.';
    // Reject injected fishing fields rather than silently pricing them as an appointment.
    for (const key of ['species', 'lake', 'duration', 'partySize']) {
      if (key in selection) errors[key] = 'This fishing field does not apply to electronics.';
    }
    return errors;
  }
  if (selection.kind !== 'fishing') return { kind: 'Choose fishing or electronics.' };
  if (!['bass', 'crappie', 'white-bass-hybrids'].includes(selection.species)) errors.species = 'Choose an offered experience.';
  if (!['half-day', 'full-day'].includes(selection.duration)) errors.duration = 'Choose half day or full day.';
  if (![1, 2, 3].includes(selection.partySize)) errors.partySize = 'Choose 1 to 3 anglers.';
  if (!['lake-athens', 'purtis-creek', 'cedar-creek', 'discussion'].includes(selection.lake)) {
    errors.lake = 'Choose an offered lake or discussion/no preference. Other waters require a recommendation and feasibility review first.';
  }
  if (Object.keys(errors).length) return errors;
  if (selection.species === 'white-bass-hybrids' && selection.duration !== 'half-day') errors.duration = 'White Bass / Hybrids is half day only.';
  if (selection.lake !== 'discussion' && !compatible(selection.species as Species, selection.lake as Lake)) errors.lake = 'This experience is not offered on this lake.';
  if (selection.species !== 'bass' && !errors.lake && !errors.duration && !context.requestOnly) {
    const date = context.date;
    const ready = date !== undefined && isCalendarDate(date)
      && context.seasonalWindows?.some(window => window.species === selection.species
        && ['lake-athens', 'purtis-creek', 'cedar-creek'].includes(window.lake)
        && compatible(window.species, window.lake)
        && (selection.lake === 'discussion' || selection.lake === window.lake)
        && isCalendarDate(window.startsOn) && isCalendarDate(window.endsOn)
        && window.startsOn <= window.endsOn && (!context.today || window.endsOn >= context.today) && window.startsOn <= date && date <= window.endsOn
        && typeof window.approach === 'string' && window.approach.trim().length > 0 && window.approach.length <= 2000
        && typeof window.equipment === 'string' && window.equipment.trim().length > 0 && window.equipment.length <= 2000);
    if (!ready) errors.species = 'Approval requires Tyson to configure dates, approach and equipment for this lake. You may call or send an unconfirmed request.';
  }
  return errors;
}
