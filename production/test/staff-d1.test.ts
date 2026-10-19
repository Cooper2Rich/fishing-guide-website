import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import { test } from 'node:test';
import { getPlatformProxy, unstable_splitSqlQuery as splitSqlQuery } from 'wrangler';
import { atomicDatabaseForD1 } from '../src/storage/repositories.ts';
import { LOGIN_COOKIE, STAFF_COOKIE, CSRF_COOKIE, hashToken, loginChallenge, requireAdmin, signIn, signOutBrowser } from '../src/staff-auth.ts';
import { STAFF_NOW, staffEnv, staffFixture, staffRequest } from './staff-fixture.ts';

test('actual isolated D1 grants one concurrent challenge winner, audits atomically and revokes durably', async t => {
  process.env.WRANGLER_SEND_METRICS = 'false'; process.env.CLOUDFLARE_CF_FETCH_ENABLED = 'false';
  const platform = await getPlatformProxy<{ DB: D1Database }>({ configPath: fileURLToPath(new URL('../wrangler.jsonc', import.meta.url)),
    environment: 'preview', persist: false, remoteBindings: false, envFiles: [] });
  t.after(platform.dispose); const db = platform.env.DB; const port = atomicDatabaseForD1(db);
  const directory = new URL('../migrations/', import.meta.url);
  for (const name of readdirSync(directory).filter(name => name.endsWith('.sql')).sort()) {
    await db.batch(splitSqlQuery(readFileSync(new URL(name, directory), 'utf8')).map(sql => db.prepare(sql)));
  }
  const f = await staffFixture(); t.after(f.close);
  for (const role of ['tyson', 'cooper']) await db.prepare('INSERT INTO administrators(id, google_subject, role, created_at) VALUES (?, ?, ?, ?)')
    .bind(role === 'tyson' ? 'owner-fixture' : 'admin-fixture', role === 'tyson' ? staffEnv.GOOGLE_TYSON_SUBJECT! : staffEnv.GOOGLE_COOPER_SUBJECT!, role, STAFF_NOW).run();
  const c = await loginChallenge(staffRequest(), port, STAFF_NOW); const credential = await f.issue(c.nonce);
  const request = staffRequest('/guide/auth/google', `${LOGIN_COOKIE}=${c.cookie}`, 'POST'); const deps = { ...f.deps, db: port };
  const results = await Promise.allSettled([signIn(request, staffEnv, { ...c, credential }, deps), signIn(request, staffEnv, { ...c, credential }, deps)]);
  const wins = results.filter(result => result.status === 'fulfilled'); assert.equal(wins.length, 1);
  assert.equal((await db.prepare('SELECT count(*) n FROM sessions').first<{ n: number }>())!.n, 1);
  assert.equal((await db.prepare('SELECT count(*) n FROM audit_entries').first<{ n: number }>())!.n, 1);
  const winner = wins[0]!; assert.equal(winner.status, 'fulfilled'); if (winner.status !== 'fulfilled') return;
  const signed = winner.value; const cookie = `${STAFF_COOKIE}=${signed.token}; ${CSRF_COOKIE}=${signed.csrf}`;
  await requireAdmin(staffRequest('/guide', cookie), staffEnv, '', deps);
  // Logout still revokes with provider activation/configuration removed.
  await signOutBrowser(staffRequest('/guide/logout', cookie, 'POST'), { ...staffEnv, GOOGLE_AUTH_ENABLED: 'false', GOOGLE_CLIENT_ID: '' }, signed.csrf, deps);
  assert.equal((await db.prepare('SELECT revoked_at FROM sessions WHERE token_hash = ?').bind(await hashToken(signed.token)).first<{ revoked_at: number }>())!.revoked_at, STAFF_NOW);
  await assert.rejects(() => requireAdmin(staffRequest('/guide', cookie), staffEnv, '', deps));
  assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results, []);
});
