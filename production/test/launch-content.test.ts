import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bookingTerms, cancellationTerms, privacyTerms } from '../src/booking-policy.ts';
import { renderPublicPage } from '../src/public-pages.ts';
import worker from '../src/index.ts';

test('FAQ, full policy and privacy use the identical approved terms', () => {
  const faq = renderPublicPage('/faq')!;
  const terms = renderPublicPage('/booking-terms')!;
  for (const policy of [bookingTerms, cancellationTerms]) {
    assert.ok(faq.includes(policy));
    assert.ok(terms.includes(policy));
  }
  assert.ok(faq.includes(privacyTerms));
  assert.ok(renderPublicPage('/privacy')!.includes(privacyTerms));
  assert.doesNotMatch(faq, /draft pending|pending business review|review-gated/);
});

test('live public information permits indexing while preview, forms and private routes stay noindex', async () => {
  const env = { APP_ENV: 'live', PROVIDER_MODE: 'disabled', ASSETS: { fetch: async () => new Response(null, { status: 404 }) } };
  for (const path of ['/', '/faq', '/privacy', '/merch']) assert.equal((await worker.fetch(new Request('https://example.invalid' + path), env)).headers.get('X-Robots-Tag'), 'index, follow');
  for (const path of ['/guide/login', '/private/full/hidden', '/book-a-trip/half-day']) assert.equal((await worker.fetch(new Request('https://example.invalid' + path), env)).headers.get('X-Robots-Tag'), 'noindex, nofollow');
  assert.equal((await worker.fetch(new Request('https://example.invalid/'), { ...env, APP_ENV: 'preview' })).headers.get('X-Robots-Tag'), 'noindex, nofollow');
  const robots = await worker.fetch(new Request('https://example.invalid/robots.txt'), env);
  assert.equal(robots.status, 200); assert.match(await robots.text(), /Allow: \/\nDisallow: \/guide/);
});

test('launch testimonial suppression hides stories and public photos without consulting storage', async () => {
  const env = { APP_ENV: 'live', PROVIDER_MODE: 'disabled', TESTIMONIALS_ENABLED: 'false', ASSETS: { fetch: async () => new Response(null, { status: 404 }) } };
  const page = await worker.fetch(new Request('https://example.invalid/testimonials?demo=1'), env);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Real stories. Coming soon/);
  const photo = await worker.fetch(new Request('https://example.invalid/media/testimonials/hidden/photo/hidden'), env);
  assert.equal(photo.status, 404);
});
