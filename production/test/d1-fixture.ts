import { readdirSync, readFileSync } from 'node:fs';
import type { TestContext } from 'node:test';
import { URL } from 'node:url';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import ts from 'typescript';

type WranglerConfig = {
  compatibility_date: string;
  env: { preview: {
    d1_databases: { binding: string; database_id: string; migrations_dir: string }[];
    r2_buckets: { binding: string; bucket_name: string }[];
  } };
};

const configFile = new URL('../wrangler.jsonc', import.meta.url);
const parsed = ts.parseConfigFileTextToJson('wrangler.jsonc', readFileSync(configFile, 'utf8'));
if (parsed.error) throw new Error(ts.flattenDiagnosticMessageText(parsed.error.messageText, '\n'));
const config = parsed.config as WranglerConfig;
const d1 = config.env.preview.d1_databases[0]!;
const media = config.env.preview.r2_buckets[0]!;
const migrationDirectory = new URL(`../${d1.migrations_dir}/`, import.meta.url);

// Carry each operation across the Worker boundary once, including an entire atomic batch.
const script = `
export default {
  async fetch(request, env) {
    const { operation, queries, column } = await request.json();
    const db = env[${JSON.stringify(d1.binding)}];
    try {
      const statements = queries.map(({ sql, params }) => db.prepare(sql).bind(...params));
      const result = operation === 'batch' ? await db.batch(statements) : await statements[0][operation](column);
      return Response.json({ result });
    } catch (error) {
      return Response.json({ error: error.message });
    }
  },
};
`;

type BindValue = string | number | boolean | null | number[];
type Operation = 'all' | 'batch' | 'first' | 'run';

function bindValue(value: unknown): BindValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean'
    || typeof value === 'number' && Number.isFinite(value)) return value;
  if (value instanceof ArrayBuffer) return Array.from(new Uint8Array(value));
  if (Array.isArray(value) || ArrayBuffer.isView(value)) {
    const bytes = Array.from(value as ArrayLike<unknown>);
    if (bytes.every((byte): byte is number => typeof byte === 'number' && byte >= 0 && byte < 256)) return bytes;
  }
  throw new Error(`D1_TYPE_ERROR: Type '${typeof value}' not supported for value '${String(value)}'`);
}

class LocalStatement {
  readonly database: LocalD1;
  readonly sql: string;
  readonly params: BindValue[];

  constructor(database: LocalD1, sql: string, params: BindValue[] = []) {
    this.database = database;
    this.sql = sql;
    this.params = params;
  }

  bind(...values: unknown[]) { return new LocalStatement(this.database, this.sql, values.map(bindValue)); }
  first<T = Record<string, unknown>>(column?: string) { return this.database.send<T | null>('first', [this], column); }
  all<T = Record<string, unknown>>() { return this.database.send<D1Result<T>>('all', [this]); }
  run<T = Record<string, unknown>>() { return this.database.send<D1Result<T>>('run', [this]); }
}

class LocalD1 {
  readonly runtime: Miniflare;

  constructor(runtime: Miniflare) { this.runtime = runtime; }

  prepare(sql: string) { return new LocalStatement(this, sql); }
  batch<T = unknown>(statements: LocalStatement[]) { return this.send<D1Result<T>[]>('batch', statements); }

  async send<T>(operation: Operation, statements: LocalStatement[], column?: string): Promise<T> {
    const queries = statements.map(({ sql, params }) => ({ sql, params }));
    const response = await this.runtime.dispatchFetch('http://d1.local/', {
      method: 'POST', body: JSON.stringify({ operation, queries, column }),
    });
    const result = await response.json() as { result: T } | { error: string };
    if ('error' in result) throw new Error(result.error);
    return result.result;
  }
}

export async function localD1(t: TestContext, migrate = true) {
  const runtime = new Miniflare(convertV4MiniflareOptions({
    modules: true, script, compatibilityDate: config.compatibility_date, cf: false,
    d1Databases: { [d1.binding]: d1.database_id }, r2Buckets: { [media.binding]: media.bucket_name },
  }));
  const dispose = () => runtime.dispose();
  t.after(dispose);

  const db = new LocalD1(runtime);
  if (migrate) {
    const names = readdirSync(migrationDirectory).filter(name => name.endsWith('.sql')).sort();
    for (const name of names) {
      await db.batch([db.prepare(readFileSync(new URL(name, migrationDirectory), 'utf8'))]);
    }
  }
  const MEDIA = await runtime.getR2Bucket(media.binding) as unknown as R2Bucket;
  return { env: { DB: db as unknown as D1Database, MEDIA }, dispose };
}
