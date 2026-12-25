/** Shared anonymous intake boundary. No client-provided identity or fault controls. */
const COOKIE = 'tro_intake';
const hex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));
export async function digest(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text))));
}
export function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0; for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
export function intakeBrowser(request: Request, secret: string) {
  const url = new URL(request.url);
  const cookie = request.headers.get('Cookie')?.split(';').map(p => p.trim()).find(p => p.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) ?? '';
  const validCookie = /^[a-f0-9]{64}$/.test(cookie);
  const browser = validCookie ? cookie : random();
  const signature = (intent: string, expires: string) => digest(secret, `form:${browser}:${url.pathname}:${intent}:${expires}`);
  return {
    validCookie,
    cookieHeader: { 'Set-Cookie': `${COOKIE}=${browser}; Path=/; HttpOnly; SameSite=Strict; Max-Age=86400${url.protocol === 'https:' ? '; Secure' : ''}` },
    verifiedOrigin: request.headers.get('Origin') === url.origin && request.headers.get('Sec-Fetch-Site') !== 'cross-site' && validCookie,
    access: (reference: string) => digest(secret, `receipt:${browser}:${reference}`),
    stamp: (value: string) => digest(secret, `${browser}:${value}`),
    async token(now: number) {
      const intent = random(); const expires = String(now + 2 * 60 * 60 * 1000);
      return `${intent}.${expires}.${await signature(intent, expires)}`;
    },
    async verify(token: string) {
      const parts = token.split('.'); const [intent = '', expires = '', signed = ''] = parts;
      if (parts.length !== 3 || !/^[a-f0-9]{64}$/.test(intent) || !/^\d{13}$/.test(expires) || !same(signed, await signature(intent, expires))) return null;
      return { intentHash: await digest(secret, `intent:${browser}:${intent}`), expires: Number(expires) };
    },
  };
}
export async function boundedFields(request: Request, maxFields = 24): Promise<Record<string, string>> {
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
  const body = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(all);
  // URLSearchParams is intentionally forgiving; intake must reject broken percent
  // encoding/UTF-8 instead of silently changing a customer's original text.
  for (const component of body.split(/[&=]/)) decodeURIComponent(component.replaceAll('+', ' '));
  const params = new URLSearchParams(body);
  const fields: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const [key, value] of params) {
    if (Object.hasOwn(fields, key) || key.length > 40 || Object.keys(fields).length >= maxFields) throw new Error('Ambiguous body.');
    fields[key] = value;
  }
  return fields;
}
