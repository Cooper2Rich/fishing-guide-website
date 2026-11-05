import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { URL } from 'node:url';
import { assessEvidence, readinessReport, sha256, sourceSnapshot } from '../scripts/launch-readiness.ts';
import { canSymlink } from './platform.ts';

const revision = 'a'.repeat(40);
const snapshot = { revision, inputSha256: sha256('inputs'), files: { 'production/src/worker.ts': sha256('worker') }, sourceState: 'working-tree-candidate' as const };
const logSha = sha256('synthetic offline check output');
const now = Date.parse('2026-10-19T12:00:00.000Z');
const check = { version: 1, command: 'npm --prefix production run check', revision, inputSha256: snapshot.inputSha256, startedAt: '2026-10-19T11:00:00.000Z', finishedAt: '2026-10-19T11:10:00.000Z', exitCode: 0, logSha256: logSha };

test('passing implementation evidence reports item26 authorized scope without asserting acceptance and keeps remaining authorization, exact safe states and final cutover closed', () => {
  const evidence = assessEvidence(snapshot, check, logSha, now);
  assert.equal(evidence.status, 'passed');
  const report = readinessReport(snapshot, evidence);
  assert.equal(report.implementation.status, 'passed');
  assert.equal(report.finalCutover, 'blocked');
  assert.match(report.authorization[0]!.state, /historical volatile inquiry custody remains unknown.*production promotion and cutover require separate future review and approval/);
  assert.equal(report.sourceState, 'working-tree-candidate');
  assert.match(report.capabilityObservation, /no running instance.*was inspected/);
  assert.deepEqual(report.authorization.map(r => [r.story, r.status]), [['US-026', 'authorized-for-private-staging'], ['US-028', 'requires-further-authorization'], ['US-029', 'blocked']]);
  assert.match(report.remainingGates.join(' '), /31-minute\/72-hour.*day2\/day3.*final-window/);
  assert.match(report.remainingGates.join(' '), /private source backup\/volatile inquiry custody/);
  assert.match(report.currentSafeCapabilities.join(' '), /do not establish historical volatile inquiry custody/);
});

test('absent, malformed, stale, altered, future and failed receipts never pass implementation evidence', () => {
  for (const [raw, hash, status] of [
    [undefined, undefined, 'missing'],
    [{ ...check, command: 'deploy' }, logSha, 'invalid'],
    [{ ...check, exitCode: '0' }, logSha, 'invalid'],
    [{ ...check, revision: 'secret' }, logSha, 'invalid'],
    [{ ...check, finishedAt: '2026-10-20T11:10:00.000Z' }, logSha, 'invalid'],
    [{ ...check, startedAt: '2026-10-19T11:20:00.000Z' }, logSha, 'invalid'],
    [{ ...check, inputSha256: sha256('earlier inputs') }, logSha, 'stale'],
    [check, sha256('altered log'), 'mismatched'],
    [check, undefined, 'invalid'],
    [{ ...check, exitCode: 1 }, logSha, 'failed'],
  ] as const) {
    const evidence = assessEvidence(snapshot, raw, hash, now);
    assert.equal(evidence.status, status);
    assert.equal(readinessReport(snapshot, evidence).finalCutover, 'blocked');
  }
});

test('a metadata/parent commit can reuse byte-identical checks with the checked revision disclosed', () => {
  const changedHead = { ...snapshot, revision: 'b'.repeat(40), sourceState: 'committed-inputs' as const };
  const report = readinessReport(changedHead, assessEvidence(changedHead, check, logSha, now));
  assert.equal(report.implementation.status, 'passed');
  assert.equal(report.revision, changedHead.revision);
  assert.equal(report.implementation.checkedRevision, revision);
  assert.equal(report.implementation.revisionBinding, 'identical-inputs-at-current-revision');
  assert.equal(report.finalCutover, 'blocked');
});

test('safe report projection drops arbitrary configuration, approvals, private fields and proof payloads', () => {
  const poison = { ...check, GOOGLE_CLIENT_ID: 'PRIVATE_SENTINEL', customer: 'PRIVATE_SENTINEL', providerProof: { status: 'approved', token: 'PRIVATE_SENTINEL' }, ownerApproved: true, authorizationStatus: 'approved', finalCutover: 'ready' };
  const evidence = assessEvidence(snapshot, poison, logSha, now);
  const report = readinessReport(snapshot, { ...evidence, receiptSha256: 'PRIVATE_SENTINEL' });
  const text = JSON.stringify(report);
  assert.doesNotMatch(text, /PRIVATE_SENTINEL|GOOGLE_CLIENT_ID|ownerApproved|providerProof/);
  assert.equal(report.finalCutover, 'blocked');
  assert.deepEqual(Object.keys(report.implementation).sort(), ['checkedRevision', 'command', 'logSha256', 'revisionBinding', 'scope', 'status']);
});

test('source binding includes new tool/tests/assets but never reads env, customer state or private evidence; metadata is independent', async t => {
  const root = await mkdtemp(join(tmpdir(), 'launch-inputs-')); t.after(() => rm(root, { recursive: true, force: true }));
  const git = (args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });
  git(['init', '-q']); git(['config', 'user.name', 'Fixture']); git(['config', 'user.email', 'fixture@example.invalid']);
  await mkdir(join(root, 'production/src'), { recursive: true });
  await writeFile(join(root, 'production/src/worker.ts'), 'initial');
  git(['add', '.']); git(['commit', '-qm', 'fixture']);
  const first = await sourceSnapshot(root); assert.equal(first.sourceState, 'committed-inputs');
  await mkdir(join(root, '.codex/ralph'), { recursive: true }); await writeFile(join(root, '.codex/ralph/progress.txt'), 'state');
  await writeFile(join(root, 'production/.dev.vars.preview'), 'PRIVATE_SENTINEL');
  await mkdir(join(root, 'production/.wrangler'), { recursive: true }); await writeFile(join(root, 'production/.wrangler/customer.json'), 'PRIVATE_SENTINEL');
  await mkdir(join(root, '.data')); await writeFile(join(root, '.data/customer.csv'), 'PRIVATE_SENTINEL');
  const metadata = await sourceSnapshot(root); assert.equal(metadata.inputSha256, first.inputSha256);
  assert.doesNotMatch(JSON.stringify(metadata.files), /dev.vars|customer|progress/);
  await mkdir(join(root, 'src')); await writeFile(join(root, 'src/New.java'), 'new Java source');
  const newJava = await sourceSnapshot(root); assert.equal(newJava.sourceState, 'working-tree-candidate'); assert.notEqual(newJava.inputSha256, first.inputSha256);
  await mkdir(join(root, 'production/scripts')); await writeFile(join(root, 'production/scripts/new.ts'), 'new tool');
  const added = await sourceSnapshot(root); assert.notEqual(added.inputSha256, first.inputSha256); assert.equal(added.sourceState, 'working-tree-candidate');
  await writeFile(join(root, 'production/src/worker.ts'), 'changed');
  assert.notEqual((await sourceSnapshot(root)).inputSha256, added.inputSha256);
  if (!canSymlink) return;
  await symlink(join(root, 'production/.dev.vars.preview'), join(root, 'production/scripts/leak.ts'));
  await assert.rejects(() => sourceSnapshot(root), /allowed regular file/);
  await rm(join(root, 'production/scripts/leak.ts'));
  await rm(join(root, 'production/src'), { recursive: true });
  const outside = await mkdtemp(join(tmpdir(), 'launch-outside-')); t.after(() => rm(outside, { recursive: true, force: true }));
  await writeFile(join(outside, 'worker.ts'), 'PRIVATE_SENTINEL');
  await symlink(outside, join(root, 'production/src'));
  await assert.rejects(() => sourceSnapshot(root), /allowed regular file/);
});


test('CLI reads only fixed receipt paths and emits a safe blocked report for missing, passing and mismatched local evidence', async t => {
  const root = await mkdtemp(join(tmpdir(), 'launch-cli-')); t.after(() => rm(root, { recursive: true, force: true }));
  const git = (args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });
  git(['init', '-q']); git(['config', 'user.name', 'Fixture']); git(['config', 'user.email', 'fixture@example.invalid']);
  await mkdir(join(root, 'production/scripts'), { recursive: true });
  const script = join(root, 'production/scripts/launch-readiness.ts');
  await copyFile(new URL('../scripts/launch-readiness.ts', import.meta.url), script);
  git(['add', '.']); git(['commit', '-qm', 'fixture']);
  const invoke = () => {
    try { return { exit: 0, report: JSON.parse(execFileSync(process.execPath, [script], { encoding: 'utf8' })) }; }
    catch (error) {
      const result = error as { status: number; stdout: string };
      return { exit: result.status, report: JSON.parse(result.stdout) };
    }
  };
  const absent = invoke(); assert.equal(absent.exit, 1); assert.equal(absent.report.implementation.status, 'missing');
  const current = await sourceSnapshot(root);
  const directory = join(root, '.codex/ralph/logs/us029a'); await mkdir(directory, { recursive: true });
  const log = 'synthetic fixture log'; await writeFile(join(directory, 'check.log'), log);
  await writeFile(join(directory, 'check-receipt.json'), JSON.stringify({ ...check, revision: current.revision, inputSha256: current.inputSha256, logSha256: sha256(log), secret: 'PRIVATE_SENTINEL', log: '/private/customer.csv', approved: true }));
  const passed = invoke(); assert.equal(passed.exit, 0); assert.equal(passed.report.implementation.status, 'passed'); assert.equal(passed.report.finalCutover, 'blocked');
  assert.doesNotMatch(JSON.stringify(passed.report), /PRIVATE_SENTINEL|customer.csv/);
  await writeFile(join(directory, 'check.log'), 'altered');
  const mismatch = invoke(); assert.equal(mismatch.exit, 1); assert.equal(mismatch.report.implementation.status, 'mismatched');
  await writeFile(join(directory, 'check.log'), log); await writeFile(join(root, 'production/scripts/new.ts'), 'new candidate');
  const stale = invoke(); assert.equal(stale.exit, 1); assert.equal(stale.report.implementation.status, 'stale');
  assert.throws(() => execFileSync(process.execPath, [script, '/private/customer.csv'], { stdio: 'pipe' }));
  if (!canSymlink) return;
  const target = join(root, 'private-synthetic-target'); await writeFile(target, 'PRIVATE_SENTINEL');
  for (const name of ['check.log', 'check-receipt.json', 'input-hashes.json']) {
    await rm(join(directory, name), { force: true }); await symlink(target, join(directory, name));
    assert.throws(() => execFileSync(process.execPath, [script, '--check'], { stdio: 'pipe' }));
    assert.equal(await readFile(target, 'utf8'), 'PRIVATE_SENTINEL');
    await rm(join(directory, name));
  }
  await rm(directory, { recursive: true });
  const outside = join(root, 'outside-evidence'); await mkdir(outside); await symlink(outside, directory);
  assert.throws(() => execFileSync(process.execPath, [script, '--check'], { stdio: 'pipe' }));
  assert.equal(await readFile(target, 'utf8'), 'PRIVATE_SENTINEL');
});
