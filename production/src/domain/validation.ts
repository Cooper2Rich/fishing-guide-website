import { isCalendarDate, serviceErrors } from './services.ts';
import type { FieldErrors, FishingSelection, ServiceContext, ServiceSelection } from './services.ts';

type Fields = Readonly<Record<string, unknown>>;
export type Contact = Readonly<{ name: string; email: string; phone: string; notes: string }>;
export type BookingInput = Readonly<{
  contact: Contact; selection: ServiceSelection; preferredDate: string;
  equipment: 'provided' | 'personal' | 'not-applicable'; equipmentNotes: string;
  appointmentNotes: string;
}>;
export type RecommendationInput = Readonly<{ kind: 'recommendation'; contact: Contact; water: string; otherWater: string }>;
export type Validation<T> = Readonly<{
  inputs: Readonly<Record<string, string>>; errors: FieldErrors;
}> & (Readonly<{ ok: true; value: T }> | Readonly<{ ok: false }>);

// Source: content.properties recommendation.lakes; no access outside Texas is promised.
export const RECOMMENDATION_LAKES: readonly string[] = Object.freeze([
  'B.A. Steinhagen Lake', 'Bob Sandlin Lake', 'Brandy Branch Reservoir', 'Caddo Lake',
  'Cedar Creek Reservoir', 'Cypress Springs Lake', 'Gilmer Lake', 'Gladewater City Lake',
  'Hawkins Lake', 'Holbrook Lake', 'Houston County Lake', 'Jim Chapman Lake (Cooper Lake)',
  'Lake Athens', 'Lake Conroe', 'Lake Fork', 'Lake Jacksonville', 'Lake Livingston',
  'Lake Nacogdoches', 'Lake Naconiche', "Lake O' the Pines", 'Lake Palestine', 'Lake Tawakoni',
  'Lake Tyler', 'Lake Tyler East', 'Lone Star Lake', 'Kurth Lake', 'Martin Creek Lake',
  'Monticello Lake', 'Murvaul Lake', 'Pinkston Lake', 'Purtis Creek State Park Lake',
  'Quitman Lake', 'Raven Lake', 'Richland-Chambers Reservoir', 'Sam Rayburn Reservoir',
  'Striker Lake', 'Timpson Lake', 'Toledo Bend Reservoir', 'Welsh Lake', 'Winnsboro Lake', 'Wright Patman Lake',
]);

function text(fields: Fields, key: string, inputs: Record<string, string>, errors: Record<string, string>, maximum: number): string {
  const raw = fields[key] ?? '';
  if (typeof raw !== 'string') errors[key] = 'Enter one text value.';
  const value = typeof raw === 'string' ? raw.replace(/\r\n?/g, '\n').trim() : '';
  inputs[key] = value;
  if (typeof raw === 'string' && raw.length > maximum) errors[key] = `Use ${maximum.toLocaleString('en-US')} characters or fewer.`;
  return value;
}

/** Accept conventional US formatting or +country-code numbers; store a +digits callback. */
export function normalizePhone(value: string): string | undefined {
  if (value.length > 40 || !/^[+()\d .-]+$/.test(value) || !/^\+?[^+]+$/.test(value)) return undefined;
  const digits = value.replace(/\D/g, '');
  if (!value.startsWith('+')) {
    const us = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
    return /^[2-9]\d{2}[2-9]\d{6}$/.test(us) ? `+1${us}` : undefined;
  }
  if (!/^[1-9]\d{7,14}$/.test(digits)) return undefined;
  if (digits.startsWith('1') && !/^1[2-9]\d{2}[2-9]\d{6}$/.test(digits)) return undefined;
  return `+${digits}`;
}

function contact(fields: Fields, inputs: Record<string, string>, errors: Record<string, string>, requiredPhone: boolean): Contact {
  const name = text(fields, 'name', inputs, errors, 100);
  const email = text(fields, 'email', inputs, errors, 254);
  const phone = text(fields, 'phone', inputs, errors, 40);
  const notes = text(fields, 'notes', inputs, errors, 2000);
  if (!name) errors.name = 'Enter your name.';
  if (!email || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) errors.email = 'Enter a usable email address.';
  if (email.includes('@')) inputs.email = email.slice(0, email.lastIndexOf('@') + 1) + email.slice(email.lastIndexOf('@') + 1).toLowerCase();
  const normalizedPhone = normalizePhone(phone);
  if ((requiredPhone || phone) && !normalizedPhone) errors.phone = 'Enter a usable US phone number or an international number beginning with +.';
  if (normalizedPhone) inputs.phone = normalizedPhone;
  return Object.freeze({ name, email: inputs.email ?? email, phone: normalizedPhone ?? phone, notes });
}

function result<T>(inputs: Record<string, string>, errors: Record<string, string>, value: T): Validation<T> {
  const common = { inputs: Object.freeze(inputs), errors: Object.freeze(errors) };
  return Object.keys(errors).length ? { ...common, ok: false } : { ...common, ok: true, value: Object.freeze(value) };
}

/** today must be the caller's current America/Chicago calendar date, not a UTC slice. */
export function validateBooking(fields: Fields, context: ServiceContext & { today: string }): Validation<BookingInput> {
  if (!isCalendarDate(context.today)) throw new RangeError('Supply the current America/Chicago calendar date.');
  const inputs: Record<string, string> = {};
  const errors: Record<string, string> = {};
  const details = contact(fields, inputs, errors, true);
  const kind = text(fields, 'kind', inputs, errors, 30) || 'fishing';
  inputs.kind = kind;
  const preferredDate = text(fields, 'date', inputs, errors, 10);
  if (!isCalendarDate(preferredDate)) errors.date = 'Enter a valid calendar date.';
  else if (preferredDate < context.today) errors.date = 'Choose today or a future date.';
  const equipmentNotes = text(fields, 'equipmentNotes', inputs, errors, 2000);
  const appointmentNotes = text(fields, 'appointmentNotes', inputs, errors, 2000);
  let equipment: BookingInput['equipment'] = 'not-applicable';
  let selection: ServiceSelection;
  if (kind === 'electronics') {
    selection = Object.freeze({ kind: 'electronics', location: 'athens-area' });
    // Appointment details are notes, with no mandatory lake/duration/party fields.
    for (const key of ['species', 'lake', 'duration', 'partySize', 'equipment']) {
      if (text(fields, key, inputs, errors, 100)) errors[key] = 'This fishing field does not apply to electronics.';
    }
  } else {
    if (kind !== 'fishing') errors.kind = 'Choose fishing or electronics.';
    const species = text(fields, 'species', inputs, errors, 30) || 'bass';
    inputs.species = species;
    const duration = text(fields, 'duration', inputs, errors, 30);
    const lake = text(fields, 'lake', inputs, errors, 100);
    const party = text(fields, 'partySize', inputs, errors, 10);
    const gear = text(fields, 'equipment', inputs, errors, 30) || 'provided';
    inputs.equipment = gear;
    if (gear !== 'provided' && gear !== 'personal') errors.equipment = 'Choose provided gear or request personal equipment.';
    equipment = gear === 'personal' ? 'personal' : 'provided';
    selection = Object.freeze({ kind: 'fishing', species, duration, lake, partySize: /^[1-3]$/.test(party) ? Number(party) : 0 }) as FishingSelection;
  }
  Object.assign(errors, serviceErrors(selection, { date: preferredDate, today: context.today, seasonalWindows: context.seasonalWindows ?? [], requestOnly: context.requestOnly === true }));
  return result(inputs, errors, { contact: details, selection, preferredDate, equipment,
    equipmentNotes: equipment === 'personal' ? equipmentNotes : '', appointmentNotes });
}

export function validateRecommendation(fields: Fields): Validation<RecommendationInput> {
  const inputs: Record<string, string> = {};
  const errors: Record<string, string> = {};
  const details = contact(fields, inputs, errors, false);
  const water = text(fields, 'water', inputs, errors, 100);
  const otherWater = text(fields, 'otherWater', inputs, errors, 120);
  if (!RECOMMENDATION_LAKES.includes(water) && water !== 'other') errors.water = 'Choose an East Texas lake or Other East Texas lake.';
  if (water === 'other' && !otherWater) errors.otherWater = 'Enter the lake name and nearby town.';
  for (const key of ['kind', 'species', 'lake', 'duration', 'partySize', 'date', 'price', 'deposit', 'package', 'equipment', 'estimate']) {
    if (text(fields, key, inputs, errors, 100)) errors[key] = 'A recommendation requires feasibility review before a trip request or quote.';
  }
  return result(inputs, errors, { kind: 'recommendation', contact: details, water, otherWater });
}
