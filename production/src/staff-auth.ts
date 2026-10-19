import type { RuntimeEnv } from './env.ts';
import { googleAuthConfigured } from './config.ts';
import { atomicDatabaseForD1 } from './storage/repositories.ts';
import type { AtomicDatabase } from './storage/repositories.ts';
import type { AdministratorRow, SessionRow } from './storage/records.ts';
import { verifyGoogleIdentity } from './google-identity.ts';

export const STAFF_COOKIE = '__Host-guide-session';
export const CSRF_COOKIE = '__Host-guide-csrf';
export const LOGIN_COOKIE = '__Host-guide-login';
export const SESSION_AGE = 8 * 60 * 60 * 1000;
export const IDLE_AGE = 30 * 60 * 1000;
export const RECENT_AGE = 10 * 60 * 1000;
export const randomToken = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('');
export const hashToken = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))), b => b.toString(16).padStart(2, '0')).join('');
export const staffCookie = (name: string, value: string, seconds: number) => `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${seconds}`;
export function readStaffCookie(request: Request, name: string): string {
  const matches = (request.headers.get('Cookie') ?? '').split(';').map(part => part.trim()).filter(part => part.startsWith(name + '='));
  const value = matches.length === 1 ? matches[0]!.slice(name.length + 1) : '';
  return /^[a-f0-9]{64}$/.test(value) ? value : '';
}

/** Null Origin is allowed only for browser-proven same-origin navigation plus
 * the caller's hashed CSRF secret; no-referrer stays enabled on private pages. */
export function staffOrigin(request: Request): boolean {
  const site = request.headers.get('Sec-Fetch-Site'); const origin = request.headers.get('Origin');
  return site !== 'cross-site' && (origin === new URL(request.url).origin || origin === 'null' && site === 'same-origin');
}
export class StaffAuthError extends Error {
  readonly status: number;
  constructor(status: number) { super('Staff access unavailable.'); this.status = status; }
}
export interface AuthDependencies {
  db?: AtomicDatabase;
  now?: number;
  verify?: typeof verifyGoogleIdentity;
}
export async function staffSetup(env: RuntimeEnv, deps: AuthDependencies = {}) {
  const client = env.GOOGLE_CLIENT_ID; const tyson = env.GOOGLE_TYSON_SUBJECT; const cooper = env.GOOGLE_COOPER_SUBJECT;
  if (!googleAuthConfigured(env) || !client || !/^[A-Za-z0-9_-]{1,200}\.apps\.googleusercontent\.com$/.test(client)
    || !tyson || !cooper || !/^[A-Za-z0-9_-]{1,255}$/.test(tyson) || !/^[A-Za-z0-9_-]{1,255}$/.test(cooper)
    || tyson === cooper || !deps.db && !env.DB) throw new StaffAuthError(503);
  const db = deps.db ?? atomicDatabaseForD1(env.DB!);
  const { results } = await db.prepare('SELECT * FROM administrators WHERE enabled = 1 AND google_subject IN (?, ?) LIMIT 2').bind(tyson, cooper).all<AdministratorRow>();
  const owner = results.find(row => row.google_subject === tyson && row.role === 'tyson');
  const admin = results.find(row => row.google_subject === cooper && row.role === 'cooper');
  if (!owner || !admin) throw new StaffAuthError(503);
  return { db, client, administrators: [owner, admin] };
}
export type StaffActor = Readonly<{ id: string; role: 'tyson' | 'cooper'; authenticatedAt: number; csrf: string; tokenHash: string }>;

/** Reuse on EVERY protected endpoint. Unsafe methods require Origin and CSRF.
 * The optional dependencies are internal test ports, never RuntimeEnv switches. */
export async function requireAdmin(request: Request, env: RuntimeEnv, csrf = '', deps: AuthDependencies = {}): Promise<StaffActor> {
  const { db, administrators } = await staffSetup(env, deps); const now = deps.now ?? Date.now();
  const token = readStaffCookie(request, STAFF_COOKIE); if (!token) throw new StaffAuthError(401);
  const tokenHash = await hashToken(token);
  const row = await db.prepare('SELECT * FROM sessions WHERE token_hash = ?').bind(tokenHash).first<SessionRow>();
  const admin = administrators.find(a => a.id === row?.administrator_id);
  if (!row || !admin || row.revoked_at !== null || row.expires_at <= now || row.last_seen_at + IDLE_AGE <= now
    || row.authenticated_at > now || row.created_at > now) throw new StaffAuthError(401);
  const cookieCsrf = readStaffCookie(request, CSRF_COOKIE);
  if (!cookieCsrf || await hashToken(cookieCsrf) !== row.csrf_hash) throw new StaffAuthError(401);
  if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && (!staffOrigin(request) || csrf !== cookieCsrf)) throw new StaffAuthError(403);
  const touched = await db.prepare(`UPDATE sessions SET last_seen_at = MAX(last_seen_at, ?) WHERE token_hash = ?
    AND revoked_at IS NULL AND expires_at > ? AND last_seen_at > ?`).bind(now, tokenHash, now, now - IDLE_AGE).run();
  if (touched.meta.changes !== 1) throw new StaffAuthError(401);
  return { id: admin.id, role: admin.role, authenticatedAt: row.authenticated_at, csrf: cookieCsrf, tokenHash };
}
export async function requireTyson(request: Request, env: RuntimeEnv, csrf = '', deps: AuthDependencies = {}): Promise<StaffActor> {
  const actor = await requireAdmin(request, env, csrf, deps);
  if (actor.role !== 'tyson') throw new StaffAuthError(403);
  return actor;
}
export async function requireRecent(request: Request, env: RuntimeEnv, csrf = '', deps: AuthDependencies = {}): Promise<StaffActor> {
  const actor = await requireAdmin(request, env, csrf, deps);
  if ((deps.now ?? Date.now()) - actor.authenticatedAt >= RECENT_AGE) throw new StaffAuthError(428);
  return actor;
}

export async function loginChallenge(request: Request, db: AtomicDatabase, now: number) {
  const cookie = randomToken(); const nonce = randomToken(); const csrf = randomToken();
  await db.batch([
    db.prepare('DELETE FROM staff_login_challenges WHERE cookie_hash IN (SELECT cookie_hash FROM staff_login_challenges WHERE expires_at <= ? ORDER BY expires_at LIMIT 100)').bind(now),
    db.prepare('DELETE FROM staff_login_challenges WHERE cookie_hash = ?').bind(await hashToken(readStaffCookie(request, LOGIN_COOKIE))),
    db.prepare('INSERT INTO staff_login_challenges(cookie_hash, nonce_hash, csrf_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
      .bind(await hashToken(cookie), await hashToken(nonce), await hashToken(csrf), now, now + RECENT_AGE),
  ]);
  return { cookie, nonce, csrf };
}

/** A verified subject can only select an already provisioned administrator.
 * A signed Google email, hosted domain or browser-supplied role grants nothing. */
export async function signIn(request: Request, env: RuntimeEnv, fields: Record<string, string>, deps: AuthDependencies = {}) {
  const { db, client, administrators } = await staffSetup(env, deps); const now = deps.now ?? Date.now();
  if (!staffOrigin(request)) throw new StaffAuthError(403);
  const cookie = readStaffCookie(request, LOGIN_COOKIE); const { csrf = '', nonce = '', credential = '' } = fields;
  if (!cookie || !/^[a-f0-9]{64}$/.test(csrf) || !/^[a-f0-9]{64}$/.test(nonce) || !credential || credential.length > 16384) throw new StaffAuthError(403);
  const cookieHash = await hashToken(cookie); const csrfHash = await hashToken(csrf); const nonceHash = await hashToken(nonce);
  const challenge = await db.prepare(`SELECT cookie_hash FROM staff_login_challenges WHERE cookie_hash = ? AND csrf_hash = ? AND nonce_hash = ?
    AND consumed_at IS NULL AND expires_at > ? AND created_at <= ?`).bind(cookieHash, csrfHash, nonceHash, now, now).first();
  if (!challenge) throw new StaffAuthError(403);
  let subject: string;
  try { subject = await (deps.verify ?? verifyGoogleIdentity)(credential, client, nonce, now); }
  catch { throw new StaffAuthError(401); }
  const admin = administrators.find(a => a.google_subject === subject); if (!admin) throw new StaffAuthError(403);
  const token = randomToken(); const sessionCsrf = randomToken(); const tokenHash = await hashToken(token);
  const operation = crypto.randomUUID();
  await db.batch([
    db.prepare(`INSERT INTO sessions(token_hash, administrator_id, csrf_hash, created_at, authenticated_at, last_seen_at, expires_at)
      SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM staff_login_challenges WHERE cookie_hash = ? AND consumed_at IS NULL AND expires_at > ?)
      AND EXISTS (SELECT 1 FROM administrators WHERE id = ? AND enabled = 1 AND google_subject = ? AND role = ?)`)
      .bind(tokenHash, admin.id, await hashToken(sessionCsrf), now, now, now, now + SESSION_AGE, cookieHash, now, admin.id, subject, admin.role),
    db.prepare(`UPDATE staff_login_challenges SET consumed_at = ? WHERE cookie_hash = ? AND consumed_at IS NULL AND EXISTS (SELECT 1 FROM sessions WHERE token_hash = ?)`)
      .bind(now, cookieHash, tokenHash),
    // A fresh sign-in rotates this browser's old session. Tokens never enter audit.
    db.prepare('UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL AND EXISTS (SELECT 1 FROM sessions WHERE token_hash = ?)')
      .bind(now, await hashToken(readStaffCookie(request, STAFF_COOKIE)), tokenHash),
    db.prepare(`INSERT INTO audit_entries(id, actor_id, actor_kind, action, operation_key, detail_json, created_at)
      SELECT ?, ?, 'administrator', 'staff.sign-in', ?, '{}', ? WHERE EXISTS (SELECT 1 FROM sessions WHERE token_hash = ?)`)
      .bind(operation, admin.id, `staff-sign-in:${operation}`, now, tokenHash),
  ]);
  if (!await db.prepare('SELECT token_hash FROM sessions WHERE token_hash = ?').bind(tokenHash).first()) throw new StaffAuthError(403);
  return { token, csrf: sessionCsrf };
}

export async function signOut(actor: StaffActor, env: RuntimeEnv, deps: AuthDependencies = {}) {
  const { db } = await staffSetup(env, deps);
  await revokeSession(db, actor.id, actor.tokenHash, deps.now ?? Date.now());
}
async function revokeSession(db: AtomicDatabase, actorId: string, tokenHash: string, now: number) {
  const id = crypto.randomUUID();
  await db.batch([
    db.prepare('UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL').bind(now, tokenHash),
    db.prepare(`INSERT INTO audit_entries(id, actor_id, actor_kind, action, operation_key, detail_json, created_at)
      VALUES (?, ?, 'administrator', 'staff.sign-out', ?, '{}', ?)`).bind(id, actorId, `staff-sign-out:${id}`, now),
  ]);
}

/** Revoking this browser's session needs no current allowlist or Google client.
 * This grants no record access and still requires Origin plus bound CSRF. */
export async function signOutBrowser(request: Request, env: RuntimeEnv, csrf: string, deps: AuthDependencies = {}) {
  const cookieCsrf = readStaffCookie(request, CSRF_COOKIE); const token = readStaffCookie(request, STAFF_COOKIE);
  if (!staffOrigin(request) || !token || !cookieCsrf || csrf !== cookieCsrf) throw new StaffAuthError(403);
  if (!deps.db && !env.DB) throw new StaffAuthError(503);
  const db = deps.db ?? atomicDatabaseForD1(env.DB!); const tokenHash = await hashToken(token);
  const session = await db.prepare('SELECT * FROM sessions WHERE token_hash = ?').bind(tokenHash).first<SessionRow>();
  if (!session) return;
  if (await hashToken(csrf) !== session.csrf_hash) throw new StaffAuthError(403);
  if (session.revoked_at === null) await revokeSession(db, session.administrator_id, tokenHash, deps.now ?? Date.now());
}
