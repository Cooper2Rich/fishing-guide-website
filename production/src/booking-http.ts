import { managedIntakeSecret } from './intake-security.ts';
import { CLOSED_READINESS, chicagoDate, currentReadiness, readinessContext } from './readiness.ts';
import type { Readiness } from './readiness.ts';
import type { RuntimeEnv } from './env.ts';
import { calculateQuote, createRequestQuote } from './domain/quotes.ts';
import type { PriceVersion, QuoteBreakdown } from './domain/quotes.ts';
import { serviceErrors } from './domain/services.ts';
import { validateBooking } from './domain/validation.ts';
import { atomicDatabaseForD1 } from './storage/repositories.ts';
import type { AtomicDatabase } from './storage/repositories.ts';
import { privateIpHourDigest } from './storage/capacity.ts';
import { acceptedReceipt, currentPrices, intakeCapacityAvailable, privateReceipt, saveBooking } from './booking-store.ts';
import { bookingForm, receiptPage, selectionFromInputs } from './booking-form.ts';
import { layout, renderPublicPage } from './public-pages.ts';

const PATHS = ['/book-a-trip/half-day', '/book-a-trip/full-day', '/book-a-trip/electronics-setup'];
export const isBookingFormPath = (path: string) => PATHS.includes(path);
export { digest } from './intake-http.ts';
import { boundedFields, intakeBrowser, same } from './intake-http.ts';
const html = (body: string, status = 200, headers?: HeadersInit) => new Response(body, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', ...headers } });
const unavailable = (status = 503, message = 'Online requests are unavailable. No request has been accepted. Please call Tyson at (903) 286-3878.') => html(layout('/book-a-trip', 'Request unavailable', `<section class="page-heading container"><h1>Let’s talk through your trip.</h1><p>${message}</p><a class="button button-primary" href="tel:+19032863878">Call Tyson at (903) 286-3878</a></section>`), status);

/** The optional database port is dependency injection for offline tests only.
 * Runtime routes never accept fault controls, identity bypasses or fixture flags. */
export async function bookingRoute(request: Request, env: RuntimeEnv, dbPort?: AtomicDatabase, now = Date.now()): Promise<Response | null> {
  const url = new URL(request.url); const path = url.pathname;
  if (!PATHS.includes(path) && path !== '/request-received') return null;
  if (!['GET', 'HEAD', 'POST'].includes(request.method) || path === '/request-received' && request.method === 'POST') return html('Method unavailable.', 405, { Allow: 'GET, HEAD' });
  let secret = env.INTAKE_SECRET;
  if (!secret && env.MANAGED_INTAKE_ENABLED === 'true' && (dbPort || env.DB)) {
    try { secret = await managedIntakeSecret(dbPort ?? atomicDatabaseForD1(env.DB!), env.APP_ENV ?? '', now); } catch { secret = undefined; }
  }
  if (!secret || !/^[a-f0-9]{64,128}$/.test(secret) || !dbPort && !env.DB) {
    let prices: PriceVersion | null = null;
    try { if (dbPort || env.DB) prices = await currentPrices(dbPort ?? atomicDatabaseForD1(env.DB!)); } catch { /* Keep static information readable without unverified rates. */ }
    return path === '/request-received' ? unavailable(404) : html(renderPublicPage(path, false, prices)!);
  }
  const db = dbPort ?? atomicDatabaseForD1(env.DB!);
  const browser = intakeBrowser(request, secret); const { validCookie, cookieHeader, access } = browser;
  if (path === '/request-received') {
    const ref = url.searchParams.get('reference') ?? '';
    if (!validCookie || !/^TR-[a-f0-9-]{36}$/.test(ref)) return unavailable(404, 'This private receipt is unavailable in this browser. Call Tyson with your saved reference.');
    const receipt = await privateReceipt(db, ref, await access(ref), now);
    return receipt ? html(receiptPage(receipt)) : unavailable(404, 'This private receipt is unavailable in this browser. Call Tyson with your saved reference.');
  }
  if (env.MANAGED_INTAKE_ENABLED === 'true' && request.method !== 'POST' && !await intakeCapacityAvailable(db, now)) {
    let prices: PriceVersion | null;
    try { prices = await currentPrices(db); } catch { prices = null; }
    return html(renderPublicPage(path, false, prices)!);
  }
  let readiness: Readiness = { id: CLOSED_READINESS, entries: [] };
  try { readiness = await currentReadiness(db); } catch { /* Seasonal fails closed; bass and electronics remain available. */ }
  const context = (date?: string) => ({ ...readinessContext(readiness, chicagoDate(now), date), requestOnly: true });
  const initial = { kind: path.endsWith('electronics-setup') ? 'electronics' : 'fishing', species: 'bass', lake: 'discussion',
    duration: path.endsWith('full-day') ? 'full-day' : 'half-day', partySize: '2', equipment: 'provided' };
  let inputs: Record<string, string> = initial; let token: string; let fields: Record<string, string>;
  let errors: Record<string, string> = {}; let notice = ''; let status = 200;
  if (request.method === 'POST') {
    if (!browser.verifiedOrigin) return unavailable(403, 'The request could not be verified. Reload the form and try again.');
    try { fields = await boundedFields(request); } catch { return unavailable(400, 'The form was too large or malformed. Reload the form and try again.'); }
    token = fields.intent ?? '';
    const verified = await browser.verify(token);
    if (!verified) return unavailable(403, 'The request could not be verified. Reload the form and try again.');
    const { intentHash, expires } = verified;
    const prior = await acceptedReceipt(db, intentHash);
    if (prior) return new Response(null, { status: 303, headers: { Location: `/request-received?reference=${prior.reference}` } });
    if (Number(expires) < now || Number(expires) > now + 2 * 60 * 60 * 1000) return unavailable(403, 'This form expired. Reload it and try again.');
    const validated = validateBooking(fields, { ...context(fields.date), today: chicagoDate(now) });
    inputs = { ...validated.inputs }; errors = { ...validated.errors };
    if (inputs.kind !== initial.kind) errors.kind = 'Choose the matching service form.';
    let prices: PriceVersion;
    try { prices = await currentPrices(db); } catch { return html(bookingForm(path, inputs, errors, token, '', undefined, 'Current rates are unavailable. Your corrections are preserved. No request has been accepted. Call Tyson at (903) 286-3878.', false, context(inputs.date)), 503); }
    let estimate: QuoteBreakdown | undefined;
    if (!Object.keys(serviceErrors(selectionFromInputs(inputs), context(inputs.date))).length) estimate = calculateQuote(selectionFromInputs(inputs), prices, context(inputs.date));
    const stamp = async (p: PriceVersion) => `${p.id}~${await browser.stamp(`estimate:${token}:${p.id}:${JSON.stringify(selectionFromInputs(inputs))}${inputs.species && inputs.species !== 'bass' ? `:${readiness.id}:${inputs.date}` : ''}`)}`;
    let estimateToken = estimate ? await stamp(prices) : '';
    if (fields.action === 'estimate') { notice = 'Review the updated trip estimate below. Your request has not been sent.'; status = Object.keys(errors).length ? 422 : 200; }
    else if (Object.keys(errors).length) { status = 422; }
    else if (!same(fields.estimate ?? '', estimateToken)) { notice = 'The rates, service selection or seasonal arrangements changed. Review the revised breakdown, then select Send request again to accept this estimate.'; status = 409; }
    else if (validated.ok) {
      const reference = `TR-${crypto.randomUUID()}`;
      const result = createRequestQuote(reference, 1, validated.value.selection, prices, prices.id, context(validated.value.preferredDate) as ReturnType<typeof context> & { date: string });
      if (!result.ok) throw new Error('Unexpected stale quote.');
      const ip = request.headers.get('CF-Connecting-IP');
      if (!ip) { notice = 'This form is temporarily unavailable. Your request has not been accepted. Call Tyson at (903) 286-3878.'; status = 503; }
      else try {
        const receipt = await saveBooking(db, validated.value, result.quote, intentHash,
          await privateIpHourDigest(ip, new TextEncoder().encode(secret), now), await access(reference), now, readiness.id);
        return new Response(null, { status: 303, headers: { Location: `/request-received?reference=${receipt.reference}` } });
      } catch (error) {
        let revised = prices;
        try { revised = await currentPrices(db); } catch { /* Preserve corrections during a full storage outage. */ }
        const previousReadiness = readiness.id;
        try { readiness = await currentReadiness(db); } catch { readiness = { id: CLOSED_READINESS, entries: [] }; }
        if (inputs.species !== 'bass' && inputs.kind === 'fishing' && (readiness.id !== previousReadiness || Object.keys(serviceErrors(validated.value.selection, context(inputs.date))).length)) {
          errors = { ...serviceErrors(validated.value.selection, context(inputs.date)) };
          estimate = Object.keys(errors).length ? undefined : calculateQuote(validated.value.selection, revised, context(inputs.date));
          estimateToken = estimate ? await stamp(revised) : '';
          notice = 'Seasonal readiness changed while you sent your request. Review the current dates and arrangements before sending again. Your request has not been accepted.';
          status = 409;
        } else if (error instanceof Error && /(?:IP|site) submission limit/.test(error.message)) {
          notice = 'The online request limit has been reached. Your request has not been accepted. Try again later or call Tyson at (903) 286-3878.';
          status = 429;
        } else if (revised.id !== prices.id) {
          estimate = calculateQuote(validated.value.selection, revised, context(inputs.date));
          estimateToken = await stamp(revised);
          notice = 'The rates changed while you sent your request. Review the revised breakdown, then select Send request again to accept this estimate. Your request has not been accepted.';
          status = 409;
        } else {
          notice = 'Online requests are temporarily unavailable. Your request has not been accepted. Your corrections are preserved below; try again or call Tyson at (903) 286-3878.'; status = 503;
        }
      }
    }
    return html(bookingForm(path, inputs, errors, token, estimateToken, estimate, notice, true, context(inputs.date)), status);
  }
  token = await browser.token(now);
  if (initial.kind === 'fishing') {
    const species = url.searchParams.get('type'); const lake = url.searchParams.get('lake');
    if (species && ['bass', 'crappie', 'white-bass-hybrids'].includes(species)) inputs.species = species;
    if (lake && ['lake-athens', 'purtis-creek', 'cedar-creek', 'discussion'].includes(lake)) inputs.lake = lake;
    errors = { ...serviceErrors(selectionFromInputs(inputs), context(inputs.date)) };
    if (inputs.species !== 'bass' && context().seasonalWindows?.some(w => w.species === inputs.species && (inputs.lake === 'discussion' || w.lake === inputs.lake)) && !errors.lake && !errors.duration) { delete errors.species; errors.date = 'Choose a preferred date within the seasonal dates below, then update your estimate.'; }
    if (species && !['bass', 'crappie', 'white-bass-hybrids'].includes(species) || lake && !['lake-athens', 'purtis-creek', 'cedar-creek', 'discussion'].includes(lake)) notice = 'That link did not contain an offered service selection. Choose a listed option below; other waters require a feasibility discussion.';
  }
  let prices: PriceVersion;
  try { prices = await currentPrices(db); } catch { return html(bookingForm(path, inputs, errors, token, '', undefined, 'Current rates are unavailable. Call Tyson at (903) 286-3878 for current rates and arrangements.', false, context(inputs.date)), 503, cookieHeader); }
  const estimate = Object.keys(errors).length ? undefined : calculateQuote(selectionFromInputs(inputs), prices, context(inputs.date));
  const estimateToken = estimate ? `${prices.id}~${await browser.stamp(`estimate:${token}:${prices.id}:${JSON.stringify(selectionFromInputs(inputs))}${inputs.species && inputs.species !== 'bass' ? `:${readiness.id}:${inputs.date}` : ''}`)}` : '';
  return html(bookingForm(path, inputs, errors, token, estimateToken, estimate, notice, true, context(inputs.date)), 200, cookieHeader);
}
