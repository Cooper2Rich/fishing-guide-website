import assert from 'node:assert/strict';
import { test } from 'node:test';
import { workspaceRoute } from '../src/workspace-http.ts';
import { configuredDashboards, readableDetails } from '../src/workspace-view.ts';
import { saveWorkspaceEdit, workspaceFilter, workspaceList } from '../src/workspace-store.ts';
import type { WorkspaceEdit } from '../src/workspace-store.ts';
import { secureResponse } from '../src/http.ts';
import { STAFF_NOW, staffEnv, staffFixture, staffRequest } from './staff-fixture.ts';
import { seedWorkspace } from './workspace-fixture.ts';

const edit = (patch: Partial<WorkspaceEdit> = {}): WorkspaceEdit => ({ action: 'archive', value: '', version: 1, operation: crypto.randomUUID(), ...patch });
const filter = (query = '') => workspaceFilter(new URLSearchParams(query));
function post(cookie: string, fields: Record<string, string>, headers: Record<string, string> = {}) {
  return new Request('https://preview.invalid/guide/requests/TRIP-SAMPLE', { method: 'POST', headers: { Cookie: cookie, Origin: 'https://preview.invalid', 'Content-Type': 'application/x-www-form-urlencoded', ...headers }, body: new URLSearchParams(fields) });
}

test('workspace indexed prefix searches and keyset pages are bounded, deduplicated and archive/kind aware', async t => {
  const f = await staffFixture(); t.after(f.close); await seedWorkspace(f.port, STAFF_NOW);
  const first = await workspaceList(f.port, filter()); assert.equal(first.records.length, 25); assert.ok(first.next);
  const second = await workspaceList(f.port, { ...filter(), cursor: first.next }); assert.equal(second.records.length, 5); assert.equal(second.next, null);
  assert.equal(new Set([...first.records, ...second.records].map(row => row.id)).size, 30);
  assert.equal((await workspaceList(f.port, filter('archive=archived'))).records[0]?.id, 'PAGE-00');
  assert.equal((await workspaceList(f.port, filter('archive=all&kind=recommendation'))).records.length, 1);
  for (const q of ['sample angler', 'ANGLER@', 'trip-sample']) assert.deepEqual((await workspaceList(f.port, filter(`q=${q}`))).records.map(row => row.id), q === 'ANGLER@' ? first.records.map(row => row.id) : ['TRIP-SAMPLE']);
  assert.equal((await workspaceList(f.port, filter('q=%25'))).records.length, 0);
  for (const query of ['q=x&q=y', 'q=' + 'x'.repeat(101), 'before=1', 'id=a', 'before=-1&id=a', 'kind=bad', 'archive=bad', 'extra=x']) assert.throws(() => filter(query));
  for (const column of ['name', 'email', 'reference']) {
    const plan = f.db.prepare(`EXPLAIN QUERY PLAN SELECT * FROM inquiries WHERE archived = ? AND lower(${column}) >= ? AND lower(${column}) < ? ORDER BY created_at DESC,id DESC LIMIT 26`).all(0, 'sample', 'sample\uffff');
    assert.match(JSON.stringify(plan), new RegExp(`USING INDEX inquiries_search_${column}`));
  }
});

test('archive/unarchive changes only visibility/version and one actor-scoped audit; stale/replay/collision and failed audit cannot mutate other state', async t => {
  const f = await staffFixture(); t.after(f.close); await seedWorkspace(f.port, STAFF_NOW);
  const original = f.db.prepare('SELECT * FROM inquiries WHERE id = ?').get('TRIP-SAMPLE')!;
  const snapshot = () => JSON.stringify(['quotes', 'calendar_allocations', 'payments', 'outbox'].map(table => f.db.prepare(`SELECT * FROM ${table}`).all()));
  const unchanged = snapshot(); const operation = edit();
  assert.equal(await saveWorkspaceEdit(f.port, 'TRIP-SAMPLE', 'owner-fixture', operation, STAFF_NOW), 'saved');
  assert.equal(await saveWorkspaceEdit(f.port, 'TRIP-SAMPLE', 'owner-fixture', operation, STAFF_NOW), 'saved');
  assert.equal(await saveWorkspaceEdit(f.port, 'TRIP-SAMPLE', 'admin-fixture', operation, STAFF_NOW), 'conflict');
  assert.equal(await saveWorkspaceEdit(f.port, 'TRIP-SAMPLE', 'admin-fixture', edit(), STAFF_NOW), 'stale');
  assert.deepEqual({ ...f.db.prepare('SELECT * FROM inquiries WHERE id = ?').get('TRIP-SAMPLE') }, { ...original, archived: 1, version: 2 });
  assert.equal(snapshot(), unchanged);
  assert.equal(f.db.prepare("SELECT count(*) n FROM audit_entries WHERE action = 'workspace.archive'").get()?.n, 1);
  assert.equal(await saveWorkspaceEdit(f.port, 'TRIP-SAMPLE', 'admin-fixture', edit({ action: 'unarchive', version: 2 }), STAFF_NOW), 'saved');
  assert.deepEqual({ ...f.db.prepare('SELECT * FROM inquiries WHERE id = ?').get('TRIP-SAMPLE') }, { ...original, version: 3 }); assert.equal(snapshot(), unchanged);
  f.db.exec("CREATE TRIGGER fail_workspace_audit BEFORE INSERT ON audit_entries WHEN NEW.action LIKE 'workspace.%' BEGIN SELECT RAISE(ABORT,'fixture audit failure'); END");
  await assert.rejects(() => saveWorkspaceEdit(f.port, 'TRIP-SAMPLE', 'owner-fixture', edit({ action: 'follow-up', value: 'not saved', version: 3 }), STAFF_NOW));
  assert.deepEqual({ ...f.db.prepare('SELECT * FROM inquiries WHERE id = ?').get('TRIP-SAMPLE') }, { ...original, version: 3 });
});

test('both exact approved roles browse native workspace, quotes/linkage/areas and perform CSRF-bound saves; stale/invalid drafts are escaped and preserved', async t => {
  const f = await staffFixture(); t.after(f.close); await seedWorkspace(f.port, STAFF_NOW);
  for (const subject of [staffEnv.GOOGLE_TYSON_SUBJECT!, staffEnv.GOOGLE_COOPER_SUBJECT!]) {
    const s = await f.login(subject);
    for (const path of ['/guide/requests', '/guide/history', '/guide/calendar', '/guide/prices', '/guide/testimonials', '/guide/status', '/guide/requests/TRIP-SAMPLE']) {
      const req = staffRequest(path, s.cookie); const response = secureResponse((await workspaceRoute(req, staffEnv, f.deps))!, req);
      assert.equal(response.status, 200); assert.equal(response.headers.get('Cache-Control'), 'private, no-store'); assert.equal(response.headers.get('Referrer-Policy'), 'no-referrer');
      const html = await response.text(); assert.match(html, /Sign out/); assert.doesNotMatch(html, /<script/); assert.match(html, /workspace.css/); assert.match(html, /Archive and follow-up never confirm a slot/);
      if (path.endsWith('TRIP-SAMPLE')) { assert.match(html, /\$375\.00/); assert.match(html, /REC-SAMPLE/); assert.match(html, /&lt;script&gt;unsafe/); assert.doesNotMatch(html, /<script>unsafe/); }
    }
  }
  const s = await f.login();
  const fields = { csrf: s.csrf, action: 'follow-up', value: '<script>my draft</script>\nCall Friday', version: '1', operation: crypto.randomUUID() };
  assert.equal((await workspaceRoute(post(s.cookie, fields), staffEnv, f.deps))?.status, 303);
  const stale = (await workspaceRoute(post(s.cookie, { ...fields, value: '<b>preserved draft</b>', operation: crypto.randomUUID() }), staffEnv, f.deps))!;
  assert.equal(stale.status, 409); const html = await stale.text(); assert.match(html, /Another administrator/); assert.match(html, /&lt;b&gt;preserved draft&lt;\/b&gt;/); assert.match(html, /Current version: 2/); assert.match(html, /my draft/);
  const invalid = (await workspaceRoute(post(s.cookie, { ...fields, value: 'x'.repeat(2001) }), staffEnv, f.deps))!; assert.equal(invalid.status, 400); assert.match(await invalid.text(), /x{2001}/);
  for (const patch of [{ csrf: 'bad' }, { action: 'confirm' }, { version: '0' }, { operation: 'bad' }, { business_state: 'confirmed' }]) assert.ok((await workspaceRoute(post(s.cookie, { ...fields, ...patch }), staffEnv, f.deps))!.status >= 400);
  assert.equal((await workspaceRoute(post(s.cookie, { ...fields, version: '2', operation: crypto.randomUUID() }, { Origin: 'null', 'Sec-Fetch-Site': 'same-origin' }), staffEnv, f.deps))!.status, 303);
  for (const headers of [{ Origin: 'https://hostile.invalid' }, { Origin: 'null' }, { Origin: 'null', 'Sec-Fetch-Site': 'cross-site' }]) assert.equal((await workspaceRoute(post(s.cookie, fields, headers), staffEnv, f.deps))!.status, 403);
});

test('anonymous/direct/method/config failures reveal no record and provider links exist only for valid configured URLs', async t => {
  const f = await staffFixture(); t.after(f.close); await seedWorkspace(f.port, STAFF_NOW);
  for (const path of ['/guide/requests', '/guide/history', '/guide/requests/TRIP-SAMPLE', '/guide/calendar', '/guide/status', '/guide/unknown']) {
    const response = (await workspaceRoute(staffRequest(path), staffEnv, f.deps))!; assert.equal(response.status, 401); assert.doesNotMatch(await response.text(), /Sample Angler|angler@|500\.00/);
  }
  assert.equal((await workspaceRoute(post('', { action: 'archive' }), staffEnv, f.deps))!.status, 401);
  const s = await f.login();
  assert.equal((await workspaceRoute(staffRequest('/guide/history', s.cookie, 'DELETE'), staffEnv, f.deps))!.status, 403);
  assert.equal((await workspaceRoute(staffRequest('/guide/requests', s.cookie), { ...staffEnv, GOOGLE_AUTH_ENABLED: 'false' }, f.deps))!.status, 503);
  assert.equal(configuredDashboards(staffEnv), '');
  assert.equal(configuredDashboards({ ...staffEnv, STRIPE_DASHBOARD_URL: 'javascript:alert(1)', SQUARE_DASHBOARD_URL: 'https://user:pass@example.invalid' }), '');
  assert.match(configuredDashboards({ ...staffEnv, STRIPE_DASHBOARD_URL: 'https://dashboard.example.invalid/path?a=1&b=2' }), /a=1&amp;b=2/);
});

test('submitted details use human labels for all kinds and damaged stored details leave the record usable', () => {
  assert.match(readableDetails('{"selection":{"species":"bass","lake":"cedar-creek","duration":"half-day","partySize":4},"equipment":"personal"}'), /Cedar Creek.*Package.*Half day.*Anglers.*4.*Personal equipment requested/s);
  assert.match(readableDetails('{"selection":{"kind":"electronics","location":"athens-area"},"appointmentNotes":"Boat model and unit"}'), /Meeting area.*Athens area.*Boat, electronics and appointment details.*Boat model/s);
  assert.match(readableDetails('{"water":"other","otherWater":"Sample Lake near town"}'), /Recommended lake.*Other East Texas.*Lake \/ nearby town.*Sample Lake/s);
  for (const value of ['{', 'null', '[]']) assert.match(readableDetails(value), /could not be displayed/);
});
test('failed atomic save and subsequent storage reread preserve the entered draft without success', async t => {
  const f = await staffFixture(); t.after(f.close); await seedWorkspace(f.port, STAFF_NOW); const s = await f.login();
  let failed = false;
  const db = { prepare: (sql: string) => {
    if (failed && sql.startsWith('SELECT * FROM inquiries WHERE id')) throw new Error('synthetic read outage');
    return f.port.prepare(sql);
  }, batch: () => { failed = true; return Promise.reject(new Error('synthetic write outage')); } };
  const response = (await workspaceRoute(post(s.cookie, { csrf: s.csrf, action: 'follow-up', value: '<p>keep this failed draft</p>', version: '1', operation: crypto.randomUUID() }), staffEnv, { ...f.deps, db }))!;
  assert.equal(response.status, 503); const html = await response.text(); assert.match(html, /save could not be verified/); assert.match(html, /displayed values are from the last successful read/); assert.match(html, /&lt;p&gt;keep this failed draft&lt;\/p&gt;/);
  assert.match(html, /Private link eligibility could not be verified/); assert.ok(!html.includes('Reissue full-record link'));
  assert.equal((await f.repositories.records('inquiries').get({ id: 'TRIP-SAMPLE' }))!.follow_up, '');
});
