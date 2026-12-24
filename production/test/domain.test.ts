import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isCalendarDate, serviceErrors } from '../src/domain/services.ts';
import type { FishingSelection, Lake, SeasonalWindow, ServiceSelection, Species } from '../src/domain/services.ts';
import { calculateQuote, createRequestQuote, INITIAL_PRICES } from '../src/domain/quotes.ts';
import type { RateKey } from '../src/domain/quotes.ts';
import { normalizePhone, validateBooking } from '../src/domain/validation.ts';

// Test-only readiness fixtures, not published season dates or actual service configuration.
const date = '2028-03-10';
const windows: readonly SeasonalWindow[] = [
  { species: 'crappie', lake: 'lake-athens', startsOn: date, endsOn: '2028-03-20', approach: 'Fixture approach', equipment: 'Fixture equipment' },
  { species: 'crappie', lake: 'cedar-creek', startsOn: date, endsOn: '2028-03-20', approach: 'Fixture approach', equipment: 'Fixture equipment' },
  { species: 'white-bass-hybrids', lake: 'cedar-creek', startsOn: date, endsOn: '2028-03-20', approach: 'Fixture approach', equipment: 'Fixture equipment' },
];
const context = { date, seasonalWindows: windows };
const validationContext = { today: date, seasonalWindows: windows };
const bass: FishingSelection = { kind: 'fishing', species: 'bass', lake: 'lake-athens', duration: 'half-day', partySize: 2 };
const fields = { name: ' Guest Name ', email: 'Guest@EXAMPLE.COM ', phone: '(903) 555-0123', date,
  duration: 'half-day', partySize: '2', lake: 'lake-athens' };

const validMatrix: readonly [Species, Lake, 'half-day' | 'full-day', RateKey, number][] = [
  ['bass', 'lake-athens', 'half-day', 'bassHalf', 30000],
  ['bass', 'lake-athens', 'full-day', 'bassFull', 65000],
  ['bass', 'purtis-creek', 'half-day', 'bassHalf', 30000],
  ['bass', 'purtis-creek', 'full-day', 'bassFull', 65000],
  ['bass', 'cedar-creek', 'half-day', 'bassHalf', 30000],
  ['bass', 'cedar-creek', 'full-day', 'bassFull', 65000],
  ['crappie', 'lake-athens', 'half-day', 'crappieHalf', 30000],
  ['crappie', 'lake-athens', 'full-day', 'crappieFull', 65000],
  ['crappie', 'cedar-creek', 'half-day', 'crappieHalf', 30000],
  ['crappie', 'cedar-creek', 'full-day', 'crappieFull', 65000],
  ['white-bass-hybrids', 'cedar-creek', 'half-day', 'hybridsHalf', 30000],
];

test('every approved fishing service/lake/duration and party tier validates and quotes exact cents', () => {
  for (const [species, lake, duration, key, baseCents] of validMatrix) {
    for (const [partySize, extra] of [[1, 0], [2, 0], [3, 7500]] as const) {
      const input = { ...fields, species, lake, duration, partySize: String(partySize) };
      const validated = validateBooking(input, validationContext);
      assert.ok(validated.ok, JSON.stringify({ input, errors: validated.errors }));
      const quote = calculateQuote(validated.value.selection, INITIAL_PRICES, context);
      assert.equal(quote.currency, 'USD');
      assert.equal(quote.baseRateKey, key);
      assert.equal(quote.baseCents, baseCents);
      assert.equal(quote.surchargeCents, extra);
      assert.equal(quote.totalCents, baseCents + extra);
      assert.equal(quote.balanceCents, baseCents + extra - 7500);
      assert.equal(quote.depositCents, 7500);
    }
  }
});

test('discussion/no preference remains compatible for every offered experience and duration', () => {
  for (const [species, , duration] of validMatrix) {
    const validated = validateBooking({ ...fields, species, duration, lake: 'discussion' }, validationContext);
    assert.ok(validated.ok);
    assert.equal(validated.value.selection.kind, 'fishing');
    assert.equal(validated.inputs.lake, 'discussion');
  }
  const closed = validateBooking({ ...fields, species: 'crappie', lake: 'discussion' }, { today: date });
  assert.ok(!closed.ok);
  assert.match(closed.errors.species ?? '', /Approval requires/);
});

test('server rejects every disallowed named lake/species/duration matrix entry', () => {
  for (const species of ['bass', 'crappie', 'white-bass-hybrids'] as const) {
    for (const lake of ['lake-athens', 'purtis-creek', 'cedar-creek'] as const) {
      for (const duration of ['half-day', 'full-day'] as const) {
        if (validMatrix.some(([s, l, d]) => s === species && l === lake && d === duration)) continue;
        const validated = validateBooking({ ...fields, species, lake, duration }, validationContext);
        assert.ok(!validated.ok, `${species}/${lake}/${duration}`);
        assert.throws(() => calculateQuote({ ...bass, species, lake, duration }, INITIAL_PRICES, context));
      }
    }
  }
});

test('malformed selections, other waters and all party bounds fail before pricing', () => {
  for (const [key, value] of [
    ['species', 'trout'], ['duration', 'electronics-setup'], ['duration', ''], ['lake', ''],
    ['lake', 'other-texas'], ['lake', 'Lake Fork'], ['lake', 'anywhere'],
    ['partySize', '0'], ['partySize', '4'], ['partySize', '5'], ['partySize', '-1'], ['partySize', '2.5'],
    ['partySize', '1e0'], ['partySize', '01'], ['partySize', 'NaN'], ['partySize', ''], ['kind', 'recommendation'],
  ]) {
    const validated = validateBooking({ ...fields, [key!]: value }, validationContext);
    assert.ok(!validated.ok, `${key}=${value}`);
    assert.ok(validated.errors[key!]);
  }
  for (const partySize of [0, 4, 5, NaN, Infinity, 1.5, '2']) {
    const selection = { ...bass, partySize } as ServiceSelection;
    assert.throws(() => calculateQuote(selection, INITIAL_PRICES));
  }
});

test('electronics needs contact/date only, stays $200, and cannot import a fishing surcharge', () => {
  const appointment = { name: fields.name, email: fields.email, phone: fields.phone, date, kind: 'electronics', appointmentNotes: ' Boat/electronics/location to discuss ' };
  const validated = validateBooking(appointment, { today: date });
  assert.ok(validated.ok);
  const quote = calculateQuote(validated.value.selection, INITIAL_PRICES);
  assert.equal(quote.totalCents, 20000);
  assert.equal(quote.surchargeCents, 0);
  assert.equal(quote.additionalAnglers, 0);
  assert.equal(quote.balanceCents, 12500);
  assert.equal(validated.value.equipment, 'not-applicable');
  assert.equal(validated.value.appointmentNotes, 'Boat/electronics/location to discuss');
  for (const key of ['partySize', 'lake', 'duration', 'species', 'equipment']) {
    assert.ok(!validateBooking({ ...appointment, [key]: '2' }, { today: date }).ok);
  }
  assert.throws(() => calculateQuote({ kind: 'electronics', location: 'outside-texas' } as unknown as ServiceSelection, INITIAL_PRICES));
  assert.throws(() => calculateQuote({ kind: 'electronics', location: 'athens-area', partySize: 4 } as ServiceSelection, INITIAL_PRICES));
});

test('seasonal request readiness is closed by default and requires an eligible lake, dates and both details', () => {
  for (const species of ['crappie', 'white-bass-hybrids'] as const) {
    const lake = species === 'crappie' ? 'lake-athens' : 'cedar-creek';
    const selection: FishingSelection = { ...bass, species, lake };
    const ready = windows.find(window => window.species === species && window.lake === lake)!;
    assert.ok(serviceErrors(selection).species);
    for (const seasonalWindows of [[], [{ ...ready, approach: '' }], [{ ...ready, equipment: ' ' }],
      [{ ...ready, startsOn: '2028-02-30' }], [{ ...ready, endsOn: '2028-03-01' }],
      [{ ...ready, lake: 'purtis-creek' as const }], [{ ...ready, approach: 'x'.repeat(2001) }]]) {
      assert.ok(serviceErrors(selection, { date, seasonalWindows }).species);
    }
    for (const boundary of [date, '2028-03-20']) assert.deepEqual(serviceErrors(selection, { date: boundary, seasonalWindows: [ready] }), {});
    for (const outside of ['2028-03-09', '2028-03-21', '2029-03-10']) assert.ok(serviceErrors(selection, { date: outside, seasonalWindows: [ready] }).species);
    assert.throws(() => calculateQuote(selection, INITIAL_PRICES));
    const correction = validateBooking({ ...fields, species, lake }, { today: date });
    assert.ok(!correction.ok);
    assert.equal(correction.inputs.species, species);
    assert.equal(correction.inputs.lake, lake);
  }
  const athensOnly = windows.filter(window => window.lake === 'lake-athens');
  assert.ok(serviceErrors({ ...bass, species: 'crappie', lake: 'cedar-creek' }, { date, seasonalWindows: athensOnly }).species);
});

test('calendar validation handles actual Gregorian dates with explicit local today', () => {
  for (const value of ['2028-02-29', '2000-02-29', '2028-04-30', '0001-01-01', '9999-12-31']) assert.ok(isCalendarDate(value), value);
  for (const value of ['', '2028-2-09', '2028-02-30', '1900-02-29', '2027-02-29', '2028-04-31', '2028-00-01', '2028-13-01', '2028-01-00', '0000-01-01', '2028-03-10T00:00:00Z']) {
    assert.ok(!isCalendarDate(value), value);
    const invalid = validateBooking({ ...fields, date: value }, validationContext);
    assert.ok(!invalid.ok);
    assert.ok(invalid.errors.date);
    assert.equal(invalid.inputs.date, value);
  }
  assert.ok(validateBooking({ ...fields, date }, validationContext).ok);
  assert.ok(!validateBooking({ ...fields, date: '2028-03-09' }, validationContext).ok);
  assert.throws(() => validateBooking(fields, { today: '2028-02-30' }));
  assert.throws(() => createRequestQuote('req', 1, bass, INITIAL_PRICES, INITIAL_PRICES.id, { date: '2028-02-30' }));
});

test('US and international callbacks normalize; unusable and missing phones fail booking', () => {
  for (const [raw, expected] of [['9035550123', '+19035550123'], ['1 (903) 555-0123', '+19035550123'], ['+1 903-555-0123', '+19035550123'], ['+44 20 7946 0958', '+442079460958'], ['+61 (2) 5550 1234', '+61255501234']]) {
    assert.equal(normalizePhone(raw!), expected);
    const validated = validateBooking({ ...fields, phone: raw }, validationContext);
    assert.ok(validated.ok);
    assert.equal(validated.value.contact.phone, expected);
  }
  for (const phone of ['', '1234567', '+1', '+1903', '+0123456789', '+1234567890123456', '903-155-0123', '103-555-0123', '903 CALL NOW', '+44+2079460958', '9035550123 ext 1']) {
    const invalid = validateBooking({ ...fields, phone }, validationContext);
    assert.ok(!invalid.ok, phone);
    assert.ok(invalid.errors.phone);
    assert.equal(invalid.inputs.phone, phone);
  }
});

test('contact and note boundaries accept exact limits and reject limit+1 retaining corrections', () => {
  const limits: Array<[string, string]> = [
    ['name', 'N'.repeat(100)], ['email', 'e'.repeat(242) + '@example.com'],
    ['phone', '+44' + ' '.repeat(27) + '2079460958'], ['notes', 'n'.repeat(2000)],
    ['equipmentNotes', 'e'.repeat(2000)], ['appointmentNotes', 'a'.repeat(2000)],
  ];
  for (const [key, value] of limits) {
    const valid = validateBooking({ ...fields, equipment: 'personal', [key]: value }, validationContext);
    assert.ok(valid.ok, `${key}: ${JSON.stringify(valid.errors)}`);
    const invalid = validateBooking({ ...fields, equipment: 'personal', [key]: value + 'x' }, validationContext);
    assert.ok(!invalid.ok, key);
    assert.ok(invalid.errors[key]);
    assert.equal(invalid.inputs[key], value + 'x');
    const padded = validateBooking({ ...fields, equipment: 'personal', [key]: ` ${value} ` }, validationContext);
    assert.ok(!padded.ok, `raw ${key} bound`);
    assert.ok(padded.errors[key]);
    assert.equal(padded.inputs[key], key === 'phone' ? '+442079460958' : value);
  }
  for (const [key, value] of [['name', ''], ['email', 'bad@'], ['name', ['duplicate']], ['phone', 9035550123], ['notes', {}]]) {
    const invalid = validateBooking({ ...fields, [String(key)]: value }, validationContext);
    assert.ok(!invalid.ok);
    assert.ok(invalid.errors[String(key)]);
  }
});
