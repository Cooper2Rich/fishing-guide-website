import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { isAbsolute, join, posix, relative, resolve, sep } from 'node:path';
import { run as runTests } from 'node:test';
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
type Result = { item: string; ok: boolean; output: string; testCount?: number };
type FileSummary = { success: boolean; counts: { tests: number } };
type FileReport = { summary?: FileSummary; failures: string[]; diagnostics: string[]; stderr: string };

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
  const files = filesAt(root, excluded).filter(path => /^(src|test|public)\//.test(path) || !/\.(md|log)$/.test(path));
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

export function testFilePassed(summary: FileSummary | undefined, failed: boolean) {
  return summary?.success === true && summary.counts.tests > 0 && !failed;
}

function failureDetail(error: unknown) {
  if (typeof error !== 'object' || error === null || !('stack' in error) || typeof error.stack !== 'string') return String(error);
  return error.stack.split('\n').flatMap(line => {
    if (!line.startsWith('    at ')) return [line];
    const location = line.match(/(?:\(|\s)((?:file:\/\/\/|[A-Za-z]:[\\/]|\/).+):\d+:\d+\)?$/)?.[1];
    if (!location) return [];
    const path = relative(root, location.startsWith('file:') ? fileURLToPath(location) : location).split(sep).join('/');
    if (isAbsolute(path) || path.startsWith('../') || path.split('/').includes('node_modules')) return [];
    return [line.replace(location, () => path)];
  }).join('\n');
}

async function checkTests(files: string[], concurrency: number): Promise<Result[]> {
  const weight = (path: string) => path.endsWith('/provider-runtime.test.ts') ? 2 : Number(path.endsWith('-d1.test.ts'));
  const reports = new Map<string, FileReport>(files.map(path => [path, { failures: [], diagnostics: [], stderr: '' }]));
  const unassigned: string[] = [];
  const stream = runTests({ files: files.sort((a, b) => weight(b) - weight(a)), cwd: root, isolation: 'process', concurrency, timeout: 180_000 });
  for await (const event of stream) {
    if (event.type !== 'test:summary' && event.type !== 'test:fail' && event.type !== 'test:stderr' && event.type !== 'test:diagnostic') continue;
    const file = event.data.file && relative(root, resolve(root, event.data.file)).split(sep).join('/');
    const report = file ? reports.get(file) : undefined;
    if (event.type === 'test:summary' && report) report.summary = event.data;
    if (event.type === 'test:stderr' && report) report.stderr += event.data.message;
    // Node reports errors from activity after a test finishes as diagnostics.
    if (event.type === 'test:diagnostic' && (event.data.level === 'error' || event.data.message.startsWith('Error:'))) report?.diagnostics.push(event.data.message);
    if (event.type === 'test:fail') {
      const { name, line, details: { error } } = event.data;
      (report?.failures ?? unassigned).push(`${file ?? name}:${line ?? 1} ${name}\n  ${failureDetail(error.cause ?? error)}`);
    }
  }
  const results = [...reports].map(([item, { summary, failures, diagnostics, stderr }]) => {
    const ok = testFilePassed(summary, failures.length > 0);
    if (!summary) failures.push(`${item} ended before reporting its result. A test, or code it ran, may have called process.exit().`);
    else if (!failures.length && !ok) failures.push(summary.counts.tests === 0 ? `${item} reported no tests.` : `${item} reported a failure.`);
    const output = ok ? '' : [...failures, ...diagnostics, stderr.trimEnd()].filter(Boolean).join('\n');
    return { item, ok: ok && !unassigned.length, output, testCount: summary?.counts.tests ?? 0 };
  });
  if (unassigned.length) results.push({ item: '', ok: false, output: unassigned.join('\n'), testCount: 0 });
  return results;
}

function command(item: string, args: string[], env?: NodeJS.ProcessEnv) {
  return new Promise<Result>(resolve => {
    const child = spawn(process.execPath, args, { cwd: root, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.setEncoding('utf8').on('data', chunk => { output += chunk; });
    child.stderr.setEncoding('utf8').on('data', chunk => { output += chunk; });
    child.on('error', error => { output += `${error.message}\n`; });
    child.on('close', (code, signal) => resolve({ item, ok: code === 0, output: output || `Exited with ${signal ?? code}\n` }));
  });
}

async function main(args: string[]) {
  const requested = args.filter(arg => arg !== '--all');
  if (requested.some(name => !steps.includes(name))) throw new Error(`Usage: check.ts [--all] [${steps.join(' | ')} ...]`);
  const selected = new Set(requested.length ? requested : steps);
  const all = args.includes('--all') || Boolean(process.env.CI && process.env.CI !== 'false');
  const limit = Math.min(8, Math.max(3, availableParallelism() - 1));
  process.env.NODE_COMPILE_CACHE ??= join(tmpdir(), 'tyson-node-compile-cache');
  const needsBrowser = ['browser', 'test', 'worker', 'public-review'].some(name => selected.has(name));

  const files = projectFiles();
  const tests = files.filter(path => path.startsWith('test/') && path.endsWith('.test.ts'));
  const contents = new Map(files.map(path => [path, readFileSync(join(root, path))]));
  const digests = new Map(files.map(path => [path, hash(contents.get(path)!)]));
  const hashes = (paths: string[]) => paths.map(path => [path, digests.get(path)!]);
  const shared = key(process.version, process.platform, process.arch, hashes(files.filter(path => !localTypeScript.test(path))));
  const full = key(shared, hashes(files.filter(path => localTypeScript.test(path))));
  const paths = new Set(files);
  const graph = new Map(files.filter(path => path.endsWith('.ts')).map(path => [path, references(path, contents.get(path)!.toString(), paths)]));
  const transitiveKey = (entry: string) => key(shared, hashes(dependencies(entry, graph)));

  let previous: Record<string, string> = {};
  try { previous = JSON.parse(readFileSync(cachePath, 'utf8')) ?? {}; } catch { /* A missing or invalid cache is a cold run. */ }
  const passed = { ...previous };
  let failed = false;
  let ran = false;
  async function step(name: string, keys: Record<string, string>, execute: (pending: string[]) => Promise<Result[]>) {
    const pending = Object.keys(keys).filter(item => all || previous[item] !== keys[item]);
    if (!pending.length) { console.log(`${name} unchanged`); return true; }
    ran = true;
    const start = performance.now();
    const results = await execute(pending);
    const failures = results.filter(result => !result.ok);
    for (const { item, ok } of results) {
      if (ok) passed[item] = keys[item]!;
      else if (passed[item] === keys[item]) delete passed[item];
    }
    const count = results.reduce((total, result) => total + (result.testCount ?? 0), 0);
    const summary = name === 'test' ? ` (${count} tests in ${pending.length}/${tests.length} files)` : '';
    console.log(`${name} ${failures.length ? 'failed' : 'passed'} ${(performance.now() - start).toFixed(0)} ms${summary}`);
    for (const { output } of failures) if (output) process.stderr.write(output.trimEnd() + '\n');
    failed ||= failures.length > 0;
    return failures.length === 0;
  }

  const assetKey = () => existsSync(assets) ? fingerprint(assets, filesAt(assets)) : 'missing';
  const browser = needsBrowser ? step('browser', { browser: key(shared, assetKey()) }, async () => [
    await command('browser', ['scripts/build-assets.ts'], { TYSON_CHECK_BROWSER_BUILT: '0' }),
  ]).then(ok => { if (ok) passed.browser = key(shared, assetKey()); return ok; }) : Promise.resolve(true);
  const lint = selected.has('lint') && step('lint', { lint: full }, async () => [
    await command('lint', ['node_modules/oxlint/bin/oxlint', '--deny-warnings', '--report-unused-disable-directives', '.']),
  ]);
  const typecheck = selected.has('typecheck') && step('typecheck', { typecheck: full }, async () => {
    const results = await Promise.all(['tsconfig.json', 'tsconfig.tools.json', 'tsconfig.browser.json'].map(config => command('typecheck', [tsc, '-p', config, '--noEmit'])));
    const failures = results.filter(result => !result.ok);
    return [{ item: 'typecheck', ok: !failures.length, output: failures.map(result => result.output).join('\n') }];
  });
  const browserReady = await browser;
  const builds = ['worker', 'public-review'].filter(name => selected.has(name)).map(name => {
    if (!browserReady) { console.log(`${name} blocked by browser build`); return; }
    const inputs = transitiveKey(name === 'worker' ? 'src/index.ts' : 'scripts/public-review.ts');
    const script = name === 'worker' ? 'wrangler' : name;
    return step(name, { [name]: inputs }, async () => [
      await command(name, [`scripts/${script}.ts`, 'build'], { TYSON_CHECK_BROWSER_BUILT: '1' }),
    ]);
  });
  if (selected.has('test') && !browserReady) console.log('test blocked by browser build');
  const test = selected.has('test') && browserReady && step('test', Object.fromEntries(tests.map(path => [path, transitiveKey(path)])), pending => checkTests(pending, limit));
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

if (import.meta.main === undefined) throw new Error('The production check requires Node.js 24.2 or newer.');
if (import.meta.main) await main(process.argv.slice(2));
