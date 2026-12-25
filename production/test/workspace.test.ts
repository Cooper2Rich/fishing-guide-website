import assert from 'node:assert/strict';
import { test } from 'node:test';
import { workspaceRoute } from '../src/workspace-http.ts';
import { configuredDashboards, readableDetails } from '../src/workspace-view.ts';
import { workspaceFilter, workspaceList } from '../src/workspace-store.ts';
import { secureResponse } from '../src/http.ts';
import { STAFF_NOW, staffEnv, staffFixture, staffRequest } from './staff-fixture.ts';
import { seedWorkspace } from './workspace-fixture.ts';

const filter = (query = '') => workspaceFilter(new URLSearchParams(query));
function post(cookie: string, fields: Record<string, string>, headers: Record<string, string> = {}) {
  return new Request('https://preview.invalid/guide/requests/TRIP-SAMPLE', { method: 'POST', headers: { Cookie: cookie, Origin: 'https://preview.invalid', 'Content-Type': 'application/x-www-form-urlencoded', ...headers }, body: new URLSearchParams(fields) });
}

test('signed-in workspace opens its area list and keeps the current area visible on detail pages', async t => {
  const f = await staffFixture(); t.after(f.close); await seedWorkspace(f.port, STAFF_NOW);
  for (const subject of [staffEnv.GOOGLE_TYSON_SUBJECT!, staffEnv.GOOGLE_COOPER_SUBJECT!]) {
    const { cookie } = await f.login(subject);
    const root = (await workspaceRoute(staffRequest('/guide', cookie), staffEnv, f.deps))!;
    assert.equal(root.status, 200);
    assert.match(await root.text(), /aria-label="Workspace areas"/);
    const detail = (await workspaceRoute(staffRequest('/guide/calendar/sample-calendar', cookie), staffEnv, f.deps))!;
    const html = await detail.text();
    assert.match(html, /href="\/guide\/calendar" aria-current="page"/);
    assert.match(html, /href="\/guide"[^>]*>.*Workspace areas/);
    assert.doesNotMatch(html, /class="site-(header|footer)"/);
  }
});

test('Requests and Customers share the follow-up count and a follow-up save removes a record from the inbox', async t => {
  const f = await staffFixture(); t.after(f.close); await seedWorkspace(f.port, STAFF_NOW);
  const s = await f.login();
  const get = async (path: string) => (await workspaceRoute(staffRequest(path, s.cookie), staffEnv, f.deps))!.text();
  const first = await get('/guide/requests');
  assert.match(first, /Requests.*29 need follow-up/);
  assert.match(first, /Needs follow-up \(29\)/);
  assert.match(first, /Next 25 records/);
  assert.doesNotMatch(first, /\/guide\/requests\/TRIP-SAMPLE/);
  assert.match(await get('/guide/requests?archive=active'), /\/guide\/requests\/TRIP-SAMPLE/);
  const edit = { csrf: s.csrf, action: 'follow-up', value: 'Called Tuesday', version: '1', operation: crypto.randomUUID() };
  const request = new Request('https://preview.invalid/guide/requests/REC-SAMPLE', post(s.cookie, edit));
  assert.equal((await workspaceRoute(request, staffEnv, f.deps))?.status, 303);
  assert.match(await get('/guide/requests'), /Needs follow-up \(28\)/);
});

test('Customers renders at most 25 escaped entries and reports an unavailable read without a zero count', async t => {
  const f = await staffFixture(); t.after(f.close); await seedWorkspace(f.port, STAFF_NOW);
  f.db.prepare('UPDATE inquiries SET name=?,version=version+1 WHERE id=?').run('<b>Sample</b>','REC-SAMPLE');
  const session = await f.login();
  const html = await (await workspaceRoute(staffRequest('/guide',session.cookie),staffEnv,f.deps))!.text();
  const customers = html.split('<summary>Customers</summary>')[1]!.split('</details>')[0]!;
  assert.equal((customers.match(/href="\/guide\/requests\//g)??[]).length,25);
  assert.match(customers,/&lt;b&gt;Sample&lt;\/b&gt;/);
  assert.match(customers,/All active requests/);
  const unavailable = {...f.deps,db:{...f.port,prepare:(sql:string) => {
    if (sql.includes('AS needs_follow_up')) throw new Error('Synthetic list failure');
    return f.port.prepare(sql);
  }}};
  const response = (await workspaceRoute(staffRequest('/guide/calendar',session.cookie),staffEnv,unavailable))!;
  assert.equal(response.status,200);
  const failed = await response.text();
  assert.match(failed,/Customer list is unavailable/);
  assert.doesNotMatch(failed,/workspace-count/);
});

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

test('both exact approved roles browse native workspace, quotes/linkage/areas and perform CSRF-bound saves; stale/invalid drafts are escaped and preserved', async t => {
  const f = await staffFixture(); t.after(f.close); await seedWorkspace(f.port, STAFF_NOW);
  for (const subject of [staffEnv.GOOGLE_TYSON_SUBJECT!, staffEnv.GOOGLE_COOPER_SUBJECT!]) {
    const s = await f.login(subject);
    assert.equal((await workspaceRoute(staffRequest('/guide/prices', s.cookie), staffEnv, f.deps))?.headers.get('Location'), '/guide/trips');
    for (const path of ['/guide/requests', '/guide/history', '/guide/calendar', '/guide/status', '/guide/requests/TRIP-SAMPLE']) {
      const req = staffRequest(path, s.cookie); const response = secureResponse((await workspaceRoute(req, staffEnv, f.deps))!, req);
      assert.equal(response.status, 200); assert.equal(response.headers.get('Cache-Control'), 'private, no-store'); assert.equal(response.headers.get('Referrer-Policy'), 'no-referrer');
      const html = await response.text(); assert.match(html, /Sign out/); assert.match(html, /workspace.css/); assert.match(html, /Workspace areas/);
      if (path.endsWith('TRIP-SAMPLE')) {
        assert.match(html, /REC-SAMPLE/); assert.match(html, /&lt;script&gt;unsafe/); assert.doesNotMatch(html, /<script>unsafe/);
        const payment = (await workspaceRoute(staffRequest(path + '?tab=payment', s.cookie), staffEnv, f.deps))!;
        assert.match(await payment.text(), /\$375\.00/);
      }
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
  assert.match(html, /\?tab=manage/); assert.ok(!html.includes('Reissue full-record link'));
  assert.equal((await f.repositories.records('inquiries').get({ id: 'TRIP-SAMPLE' }))!.follow_up, '');
});
