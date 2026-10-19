import type { RuntimeEnv } from './env.ts';
import { calculateQuote, createRequestQuote } from './domain/quotes.ts';
import type { PriceVersion, QuoteBreakdown } from './domain/quotes.ts';
import { serviceErrors } from './domain/services.ts';
import { validateBooking } from './domain/validation.ts';
import { atomicDatabaseForD1 } from './storage/repositories.ts';
import type { AtomicDatabase } from './storage/repositories.ts';
import { privateIpHourDigest } from './storage/capacity.ts';
import { acceptedReceipt, currentPrices, privateReceipt, saveBooking } from './booking-store.ts';
import { bookingForm, receiptPage, selectionFromInputs } from './booking-form.ts';
import { layout, renderPublicPage } from './public-pages.ts';

const PATHS = ['/book-a-trip/half-day', '/book-a-trip/full-day', '/book-a-trip/electronics-setup'];
export const isBookingFormPath = (path: string) => PATHS.includes(path);
const COOKIE = 'tro_intake';
const hex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));
export async function digest(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text))));
}
function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0; for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
const html = (body: string, status = 200, headers?: HeadersInit) => new Response(body, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', ...headers } });
const unavailable = (status = 503, message = 'Online requests are unavailable. No request has been accepted. Please call Tyson at (903) 286-3878.') => html(layout('/book-a-trip', 'Request unavailable', `<section class="page-heading container"><h1>Let’s talk through your trip.</h1><p>${message}</p><a class="button button-primary" href="tel:+19032863878">Call Tyson at (903) 286-3878</a></section>`), status);
function today(now: number): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  return ['year', 'month', 'day'].map(key => parts.find(p => p.type === key)?.value).join('-');
}
async function boundedFields(request: Request): Promise<Record<string, string>> {
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/x-www-form-urlencoded') throw new Error('Invalid body.');
  if (Number(request.headers.get('content-length') ?? '0') > 65536) throw new Error('Body too large.');
  const reader = request.body?.getReader();
  if (!reader) throw new Error('Missing body.');
  const chunks: Uint8Array[] = []; let length = 0;
  for (;;) {
    const { value, done } = await reader.read(); if (done) break;
    length += value.byteLength; if (length > 65536) { await reader.cancel(); throw new Error('Body too large.'); } chunks.push(value);
  }
  const all = new Uint8Array(length); let offset = 0;
  for (const chunk of chunks) { all.set(chunk, offset); offset += chunk.length; }
  const params = new URLSearchParams(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(all));
  const fields: Record<string, string> = {};
  for (const [key, value] of params) {
    if (Object.hasOwn(fields, key) || key.length > 40 || Object.keys(fields).length >= 24) throw new Error('Ambiguous body.');
    fields[key] = value;
  }
  return fields;
}

/** The optional database port is dependency injection for offline tests only.
 * Runtime routes never accept fault controls, identity bypasses or fixture flags. */
export async function bookingRoute(request: Request, env: RuntimeEnv, dbPort?: AtomicDatabase, now = Date.now()): Promise<Response | null> {
  const url = new URL(request.url); const path = url.pathname;
  if (!PATHS.includes(path) && path !== '/request-received') return null;
  if (!['GET', 'HEAD', 'POST'].includes(request.method) || path === '/request-received' && request.method === 'POST') return html('Method unavailable.', 405, { Allow: 'GET, HEAD' });
  const secret = env.INTAKE_SECRET;
  if (!secret || !/^[a-f0-9]{64,128}$/.test(secret) || !dbPort && !env.DB) return path === '/request-received' ? unavailable(404) : html(renderPublicPage(path)!);
  const db = dbPort ?? atomicDatabaseForD1(env.DB!);
  const cookie = request.headers.get('Cookie')?.split(';').map(p => p.trim()).find(p => p.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) ?? '';
  const validCookie = /^[a-f0-9]{64}$/.test(cookie);
  const browser = validCookie ? cookie : random();
  const cookieHeader = { 'Set-Cookie': `${COOKIE}=${browser}; Path=/; HttpOnly; SameSite=Strict; Max-Age=86400${url.protocol === 'https:' ? '; Secure' : ''}` };
  const access = (reference: string) => digest(secret, `receipt:${browser}:${reference}`);
  if (path === '/request-received') {
    const ref = url.searchParams.get('reference') ?? '';
    if (!validCookie || !/^TR-[a-f0-9-]{36}$/.test(ref)) return unavailable(404, 'This private receipt is unavailable in this browser. Call Tyson with your saved reference.');
    const receipt = await privateReceipt(db, ref, await access(ref), now);
    return receipt ? html(receiptPage(receipt)) : unavailable(404, 'This private receipt is unavailable in this browser. Call Tyson with your saved reference.');
  }
  const initial = { kind: path.endsWith('electronics-setup') ? 'electronics' : 'fishing', species: 'bass', lake: 'discussion',
    duration: path.endsWith('full-day') ? 'full-day' : 'half-day', partySize: '2', equipment: 'provided' };
  let inputs: Record<string, string> = initial; let token: string; let fields: Record<string, string>;
  let errors: Record<string, string> = {}; let notice = ''; let status = 200;
  if (request.method === 'POST') {
    if (request.headers.get('Origin') !== url.origin || request.headers.get('Sec-Fetch-Site') === 'cross-site' || !validCookie) return unavailable(403, 'The request could not be verified. Reload the form and try again.');
    try { fields = await boundedFields(request); } catch { return unavailable(400, 'The form was too large or malformed. Reload the form and try again.'); }
    token = fields.intent ?? '';
    const [intent = '', expires = '', signature = ''] = token.split('.');
    if (!/^[a-f0-9]{64}$/.test(intent) || !/^\d{13}$/.test(expires) || !same(signature, await digest(secret, `form:${browser}:${path}:${intent}:${expires}`))) return unavailable(403, 'The request could not be verified. Reload the form and try again.');
    const intentHash = await digest(secret, `intent:${browser}:${intent}`);
    const prior = await acceptedReceipt(db, intentHash);
    if (prior) return new Response(null, { status: 303, headers: { Location: `/request-received?reference=${prior.reference}` } });
    if (Number(expires) < now || Number(expires) > now + 2 * 60 * 60 * 1000) return unavailable(403, 'This form expired. Reload it and try again.');
    const validated = validateBooking(fields, { today: today(now) });
    inputs = { ...validated.inputs }; errors = { ...validated.errors };
    if (inputs.kind !== initial.kind) errors.kind = 'Choose the matching service form.';
    const prices = await currentPrices(db);
    let estimate: QuoteBreakdown | undefined;
    if (!Object.keys(serviceErrors(selectionFromInputs(inputs))).length) estimate = calculateQuote(selectionFromInputs(inputs), prices);
    const stamp = async (p: PriceVersion) => `${p.id}~${await digest(secret, `estimate:${browser}:${token}:${p.id}:${JSON.stringify(selectionFromInputs(inputs))}`)}`;
    let estimateToken = estimate ? await stamp(prices) : '';
    if (fields.action === 'estimate') { notice = 'Review the updated trip estimate below. Your request has not been sent.'; status = Object.keys(errors).length ? 422 : 200; }
    else if (Object.keys(errors).length) { status = 422; }
    else if (!same(fields.estimate ?? '', estimateToken)) { notice = 'The rates or service selection changed. Review the revised breakdown, then select Send request again to accept this estimate.'; status = 409; }
    else if (validated.ok) {
      const reference = `TR-${crypto.randomUUID()}`;
      const result = createRequestQuote(reference, 1, validated.value.selection, prices, prices.id, { date: validated.value.preferredDate });
      if (!result.ok) throw new Error('Unexpected stale quote.');
      const ip = request.headers.get('CF-Connecting-IP');
      if (!ip) { notice = 'This form is temporarily unavailable. Your request has not been accepted. Call Tyson at (903) 286-3878.'; status = 503; }
      else try {
        const receipt = await saveBooking(db, validated.value, result.quote, intentHash,
          await privateIpHourDigest(ip, new TextEncoder().encode(secret), now), await access(reference), now);
        return new Response(null, { status: 303, headers: { Location: `/request-received?reference=${receipt.reference}` } });
      } catch (error) {
        let revised = prices;
        try { revised = await currentPrices(db); } catch { /* Preserve corrections during a full storage outage. */ }
        if (error instanceof Error && /(?:IP|site) submission limit/.test(error.message)) {
          notice = 'The online request limit has been reached. Your request has not been accepted. Try again later or call Tyson at (903) 286-3878.';
          status = 429;
        } else if (revised.id !== prices.id) {
          estimate = calculateQuote(validated.value.selection, revised);
          estimateToken = await stamp(revised);
          notice = 'The rates changed while you sent your request. Review the revised breakdown, then select Send request again to accept this estimate. Your request has not been accepted.';
          status = 409;
        } else {
          notice = 'Online requests are temporarily unavailable. Your request has not been accepted. Your corrections are preserved below; try again or call Tyson at (903) 286-3878.'; status = 503;
        }
      }
    }
    return html(bookingForm(path, inputs, errors, token, estimateToken, estimate, notice), status);
  }
  const intent = random(); const expires = String(now + 2 * 60 * 60 * 1000);
  token = `${intent}.${expires}.${await digest(secret, `form:${browser}:${path}:${intent}:${expires}`)}`;
  if (initial.kind === 'fishing') {
    const species = url.searchParams.get('type'); const lake = url.searchParams.get('lake');
    if (species && ['bass', 'crappie', 'white-bass-hybrids'].includes(species)) inputs.species = species;
    if (lake && ['lake-athens', 'purtis-creek', 'cedar-creek', 'discussion'].includes(lake)) inputs.lake = lake;
    errors = { ...serviceErrors(selectionFromInputs(inputs)) };
    if (species && !['bass', 'crappie', 'white-bass-hybrids'].includes(species) || lake && !['lake-athens', 'purtis-creek', 'cedar-creek', 'discussion'].includes(lake)) notice = 'That link did not contain an offered service selection. Choose a listed option below; other waters require a feasibility discussion.';
  }
  const prices = await currentPrices(db);
  const estimate = Object.keys(errors).length ? undefined : calculateQuote(selectionFromInputs(inputs), prices);
  const estimateToken = estimate ? `${prices.id}~${await digest(secret, `estimate:${browser}:${token}:${prices.id}:${JSON.stringify(selectionFromInputs(inputs))}`)}` : '';
  return html(bookingForm(path, inputs, errors, token, estimateToken, estimate, notice), 200, cookieHeader);
}
