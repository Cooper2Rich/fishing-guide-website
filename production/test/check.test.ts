import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { URL } from 'node:url';
import { dependencies, references, testFilePassed } from '../scripts/check.ts';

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

test('a test file passes only with a successful, nonempty summary and no failure event', () => {
  const passed = { success: true, counts: { tests: 2 } };
  assert.equal(testFilePassed(passed, false), true);
  assert.equal(testFilePassed(undefined, false), false);
  assert.equal(testFilePassed({ ...passed, counts: { tests: 0 } }, false), false);
  assert.equal(testFilePassed({ ...passed, success: false }, false), false);
  assert.equal(testFilePassed(passed, true), false);
});

async function readGraph(paths: string[]) {
  const files = new Set(paths);
  return new Map(await Promise.all(paths.map(async path => [path, references(path, await readFile(new URL(path, root), 'utf8'), files)] as const)));
}
