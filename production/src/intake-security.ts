import type { PreparedDatabase } from './storage/repositories.ts';

export async function managedIntakeSecret(db: PreparedDatabase, environment: string, now: number): Promise<string> {
  if (!['live', 'preview'].includes(environment) || !Number.isSafeInteger(now) || now < 0) throw new Error('Managed verification unavailable.');
  const read = () => db.prepare('SELECT secret FROM intake_security WHERE environment = ?').bind(environment).first<{ secret: string }>();
  let row = await read();
  if (!row) {
    const secret = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
    await db.prepare('INSERT INTO intake_security(environment,secret,created_at) VALUES (?,?,?) ON CONFLICT(environment) DO NOTHING').bind(environment, secret, now).run();
    row = await read();
  }
  if (!row || !/^[a-f0-9]{64}$/.test(row.secret)) throw new Error('Managed verification unavailable.');
  return row.secret;
}
