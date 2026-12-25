import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { URL as NodeURL } from 'node:url';
import { LOGIN_COOKIE } from '../src/staff-auth.ts';
import { staffRoute } from '../src/staff-http.ts';
import { workspaceRoute } from '../src/workspace-http.ts';
import { staffEnv, staffFixture, staffRequest } from './staff-fixture.ts';

test('Google callback enters the workspace after the real authentication and workspace redirect chain', async t => {
  const f = await staffFixture(); t.after(f.close);
  const login = (await staffRoute(staffRequest('/guide/login'), staffEnv, f.deps))!;
  const body = await login.text();
  const nonce = /data-nonce="([a-f0-9]+)"/.exec(body)![1]!;
  const csrf = /data-csrf="([a-f0-9]+)"/.exec(body)![1]!;
  const loginCookie = login.headers.getSetCookie().find(value => value.startsWith(LOGIN_COOKIE + '='))!.split(';')[0]!;
  const styleNonce = /data-style-nonce="([a-f0-9]{32})"/.exec(body)![1]!;
  const target = { dataset: { client: staffEnv.GOOGLE_CLIENT_ID, nonce, csrf, styleNonce } };
  const status = { textContent: '' };
  const loader: { nonce?: string; onload?: () => void; onerror?: () => void } = {};
  let callback: ((value: { credential: string }) => Promise<void>) | undefined;
  const navigations: string[] = []; const chain: string[] = [];
  let resultOverride: Response | undefined;
  runInNewContext(readFileSync(new NodeURL('../dist/worker-assets/assets/staff-auth.js', import.meta.url), 'utf8'), {
    document: {
      getElementById: (id: string) => id === 'staff-sign-in' ? target : status,
      createElement: () => loader,
      head: { append: () => {} },
    },
    window: {
      google: { accounts: { id: {
        initialize: (options: { callback: typeof callback }) => { callback = options.callback; },
        renderButton: () => {},
      } } },
      location: { origin: 'https://preview.invalid', assign: (url: string) => navigations.push(url) },
    },
    URL, URLSearchParams,
    fetch: async (path: string, options: RequestInit) => {
      assert.equal(path, '/guide/auth/google'); assert.equal(options.redirect, 'follow');
      if (resultOverride) return resultOverride;
      const original = staffRequest(path, loginCookie, 'POST');
      const request = new Request(original, { ...options, headers: { ...Object.fromEntries(original.headers), ...Object.fromEntries(new Headers(options.headers)) } });
      let response = (await staffRoute(request, staffEnv, f.deps))!;
      chain.push(path + ':' + response.status);
      let cookies = response.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
      let destination = new URL(path, 'https://preview.invalid');
      while (response.status === 303) {
        destination = new URL(response.headers.get('Location')!, destination);
        response = (await workspaceRoute(staffRequest(destination.pathname, cookies), staffEnv, f.deps))!;
        chain.push(destination.pathname + ':' + response.status);
        cookies += '; ' + response.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
      }
      Object.defineProperty(response, 'url', { value: destination.href });
      return response;
    },
  });
  assert.equal(loader.nonce, styleNonce);
  loader.onload!(); assert.ok(callback);
  await callback({ credential: await f.issue(nonce) });
  assert.deepEqual(chain, ['/guide/auth/google:303', '/guide:303', '/guide/requests:200']);
  assert.equal(f.db.prepare('SELECT count(*) n FROM sessions').get()!.n, 1);
  assert.deepEqual(navigations, ['/guide/requests']);
  assert.doesNotMatch(status.textContent, /could not be verified/);
  for (const [url, httpStatus] of [
    ['https://preview.invalid/guide/requests', 403],
    ['https://preview.invalid/guide/login?expired=1', 200],
    ['https://untrusted.invalid/guide/requests', 200],
  ] as const) {
    resultOverride = new Response('', { status: httpStatus });
    Object.defineProperty(resultOverride, 'url', { value: url });
    navigations.length = 0;
    await callback({ credential: 'synthetic-rejected-result' });
    assert.deepEqual(navigations, []);
    assert.match(status.textContent, /could not be verified/);
  }
});
