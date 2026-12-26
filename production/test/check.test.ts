import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { URL } from 'node:url';
import { dependencies, references, testFailureOutput, testSummary } from '../scripts/check.ts';

test('test dependencies resolve literals relative to the file and the project root, through cycles', () => {
  const sources = new Map([
    ['test/example.test.ts', "import('./fixture.ts'); run('src/runtime.ts'); run('missing.ts');"],
    ['test/fixture.ts', 'export * from "../src/handler.ts";'],
    ['src/handler.ts', 'import(`../test/fixture.ts`);'],
    ['src/runtime.ts', ''],
  ]);
  const files = new Set(sources.keys());
  const graph = new Map([...sources].map(([path, source]) => [path, references(path, source, files)]));
  assert.deepEqual(dependencies('test/example.test.ts', graph), [
    'src/handler.ts', 'src/runtime.ts', 'test/example.test.ts', 'test/fixture.ts',
  ]);
});

// Use the real entry files so path-based fixtures stay covered as the suite evolves.
const root = new URL('..', import.meta.url);
test('the provider runtime check includes the Google identity implementation', async () => {
  const entry = 'test/provider-runtime.test.ts';
  const fixture = 'test/provider-runtime-fixture.ts';
  const identity = 'src/google-identity.ts';
  const graph = await readGraph([entry, fixture, identity]);
  assert.ok(dependencies(entry, graph).includes(identity));
});

test('the backup integration test includes the Worker entry point', async () => {
  const entry = 'test/backups-d1.test.ts';
  const worker = 'src/index.ts';
  const graph = await readGraph([entry, worker]);
  assert.ok(dependencies(entry, graph).includes(worker));
});

const completed = '1..2\n# tests 2\n# suites 0\n# pass 2\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n# duration_ms 12.5\n';

test('test batch completion requires a full TAP summary with zero failures and cancellations', () => {
  assert.deepEqual(testSummary(completed), { count: 2, ok: true });
  assert.deepEqual(testSummary(completed.replaceAll('\n', '\r\n')), { count: 2, ok: true });
  assert.equal(testSummary(completed.replace('# fail 0', '# fail 1'))?.ok, false);
  assert.equal(testSummary(completed.replace('# cancelled 0', '# cancelled 1'))?.ok, false);
  const partial = 'TAP version 13\n# Subtest: started\nok 1 - started\n# tests 2\n# fail 0\n# cancelled 0\n';
  assert.equal(testSummary(partial), undefined);
  const reported = testFailureOutput(partial);
  assert.match(reported, /ended before its summary/);
  assert.ok(reported.endsWith(partial));
});

test('test failure output keeps failed blocks, diagnostics and the TAP summary', () => {
  const failure = '# Subtest: broken\nnot ok 2 - broken\n  ---\n  error: boom\n  stack: trace\n  ...\n';
  const summary = completed.replace('# pass 2', '# pass 1').replace('# fail 0', '# fail 1');
  const output = 'TAP version 13\n# before\n# Subtest: working\n# reusable diagnostic\nok 1 - working\n  ---\n  duration_ms: 10\n  ...\n# between\n' + failure + summary;
  assert.equal(testFailureOutput(output), 'TAP version 13\n# before\n# reusable diagnostic\n# between\n' + failure + summary);
});

async function readGraph(paths: string[]) {
  const files = new Set(paths);
  return new Map(await Promise.all(paths.map(async path => [path, references(path, await readFile(new URL(path, root), 'utf8'), files)] as const)));
}
