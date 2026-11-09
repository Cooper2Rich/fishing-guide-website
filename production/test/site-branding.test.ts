import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker from '../src/index.ts';
import { publicPaths } from '../src/public-pages.ts';
import { BRAND_SOURCE, photoSlots, sitePhotoId } from '../src/site-photos.ts';
import { inspectPhoto } from '../src/testimonial-images.ts';
import { saveTestimonial, stagePhoto, testimonial, testimonialEdit } from '../src/testimonials.ts';
import { refreshFeature, saveFeature } from '../src/merchandise.ts';
import { staffEnv, staffFixture, staffRequest } from './staff-fixture.ts';
import { memoryMedia, photoBudgets, pngPhoto, STORY_ID, storyFields } from './testimonial-fixture.ts';
import { merchFields, merchPolicy, MERCH_ID, squarePayload } from './merchandise-fixture.ts';
import type { RuntimeEnv } from '../src/env.ts';

const editor = '/guide/photos/site-brand';
function post(path: string, cookie: string, fields: Record<string, string>, photo?: Uint8Array, origin = 'https://preview.invalid') {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  if (photo) form.set('photo', new Blob([new Uint8Array(photo)], { type: 'image/png' }), 'brand.png');
  return new Request(`https://preview.invalid${path}`, { method: 'POST', headers: { Cookie: cookie, Origin: origin }, body: form });
}
const fields = (csrf: string, version = 0) => ({ csrf, operation: crypto.randomUUID(), version: String(version), action: 'save', alt: 'Synthetic "shared" brand', credit: 'Local brand owner', permission: '1' });
const tags = (html: string) => html.match(/<img\b[^>]*>/g) ?? [];
const src = (tag: string) => /\bsrc="([^"]+)"/.exec(tag)?.[1];
const icon = (html: string) => /<link\b[^>]*rel="icon"[^>]*>/.exec(html)?.[0];
async function inventory(env: RuntimeEnv) {
  const result = new Map<string, string>();
  for (const path of publicPaths) {
    const response = await worker.fetch(staffRequest(path), env);
    assert.equal(response.status, 200, path);
    result.set(path, await response.text());
  }
  return result;
}

test('both administrators replace and restore shared branding through Worker across the complete active public inventory', async t => {
  const now = Date.now(); const f = await staffFixture(now); t.after(f.close); f.db.exec(photoBudgets(now));
  const m = memoryMedia();
  const env = { ...staffEnv, DB: f.port as unknown as D1Database, MEDIA: m.bucket as R2Bucket, INTAKE_SECRET: 'c'.repeat(64), SQUARE_STORE_ORIGIN: merchPolicy.origin, SQUARE_ONLINE_CHANNEL: merchPolicy.channel, SQUARE_CATALOG_ENABLED: 'true', SQUARE_ACCESS_TOKEN: 'synthetic-offline-fixture-only' };
  const story = { ...storyFields(), visibility: 'published', permission: '1' };
  const storyAsset = await stagePhoto(f.port, m.bucket, 'owner-fixture', STORY_ID, 'preview', story.operation, await inspectPhoto(pngPhoto()), now);
  await saveTestimonial(f.port, 'owner-fixture', STORY_ID, 'preview', testimonialEdit(story, 'preview'), storyAsset, now);
  await saveFeature(f.port, 'owner-fixture', MERCH_ID, merchFields(), merchPolicy, now);
  assert.equal(await refreshFeature(f.port, 'owner-fixture', MERCH_ID, 1, crypto.randomUUID(), merchPolicy, { enabled: true, retrieve: async () => squarePayload() }, now), 'refreshed');
  // A saved page photo must survive both brand replacement and restoration.
  const owner = await f.login(); const slot = photoSlots.find(s => s.path === '/' && s.key !== 'site-brand')!;
  assert.equal((await worker.fetch(post(`/guide/photos/${slot.key}`, owner.cookie, { ...fields(owner.csrf), alt: 'Independent home photo' }, pngPhoto()), env)).status, 303);
  const original = await inventory(env); const live = await inventory({ ...env, APP_ENV: 'live' });
  for (const path of ['/book-a-trip/half-day', '/book-a-trip/full-day', '/book-a-trip/electronics-setup', '/lakes/other-texas']) assert.match(original.get(path)!, /<form[^>]*method="post"/, path);
  assert.match(original.get('/testimonials')!, new RegExp(`/media/testimonials/${STORY_ID}/photo/${storyAsset}`));
  assert.match(original.get('/merch')!, /offline-actual-photo/);
  assert.ok(original.has('/privacy') && original.has('/booking-terms'));
  const id = await sitePhotoId('site-brand', 'preview'); let version = 0; const revoked: string[] = [];
  for (const subject of [staffEnv.GOOGLE_TYSON_SUBJECT!, staffEnv.GOOGLE_COOPER_SUBJECT!]) {
    const login = await f.login(subject);
    const list = await (await worker.fetch(staffRequest('/guide/photos', login.cookie), env)).text();
    assert.equal((list.match(/href="\/guide\/photos\/site-brand"/g) ?? []).length, 1);
    assert.match(list, /Site-wide branding/);
    const page = await (await worker.fetch(staffRequest(editor, login.cookie), env)).text();
    for (const label of ['Logo and favicon', 'Image description', 'Photo credit / permission source', 'I have permission to publish this image.', 'Save image live']) assert.ok(page.includes(label), label);
    for (let replacement = 0; replacement < 2; replacement++) {
      const edit = { ...fields(login.csrf, version), alt: `Brand ${subject} ${replacement}` };
      const bytes = pngPhoto(2, 2, replacement);
      assert.equal((await worker.fetch(post(editor, login.cookie, edit, bytes), env)).status, 303); version++;
      const row = (await testimonial(f.port, id, 'preview', 'page'))!; const url = `/media/site-photos/${id}/${row.asset_id}`;
      const current = await inventory(env);
      for (const [path, html] of current) {
        const before = tags(original.get(path)!); const after = tags(html);
        const branded = after.filter(tag => src(tag) === url);
        assert.equal(branded.length, 2, `${path}: header and footer`);
        assert.ok(branded.every(tag => tag.includes(`alt="${edit.alt}"`)), path);
        assert.equal(icon(html), `<link rel="icon" href="${url}">`, path);
        assert.deepEqual(after.filter(tag => src(tag) !== url), before.filter(tag => src(tag) !== BRAND_SOURCE), `${path}: dedicated/page images`);
        assert.ok(html.includes('Local brand owner'), `${path}: credit`);
      }
      const media = await worker.fetch(staffRequest(url), env);
      assert.equal(media.status, 200); assert.equal(media.headers.get('Content-Type'), 'image/png');
      assert.deepEqual(Buffer.from(await media.arrayBuffer()), bytes);
      assert.equal((await worker.fetch(staffRequest(url), { ...env, APP_ENV: 'live' })).status, 404);
      const liveCurrent = await inventory({ ...env, APP_ENV: 'live' });
      for (const [path, html] of liveCurrent) { assert.deepEqual(tags(html), tags(live.get(path)!)); assert.equal(icon(html), icon(live.get(path)!)); }
      for (const old of revoked) assert.equal((await worker.fetch(staffRequest(old), env)).status, 404);
      revoked.push(url);
    }
    assert.equal((await worker.fetch(post(editor, login.cookie, { csrf: login.csrf, operation: crypto.randomUUID(), version: String(version), action: 'restore' }), env)).status, 303); version++;
    const restored = await inventory(env);
    for (const [path, html] of restored) { assert.deepEqual(tags(html), tags(original.get(path)!), path); assert.equal(icon(html), icon(original.get(path)!), path); }
    assert.equal((await testimonial(f.port, id, 'preview', 'page'))?.photo_alt, photoSlots.find(s => s.key === 'site-brand')!.alt);
    for (const old of revoked) assert.equal((await worker.fetch(staffRequest(old), env)).status, 404);
  }
  assert.equal(f.db.prepare('SELECT count(*) n FROM testimonial_revisions WHERE content_id=?').get(id)?.n, 6);
  assert.equal(f.db.prepare('SELECT count(*) n FROM testimonial_uploads WHERE content_id=? AND state=\'linked\'').get(id)?.n, 4);
  assert.equal(m.objects.size, 6, 'four branding replacements, page photo and testimonial are retained');
});

test('branding Worker rejects unauthenticated, cross-origin, forged, invalid, permissionless and capacity-blocked writes before storage', async t => {
  const now = Date.now(); const f = await staffFixture(now); t.after(f.close); f.db.exec(photoBudgets(now)); const m = memoryMedia(); const login = await f.login();
  const env = { ...staffEnv, DB: f.port as unknown as D1Database, MEDIA: m.bucket as R2Bucket }; const edit = fields(login.csrf);
  assert.equal((await worker.fetch(post(editor, '', edit, pngPhoto()), env)).status, 401);
  assert.equal((await worker.fetch(post(editor, login.cookie, edit, pngPhoto(), 'https://evil.invalid'), env)).status, 403);
  assert.equal((await worker.fetch(post(editor, login.cookie, { ...edit, csrf: 'forged' }, pngPhoto()), env)).status, 403);
  assert.equal((await worker.fetch(post(editor, login.cookie, { ...edit, permission: '' }, pngPhoto()), env)).status, 400);
  for (const bytes of [new Uint8Array(24), pngPhoto(5000, 5000), new Uint8Array(8 * 1024 * 1024 + 1)]) assert.equal((await worker.fetch(post(editor, login.cookie, edit, bytes), env)).status, 400);
  f.db.exec("UPDATE usage_budgets SET state='paused' WHERE id='media-r2-storage'");
  assert.equal((await worker.fetch(post(editor, login.cookie, edit, pngPhoto()), env)).status, 503);
  assert.equal(m.puts(), 0); assert.equal(f.db.prepare('SELECT count(*) n FROM testimonial_uploads').get()?.n, 0);
});

test('branding concurrent edits retain the losing upload and only the current version can recover it', async t => {
  const now = Date.now(); const f = await staffFixture(now); t.after(f.close); f.db.exec(photoBudgets(now)); const m = memoryMedia();
  const env = { ...staffEnv, DB: f.port as unknown as D1Database, MEDIA: m.bucket as R2Bucket };
  const a = await f.login(); const b = await f.login(staffEnv.GOOGLE_COOPER_SUBJECT!); const actors = [a, b]; const edits = actors.map(login => fields(login.csrf));
  const results = await Promise.all(actors.map((login, i) => worker.fetch(post(editor, login.cookie, edits[i]!, pngPhoto()), env)));
  assert.deepEqual(results.map(r => r.status).sort(), [303, 400]);
  const loser = results.findIndex(r => r.status === 400); assert.match(await results[loser]!.text(), /Use retained replacement/);
  const id = await sitePhotoId('site-brand', 'preview'); const first = (await testimonial(f.port, id, 'preview', 'page'))!;
  const retained = f.db.prepare('SELECT asset_id FROM testimonial_uploads WHERE operation=?').get(edits[loser]!.operation)!;
  // Neither another slot nor another administrator may adopt this retained upload.
  const slot = photoSlots.find(s => s.path === '/' && s.key !== 'site-brand')!;
  assert.equal((await worker.fetch(staffRequest(`/guide/photos/${slot.key}?upload=${edits[loser]!.operation}`, actors[loser]!.cookie), env)).status, 400);
  assert.equal((await worker.fetch(staffRequest(`${editor}?upload=${edits[loser]!.operation}`, actors[1 - loser]!.cookie), env)).status, 400);
  assert.equal((await worker.fetch(post(editor, actors[loser]!.cookie, { ...edits[loser]!, staged: String(retained.asset_id) }), env)).status, 400);
  assert.equal((await worker.fetch(post(editor, actors[loser]!.cookie, { ...edits[loser]!, version: '1', staged: String(retained.asset_id) }), env)).status, 303);
  assert.equal(m.puts(), 2); assert.equal(m.objects.size, 2);
  assert.equal((await worker.fetch(staffRequest(`/media/site-photos/${id}/${first.asset_id}`), env)).status, 404);
  assert.equal(f.db.prepare('SELECT count(*) n FROM testimonial_revisions WHERE content_id=?').get(id)?.n, 2);
});

test('an uncertain branding upload retains its reservation and recovers the same object without a duplicate PUT', async t => {
  const now = Date.now(); const f = await staffFixture(now); t.after(f.close); f.db.exec(photoBudgets(now)); const login = await f.login();
  let puts = 0; let visible = false; let stored: Uint8Array | undefined; let options: R2PutOptions | undefined;
  const bucket = {
    put: async (_key: string, bytes: Uint8Array, opts: R2PutOptions) => { puts++; stored = bytes; options = opts; throw new Error('Acknowledgment lost'); },
    get: async () => visible ? { size: stored!.length, checksums: { sha256: Uint8Array.from(Buffer.from(String(options!.sha256), 'hex')).buffer }, httpMetadata: options!.httpMetadata, body: new ReadableStream({ start(c) { c.enqueue(stored); c.close(); } }) } : null,
  } as unknown as R2Bucket;
  const env = { ...staffEnv, DB: f.port as unknown as D1Database, MEDIA: bucket }; const edit = fields(login.csrf);
  const failed = await worker.fetch(post(editor, login.cookie, edit, pngPhoto()), env);
  assert.equal(failed.status, 503); assert.match(await failed.text(), /Check retained upload/);
  const reservation = () => f.db.prepare("SELECT reserved FROM usage_budgets WHERE id='media-r2-storage'").get()?.reserved;
  assert.equal(reservation(), pngPhoto().length);
  assert.equal((await worker.fetch(post(editor, login.cookie, edit, pngPhoto()), env)).status, 400); assert.equal(puts, 1);
  const recovery = `${editor}/recover/${edit.operation}`;
  const unknown = await worker.fetch(post(recovery, login.cookie, { csrf: login.csrf, operation: crypto.randomUUID() }), env);
  assert.equal(unknown.status, 200); assert.match(await unknown.text(), /remains unknown/); assert.equal(reservation(), pngPhoto().length);
  visible = true;
  const checked = await worker.fetch(post(recovery, login.cookie, { csrf: login.csrf, operation: crypto.randomUUID() }), env);
  assert.equal(checked.status, 200); assert.match(await checked.text(), /Image recovered/); assert.equal(reservation(), 0);
  const retained = f.db.prepare('SELECT asset_id,state FROM testimonial_uploads WHERE operation=?').get(edit.operation)!;
  assert.equal(retained.state, 'stored');
  assert.equal((await worker.fetch(post(editor, login.cookie, { ...edit, staged: String(retained.asset_id) }), env)).status, 303); assert.equal(puts, 1);
  const id = await sitePhotoId('site-brand', 'preview'); const url = `/media/site-photos/${id}/${retained.asset_id}`;
  const publicImage = await worker.fetch(staffRequest(url), env); assert.equal(publicImage.status, 200); assert.deepEqual(Buffer.from(await publicImage.arrayBuffer()), pngPhoto());
  assert.equal((await worker.fetch(post(editor, login.cookie, { csrf: login.csrf, operation: crypto.randomUUID(), version: '1', action: 'restore' }), env)).status, 303);
  assert.equal((await worker.fetch(staffRequest(url), env)).status, 404);
  assert.equal(f.db.prepare('SELECT state FROM testimonial_uploads WHERE operation=?').get(edit.operation)?.state, 'linked');
  assert.equal(f.db.prepare('SELECT count(*) n FROM assets WHERE id=?').get(String(retained.asset_id))?.n, 1);
  assert.equal(f.db.prepare('SELECT count(*) n FROM testimonial_revisions WHERE content_id=?').get(id)?.n, 2);
});
