import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import { fileURLToPath, URL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const cachePath = join(root, 'node_modules/.cache/tyson-check.json');
const assets = join(root, 'dist/worker-assets');
const tsc = 'node_modules/typescript/bin/tsc';
const steps = ['browser', 'typecheck', 'lint', 'test', 'worker', 'public-review'];
const excluded = /^(?:node_modules|dist|\.wrangler|\.dev\.vars.*)$/;
const installedLock = 'node_modules/.package-lock.json';
const localTypeScript = /^(?:src|test)\/.*\.ts$/;
const hash = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
const key = (...inputs: unknown[]) => hash(JSON.stringify(inputs));

function filesAt(directory: string, omit?: RegExp, prefix = ''): string[] {
  return readdirSync(join(directory, prefix), { withFileTypes: true }).flatMap(entry => {
    if (omit?.test(entry.name)) return [];
    const path = prefix + entry.name;
    return entry.isDirectory() ? filesAt(directory, omit, path + '/') : [path];
  });
}

function fingerprint(directory: string, files: string[]) {
  return key(files.sort().map(path => [path, hash(readFileSync(join(directory, path)))]));
}

function projectFiles() {
  const files = filesAt(root, excluded).filter(path => /^(src|test)\//.test(path) || !/\.(md|log)$/.test(path));
  if (existsSync(join(root, installedLock))) files.push(installedLock);
  return files.sort();
}

export function references(path: string, source: string, files: ReadonlySet<string>): string[] {
  const dependencies = new Set<string>();
  // Include literal dynamic imports and paths passed to tools, as well as static imports.
  for (const [, , specifier] of source.matchAll(/(['"`])([^'"`\r\n]+\.ts)\1/g)) {
    for (const candidate of [posix.join(posix.dirname(path), specifier!), posix.normalize(specifier!)]) {
      if (files.has(candidate)) dependencies.add(candidate);
    }
  }
  return [...dependencies];
}

export function dependencies(entry: string, graph: ReadonlyMap<string, string[]>): string[] {
  const visited = new Set([entry]);
  for (const path of visited) for (const dependency of graph.get(path) ?? []) visited.add(dependency);
  return [...visited].sort();
}

export function testSummary(output: string) {
  const summary = output.match(/^1\.\.\d+\r?\n# tests (\d+)\r?\n# suites \d+\r?\n# pass \d+\r?\n# fail (\d+)\r?\n# cancelled (\d+)\r?\n# skipped \d+\r?\n# todo \d+\r?\n# duration_ms [\d.]+$/m);
  if (summary) return { count: Number(summary[1]), ok: summary[2] === '0' && summary[3] === '0' };
}

export function testFailureOutput(output: string) {
  if (!testSummary(output)) return `The test process ended before its summary. A test, or code it ran, may have called process.exit().\n${output}`;
  const passing = /^# Subtest: [^\r\n]*\r?\n((?:[ \t][^\r\n]*\r?\n|# (?!Subtest:)[^\r\n]*\r?\n)*)ok \d+ - [^\r\n]*\r?\n {2}---\r?\n(?: {2}[^\r\n]*\r?\n)*? {2}\.\.\.\r?\n/gm;
  return output.replace(passing, (block: string, body: string) => {
    if (/^[ \t]+not ok \d+/m.test(body)) return block;
    return body.match(/^[ \t]*# (?!Subtest:)[^\r\n]*\r?\n/gm)?.join('') ?? '';
  });
}

function testBatches(files: string[], count: number) {
  const weight = (path: string) => path.endsWith('/provider-runtime.test.ts') ? 6 : path.endsWith('-d1.test.ts') ? 4 : 1;
  const batches = Array.from({ length: Math.min(count, files.length) }, () => ({ files: [] as string[], weight: 0 }));
  for (const path of [...files].sort((a, b) => weight(b) - weight(a))) {
    const batch = batches.reduce((lightest, candidate) => candidate.weight < lightest.weight ? candidate : lightest);
    batch.files.push(path);
    batch.weight += weight(path);
  }
  return batches.map(batch => batch.files);
}

function commands(limit: number) {
  const env = { ...process.env, NODE_COMPILE_CACHE: process.env.NODE_COMPILE_CACHE ?? join(tmpdir(), 'tyson-node-compile-cache') };
  const waiting: (() => void)[] = [];
  let active = 0;
  return async (args: string[], extraEnv?: NodeJS.ProcessEnv) => {
    if (active < limit) active++;
    else await new Promise<void>(resolve => { waiting.push(resolve); });
    try {
      return await new Promise<{ ok: boolean; stdout: string; stderr: string }>(resolve => {
        const child = spawn(process.execPath, args, { cwd: root, env: { ...env, ...extraEnv }, stdio: ['ignore', 'pipe', 'pipe'] });
        let stdout = '';
        let stderr = '';
        child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
        child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
        child.on('error', error => { stderr += `${error.message}\n`; });
        child.on('close', (code, signal) => resolve({ ok: code === 0, stdout, stderr: stderr || (stdout ? '' : `Exited with ${signal ?? code}\n`) }));
      });
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };
}

async function main(args: string[]) {
  const requested = args.filter(arg => arg !== '--all');
  if (requested.some(name => !steps.includes(name))) throw new Error(`Usage: check.ts [--all] [${steps.join(' | ')} ...]`);
  const selected = new Set(requested.length ? requested : steps);
  const all = args.includes('--all') || Boolean(process.env.CI && process.env.CI !== 'false');
  const limit = Math.min(8, Math.max(3, availableParallelism() - 1));
  const run = commands(limit);
  const needsBrowser = ['browser', 'test', 'worker', 'public-review'].some(name => selected.has(name));

  const files = projectFiles();
  const source = files.filter(path => path.startsWith('src/'));
  const tests = files.filter(path => path.startsWith('test/') && path.endsWith('.test.ts'));
  const contents = new Map(files.map(path => [path, readFileSync(join(root, path))]));
  const digests = new Map(files.map(path => [path, hash(contents.get(path)!)]));
  const hashes = (paths: string[]) => paths.map(path => [path, digests.get(path)!]);
  const shared = key(process.version, process.platform, process.arch, hashes(files.filter(path => !localTypeScript.test(path))));
  const full = key(shared, hashes(files.filter(path => localTypeScript.test(path))));
  const paths = new Set(files);
  const graph = new Map(files.filter(path => path.endsWith('.ts')).map(path => [path, references(path, contents.get(path)!.toString(), paths)]));
  const transitiveKey = (entry: string) => key(shared, hashes(dependencies(entry, graph)));
  // For bundle resolution, track file names and import specifiers. --all and CI always run both dry runs.
  const imports = /\b(?:from\s*|(?:import|require)\s*(?:\(\s*)?)(['"`])([^'"`\r\n]+)\1/g;
  const bundle = key(shared, source.map(path => [path, [...contents.get(path)!.toString().matchAll(imports)].map(match => match[2])]));

  let previous: Record<string, string> = {};
  try { previous = JSON.parse(readFileSync(cachePath, 'utf8')) ?? {}; } catch { /* A missing or invalid cache is a cold run. */ }
  const passed = { ...previous };
  type Result = Awaited<ReturnType<typeof run>> & { items: string[]; testCount?: number };
  let failed = false;
  let ran = false;
  async function step(name: string, keys: Record<string, string>, execute: (pending: string[]) => Promise<Result[]>) {
    const pending = Object.keys(keys).filter(item => all || previous[item] !== keys[item]);
    if (!pending.length) { console.log(`${name} unchanged`); return true; }
    ran = true;
    const start = performance.now();
    const results = await execute(pending);
    const failures = results.filter(result => !result.ok);
    for (const result of results) for (const item of result.items) {
      if (result.ok) passed[item] = keys[item]!;
      else if (passed[item] === keys[item]) delete passed[item];
    }
    const count = results.reduce((total, result) => total + (result.testCount ?? 0), 0);
    const summary = name === 'test' ? ` (${count} tests in ${pending.length}/${tests.length} files)` : '';
    console.log(`${name} ${failures.length ? 'failed' : 'passed'} ${(performance.now() - start).toFixed(0)} ms${summary}`);
    for (const { stdout, stderr } of failures) process.stderr.write([stdout.trimEnd(), stderr.trimEnd()].filter(Boolean).join('\n') + '\n');
    failed ||= failures.length > 0;
    return failures.length === 0;
  }

  const assetKey = () => existsSync(assets) ? fingerprint(assets, filesAt(assets)) : 'missing';
  const browser = needsBrowser ? step('browser', { browser: key(shared, assetKey()) }, async items => {
    const result = await run(['scripts/build-assets.ts'], { TYSON_CHECK_BROWSER_BUILT: '0' });
    return [{ ...result, items }];
  }).then(ok => { if (ok) passed.browser = key(shared, assetKey()); return ok; }) : Promise.resolve(true);
  const lint = selected.has('lint') && step('lint', { lint: full }, async items => [
    { ...await run(['node_modules/oxlint/bin/oxlint', '--deny-warnings', '.']), items },
  ]);
  const typecheck = selected.has('typecheck') && step('typecheck', { typecheck: full }, async items => {
    const results = await Promise.all([run([tsc, '-p', 'tsconfig.json']), run([tsc, '-p', 'tsconfig.tools.json'])]);
    const failures = results.filter(result => !result.ok);
    return [{ ok: !failures.length, stdout: failures.map(result => result.stdout).join('\n'), stderr: failures.map(result => result.stderr).join('\n'), items }];
  });
  const browserReady = await browser;
  const builds = ['worker', 'public-review'].filter(name => selected.has(name)).map(name => {
    if (!browserReady) { console.log(`${name} blocked by browser build`); return; }
    // Pages also executes source to render and validate the release package.
    const inputs = name === 'worker' ? bundle : key(bundle, transitiveKey('scripts/public-review.ts'));
    const script = name === 'worker' ? 'wrangler' : name;
    return step(name, { [name]: inputs }, async items => [
      { ...await run([`scripts/${script}.ts`, 'build'], { TYSON_CHECK_BROWSER_BUILT: '1' }), items },
    ]);
  });
  if (selected.has('test') && !browserReady) console.log('test blocked by browser build');
  const test = selected.has('test') && browserReady && step('test', Object.fromEntries(tests.map(path => [path, transitiveKey(path)])), async pending => {
    const batches = testBatches(pending, Math.min(4, limit));
    return Promise.all(batches.map(async items => {
      const result = await run(['--test', '--test-isolation=none', '--test-reporter=tap', '--test-timeout=180000', ...items]);
      const summary = testSummary(result.stdout);
      const ok = result.ok && summary?.ok === true;
      return { ...result, ok, stdout: ok ? result.stdout : testFailureOutput(result.stdout), items, testCount: summary?.count ?? 0 };
    }));
  });
  await Promise.all([lint, typecheck, test, ...builds]);
  if (ran) {
    if (fingerprint(root, projectFiles()) !== key(hashes(files))) {
      throw new Error('Inputs changed during the check. Run it again to verify them.');
    }
    mkdirSync(join(root, 'node_modules/.cache'), { recursive: true });
    const temporary = `${cachePath}.${process.pid}`;
    try {
      writeFileSync(temporary, JSON.stringify(passed) + '\n');
      renameSync(temporary, cachePath);
    } finally {
      rmSync(temporary, { force: true });
    }
  }
  process.exitCode = failed ? 1 : 0;
}

if (import.meta.main) await main(process.argv.slice(2));
