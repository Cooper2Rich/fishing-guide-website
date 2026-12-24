import { readdirSync, readFileSync } from 'node:fs';
import type { TestContext } from 'node:test';
import { fileURLToPath, URL } from 'node:url';
import { getPlatformProxy, unstable_splitSqlQuery as split } from 'wrangler';

const migrationDirectory = new URL('../migrations/', import.meta.url);

export async function localD1(t: TestContext, migrate = true) {
  const platform = await getPlatformProxy<{ DB: D1Database; MEDIA: R2Bucket }>({
    configPath: fileURLToPath(new URL('../wrangler.jsonc', import.meta.url)),
    environment: 'preview', persist: false, remoteBindings: false, envFiles: [],
  });
  t.after(platform.dispose);
  if (migrate) {
    const db = platform.env.DB;
    for (const name of readdirSync(migrationDirectory).filter(file => file.endsWith('.sql')).sort()) {
      await db.batch(split(readFileSync(new URL(name, migrationDirectory), 'utf8')).map(sql => db.prepare(sql)));
    }
  }
  return platform;
}
