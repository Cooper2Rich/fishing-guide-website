import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calendarDate, chicagoInput, chicagoOffset, chicagoTime } from '../src/calendar-time.ts';
import { blockEdit, calendarRange, saveBlock } from '../src/calendar-store.ts';
import { workspaceRoute } from '../src/workspace-http.ts';
import { secureResponse } from '../src/http.ts';
import { calendarDetail } from '../src/calendar-view.ts';
import { STAFF_NOW, staffEnv, staffFixture, staffRequest } from './staff-fixture.ts';
import { seedWorkspace } from './workspace-fixture.ts';

export const blockFields = (patch: Record<string, string> = {}) => ({ action: 'create', purpose: 'travel', label: 'Travel to Cedar Creek', notes: 'Bring rods', start: '2026-11-01T08:15', end: '2026-11-01T09:00', startOffset: '', endOffset: '', version: '1', operation: crypto.randomUUID(), ...patch });
const post = (cookie: string, fields: Record<string, string>, path = '/guide/calendar', headers: Record<string, string> = {}) => new Request('https://preview.invalid' + path, { method: 'POST', headers: { Cookie: cookie, Origin: 'https://preview.invalid', 'Content-Type': 'application/x-www-form-urlencoded', ...headers }, body: new URLSearchParams(fields) });

test('Chicago actual wall-clock conversion rejects nonexistent/ambiguous times and honors explicit fold offsets without browser-zone assumptions', () => {
  assert.equal(chicagoTime('2026-03-08T01:30'), Date.parse('2026-03-08T07:30Z'));
  assert.equal(chicagoTime('2026-03-08T03:30'), Date.parse('2026-03-08T08:30Z'));
  assert.throws(() => chicagoTime('2026-03-08T02:30'), /does not exist/);
  assert.throws(() => chicagoTime('2026-11-01T01:30'), /occurs twice/);
  assert.equal(chicagoTime('2026-11-01T01:30', '-05:00'), Date.parse('2026-11-01T06:30Z'));
  assert.equal(chicagoTime('2026-11-01T01:30', '-06:00'), Date.parse('2026-11-01T07:30Z'));
  assert.throws(() => chicagoTime('2026-11-01T08:30', '-05:00'), /offset does not apply/);
  for (const raw of ['2026-02-29', '2026-04-31', '99-01-01', '2026-1-1']) assert.throws(() => calendarDate(raw));
  for (const raw of ['2026-10-19T25:00', '2026-10-19T13:61', '2026-10-19T13:00Z']) assert.throws(() => chicagoTime(raw));
  for (const utc of ['2026-11-01T06:30Z', '2026-11-01T07:30Z', '2026-06-01T10:45Z']) {
    const time = Date.parse(utc); assert.equal(chicagoTime(chicagoInput(time), chicagoOffset(time)), time);
  }
  const spring = calendarRange(new URLSearchParams('from=2026-03-08&to=2026-03-09'), STAFF_NOW); assert.equal(spring.end - spring.start, 23 * 3600000);
  const fall = calendarRange(new URLSearchParams('from=2026-11-01&to=2026-11-02'), STAFF_NOW); assert.equal(fall.end - fall.start, 25 * 3600000);
  for (const query of ['from=2026-10-19&to=2026-12-01', 'from=2026-10-19&to=2026-10-19', 'from=bad', 'from=2026-10-19&from=2026-10-20', 'extra=x', 'after=1', 'after=-1&id=a']) assert.throws(() => calendarRange(new URLSearchParams(query), STAFF_NOW));
  for (const patch of [{ end: '2026-11-01T08:15' }, { action: 'confirm' }, { purpose: 'reservation' }, { label: 'x'.repeat(101) }, { notes: 'x'.repeat(2001) }, { version: '0' }, { operation: 'bad' }, { business_state: 'confirmed' }]) assert.throws(() => blockEdit(blockFields(patch)));
});

test('both admins use protected native range/detail/block forms; direct confirmation, booking release and unbound CSRF fail; stale/errors retain drafts', async t => {
  const f = await staffFixture(); t.after(f.close); await seedWorkspace(f.port, STAFF_NOW);
  for (const path of ['/guide/calendar', '/guide/calendar/sample-calendar']) assert.equal((await workspaceRoute(staffRequest(path), staffEnv, f.deps))!.status, 401);
  for (const subject of [staffEnv.GOOGLE_TYSON_SUBJECT!, staffEnv.GOOGLE_COOPER_SUBJECT!]) {
    const session = await f.login(subject); const fields = blockFields({ csrf: session.csrf });
    const response = (await workspaceRoute(post(session.cookie, fields), staffEnv, f.deps))!; assert.equal(response.status, 303);
    const path = response.headers.get('Location')!;
    const detail = secureResponse((await workspaceRoute(staffRequest(path, session.cookie), staffEnv, f.deps))!, staffRequest(path, session.cookie));
    assert.equal(detail.headers.get('Cache-Control'), 'private, no-store'); assert.equal(detail.headers.get('Referrer-Policy'), 'no-referrer');
    assert.match(await detail.text(), /Edit or release block/);
    const changed = { ...fields, action: 'edit', label: '<script>kept draft</script>', operation: crypto.randomUUID() };
    assert.equal((await workspaceRoute(post(session.cookie, changed, path), staffEnv, f.deps))!.status, 303);
    const stale = (await workspaceRoute(post(session.cookie, { ...changed, operation: crypto.randomUUID() }, path), staffEnv, f.deps))!;
    assert.equal(stale.status, 409); assert.match(await stale.text(), /&lt;script&gt;kept draft&lt;\/script&gt;/);
    assert.equal((await workspaceRoute(post(session.cookie, { ...changed, action: 'release', version: '2', operation: crypto.randomUUID() }, path), staffEnv, f.deps))!.status, 303);
    const releasedStale = (await workspaceRoute(post(session.cookie, { ...changed, notes: 'Preserve released draft notes', startOffset: '-06:00', operation: crypto.randomUUID() }, path), staffEnv, f.deps))!;
    assert.equal(releasedStale.status, 409); const retained = await releasedStale.text(); assert.match(retained, /Your submitted draft/); assert.match(retained, /&lt;script&gt;kept draft&lt;\/script&gt;/); assert.match(retained, /Preserve released draft notes/); assert.match(retained, /-06:00/); assert.doesNotMatch(retained, /Save block changes/);
  }
  const session = await f.login(staffEnv.GOOGLE_COOPER_SUBJECT!); const fields = blockFields({ csrf: session.csrf });
  assert.equal((await workspaceRoute(staffRequest('/guide/calendar?from=bad', session.cookie), staffEnv, f.deps))!.status, 400);
  const range = (await workspaceRoute(staffRequest('/guide/calendar?from=2026-10-19&to=2026-11-02', session.cookie), staffEnv, f.deps))!;
  assert.match(await range.text(), /sample-calendar|TRIP-SAMPLE/);
  for (const patch of [{ action: 'confirm' }, { action: 'approve' }, { csrf: 'bad' }]) assert.ok((await workspaceRoute(post(session.cookie, { ...fields, ...patch }), staffEnv, f.deps))!.status >= 400);
  assert.equal((await workspaceRoute(post(session.cookie, { ...fields, action: 'release' }, '/guide/calendar/sample-calendar'), staffEnv, f.deps))!.status, 409);
  assert.equal((await workspaceRoute(post(session.cookie, fields, '/guide/calendar', { Origin: 'null', 'Sec-Fetch-Site': 'same-origin' }), staffEnv, f.deps))!.status, 303);
  for (const headers of [{ Origin: 'https://hostile.invalid' }, { Origin: 'null' }, { Origin: 'null', 'Sec-Fetch-Site': 'cross-site' }]) assert.equal((await workspaceRoute(post(session.cookie, fields, '/guide/calendar', headers), staffEnv, f.deps))!.status, 403);
  const invalid = (await workspaceRoute(post(session.cookie, blockFields({ csrf: session.csrf, label: '<b>Gap draft</b>', start: '2026-03-08T02:30' })), staffEnv, f.deps))!;
  assert.equal(invalid.status, 400); assert.match(await invalid.text(), /does not exist.*&lt;b&gt;Gap draft/s);
  const snapshot = JSON.stringify(f.db.prepare('SELECT * FROM inquiries').all());
  assert.equal((await workspaceRoute(post(session.cookie, blockFields({ csrf: session.csrf, action: 'confirm' })), staffEnv, f.deps))!.status, 400);
  assert.equal(JSON.stringify(f.db.prepare('SELECT * FROM inquiries').all()), snapshot);
});

test('month grid shows each covered Chicago day across midnight and a month boundary', async t => {
  const f = await staffFixture(); t.after(f.close);
  const session = await f.login();
  const fields = blockFields({ csrf:session.csrf,label:'Across the month',start:'2026-10-31T23:30',end:'2026-11-02T00:00' });
  const response = (await workspaceRoute(post(session.cookie,fields),staffEnv,f.deps))!;
  assert.equal(response.status,303);
  const details = response.headers.get('Location')!;
  for (const [month,day] of [['2026-10','2026-10-31'],['2026-11','2026-11-01']] as const) {
    const request = (await workspaceRoute(staffRequest('/guide/calendar?month='+month,session.cookie),staffEnv,f.deps))!;
    const markup = await request.text();
    const cell = markup.match(new RegExp(`<td data-date="${day}"[^>]*>([\\s\\S]*?)</td>`))?.[1];
    assert.ok(cell?.includes(details),`${day} should link to the interval`);
    if (month === '2026-11') assert.doesNotMatch(markup.match(/<td data-date="2026-11-02"[^>]*>([\s\S]*?)<\/td>/)?.[1] ?? '',/Across the month/);
  }
});

test('failed calendar mutation and post-write reread failure preserve submitted values and never claim success', async t => {
  const f = await staffFixture(); t.after(f.close); const session = await f.login(); let failed = false;
  const db = { prepare: (sql: string) => { if (failed && sql.includes('FROM calendar_allocations a')) throw new Error('read outage'); return f.port.prepare(sql); }, batch: () => { failed = true; return Promise.reject(new Error('write outage')); } };
  const response = (await workspaceRoute(post(session.cookie, blockFields({ csrf: session.csrf, label: '<p>Preserve this failed draft</p>' })), staffEnv, { ...f.deps, db }))!;
  assert.equal(response.status, 503); const html = await response.text(); assert.match(html, /save could not be verified/); assert.match(html, /last successful read/); assert.match(html, /&lt;p&gt;Preserve this failed draft&lt;\/p&gt;/);
  assert.equal(f.db.prepare('SELECT count(*) n FROM calendar_allocations').get()?.n, 0);
  const operation = blockEdit(blockFields());
  assert.equal(await saveBlock(f.port, operation.operation, 'owner-fixture', operation, STAFF_NOW), 'saved');
  const long = await import('../src/calendar-store.ts').then(module => module.calendarRecord(f.port, operation.operation)); assert.ok(long);
  const htmlLong = calendarDetail({ ...long, end_at: long.start_at + 100 * 86400000 }, session.csrf, STAFF_NOW);
  assert.match(htmlLong, /month=2026-11/);
});
