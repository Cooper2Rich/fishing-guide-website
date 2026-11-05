import { intakeCapacityAvailable } from './booking-store.ts';
import { managedIntakeSecret } from './intake-security.ts';
import type { RuntimeEnv } from './env.ts';
import type { AtomicDatabase } from './storage/repositories.ts';
import { atomicDatabaseForD1 } from './storage/repositories.ts';
import { privateIpHourDigest } from './storage/capacity.ts';
import { boundedFields, intakeBrowser } from './intake-http.ts';
import { validateRecommendation } from './domain/validation.ts';
import { acceptedRecommendation, privateRecommendation, saveRecommendation } from './recommendation-store.ts';
import { RECOMMENDATION_PATH, recommendationForm, recommendationReceiptPage } from './recommendation-form.ts';
import { layout } from './public-pages.ts';

const RECEIPT = '/recommendation-received';
export const isRecommendationFormPath = (path: string) => path === RECOMMENDATION_PATH;
const html = (body: string, status = 200, headers?: HeadersInit) => new Response(body, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', ...headers } });
const fallback = (message: string, status: number) => html(layout(RECOMMENDATION_PATH, 'Recommendation unavailable', `<section class="page-heading container"><h1>Let’s talk about your lake.</h1><p>${message}</p><a class="button button-primary" href="tel:+19032863878">Call Tyson at (903) 286-3878</a></section>`), status);
const unavailable = 'Online recommendations are temporarily unavailable. No recommendation has been accepted. Your corrections are preserved below; try again or call Tyson at (903) 286-3878.';

/** Offline database/time ports are never exposed by a runtime route. */
export async function recommendationRoute(request: Request, env: RuntimeEnv, dbPort?: AtomicDatabase, now = Date.now()): Promise<Response | null> {
  const url = new URL(request.url); const path = url.pathname;
  if (path !== RECOMMENDATION_PATH && path !== RECEIPT) return null;
  if (!['GET', 'HEAD', 'POST'].includes(request.method) || path === RECEIPT && request.method === 'POST') return html('Method unavailable.', 405, { Allow: path === RECEIPT ? 'GET, HEAD' : 'GET, HEAD, POST' });
  let secret = env.INTAKE_SECRET;
  if (!secret && env.MANAGED_INTAKE_ENABLED === 'true' && (dbPort || env.DB)) {
    try { secret = await managedIntakeSecret(dbPort ?? atomicDatabaseForD1(env.DB!), env.APP_ENV ?? '', now); } catch { secret = undefined; }
  }
  if (!secret || !/^[a-f0-9]{64,128}$/.test(secret) || !dbPort && !env.DB) return path === RECEIPT
    ? fallback('This private receipt is unavailable in this browser. Call Tyson with your saved reference.', 404)
    : html(recommendationForm({}, {}, '', 'Online recommendations are unavailable. Please call Tyson at (903) 286-3878.', false), request.method === 'POST' ? 503 : 200);
  const db = dbPort ?? atomicDatabaseForD1(env.DB!);
  const browser = intakeBrowser(request, secret);
  if (path === RECEIPT) {
    const reference = url.searchParams.get('reference') ?? '';
    const denied = () => fallback('This private receipt is unavailable in this browser. Call Tyson with your saved reference.', 404);
    if (!browser.validCookie || !/^REC-[a-f0-9-]{36}$/.test(reference)) return denied();
    try {
      const receipt = await privateRecommendation(db, reference, await browser.access(reference), now);
      return receipt ? html(recommendationReceiptPage(receipt)) : denied();
    } catch { return fallback('This private receipt is temporarily unavailable. Call Tyson with your saved reference.', 503); }
  }
  if (env.MANAGED_INTAKE_ENABLED === 'true' && request.method !== 'POST' && !await intakeCapacityAvailable(db, now)) return fallback('Online recommendations are temporarily unavailable. Please call Tyson at (903) 286-3878.', 200);
  if (request.method !== 'POST') return html(recommendationForm({}, {}, await browser.token(now)), 200, browser.cookieHeader);
  if (!browser.verifiedOrigin) return fallback('The recommendation could not be verified. Reload the form and try again.', 403);
  let fields: Record<string, string>;
  try { fields = await boundedFields(request); }
  catch { return fallback('The form was too large or malformed. Reload the form and try again.', 400); }
  const token = fields.intent ?? ''; const verified = await browser.verify(token);
  if (!verified) return fallback('The recommendation could not be verified. Reload the form and try again.', 403);
  const validated = validateRecommendation(fields);
  const redirect = (reference: string) => new Response(null, { status: 303, headers: { Location: `${RECEIPT}?reference=${reference}` } });
  try {
    const prior = await acceptedRecommendation(db, verified.intentHash);
    if (prior) return redirect(prior.reference);
    if (verified.expires < now || verified.expires > now + 2 * 60 * 60 * 1000) return fallback('This form expired. Reload it and try again.', 403);
    if (!validated.ok) return html(recommendationForm(validated.inputs, validated.errors, token), 422);
    const ip = request.headers.get('CF-Connecting-IP');
    if (!ip) return html(recommendationForm(validated.inputs, {}, token, unavailable), 503);
    const reference = `REC-${crypto.randomUUID()}`;
    const receipt = await saveRecommendation(db, validated.value, verified.intentHash,
      await privateIpHourDigest(ip, new TextEncoder().encode(secret), now), await browser.access(reference), reference, now);
    return redirect(receipt.reference);
  } catch (error) {
    const limited = error instanceof Error && /(?:IP|site) submission limit/.test(error.message);
    return html(recommendationForm(validated.inputs, validated.errors, token, limited
      ? 'The online request limit has been reached. No recommendation has been accepted. Try again later or call Tyson at (903) 286-3878.' : unavailable), limited ? 429 : 503);
  }
}
