import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';

const run = promisify(execFile);
test('real workerd Google transport accept bounded success and reject redirects without a second hop', { timeout: 120_000 }, async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tyson-provider-runtime-'));
  let runtime: Miniflare | undefined;
  try {
    const root = fileURLToPath(new URL('..', import.meta.url));
    await writeFile(join(directory, 'wrangler.json'), JSON.stringify({ name: 'provider-runtime-regression',
      main: resolve(root, 'test/provider-runtime-fixture.ts'), compatibility_date: '2026-10-19' }));
    await run(process.execPath, [resolve(root, 'node_modules/wrangler/bin/wrangler.js'), 'deploy',
      '--config', join(directory, 'wrangler.json'), '--dry-run', '--outdir', directory],
    { cwd: root, env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CLOUDFLARE_CF_FETCH_ENABLED: 'false', CI: 'true' }, timeout: 90_000 });
    const { publicKey, privateKey } = await generateKeyPair('RS256', { extractable: true });
    const jwk = { ...await exportJWK(publicKey), kid: 'runtime-key', alg: 'RS256', use: 'sig' };
    const token = await new SignJWT({ nonce: 'runtime-nonce' }).setProtectedHeader({ alg: 'RS256', kid: 'runtime-key' })
      .setSubject('runtime-subject').setIssuer('https://accounts.google.com').setAudience('runtime-audience')
      .setIssuedAt().setExpirationTime('5m').sign(privateKey);
    const payload = { keys: [jwk] };
    let redirect = false;
    const requests: { host: string; authorization: string | null }[] = [];
    runtime = new Miniflare(convertV4MiniflareOptions({ modules: true,
      script: await readFile(join(directory, 'provider-runtime-fixture.js'), 'utf8'),
      cf: false,
      outboundService: (request: Request) => {
        const host = new URL(request.url).hostname;
        requests.push({ host, authorization: request.headers.get('Authorization') });
        // The target is deliberately reachable with a valid-looking success payload.
        // Following the redirect must fail the hop-count assertion, even if credentials are stripped.
        if (host === 'redirect-target.example') return Response.json(payload);
        assert.ok(host === 'www.googleapis.com', 'Unexpected outbound host.');
        return redirect ? new Response(null, { status: 302, headers: { Location: 'https://redirect-target.example/success' } })
          : Response.json(payload, { headers: { 'Cache-Control': 'max-age=300' } });
      },
    }));
    const provider = 'google';
      for (const redirected of [false, true]) {
        redirect = redirected; requests.length = 0;
        const response = await runtime.dispatchFetch('https://runtime.example/' + provider, { headers: { 'X-Test-Token': token } });
        assert.equal(response.status, redirected ? 502 : 200, provider + (redirected ? ' redirect' : ' success'));
        assert.deepEqual(await response.json(), { accepted: !redirected });
        assert.equal(requests.length, 1, provider + ' must make exactly one request');
        assert.notEqual(requests[0]?.host, 'redirect-target.example');
        assert.equal(requests.filter(request => request.host === 'redirect-target.example' && request.authorization).length, 0);
      }
  } finally {
    await runtime?.dispose();
    await rm(directory, { recursive: true, force: true });
  }
});
