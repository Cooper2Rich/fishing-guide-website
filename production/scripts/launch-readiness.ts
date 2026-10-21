import { createHash } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { constants } from 'node:fs';
import { lstat, mkdir, open, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const COMMAND = 'npm --prefix production run check';
const EVIDENCE = '.codex/ralph/logs/us029a';
const SHA = /^[a-f0-9]{64}$/;
const REVISION = /^[a-f0-9]{40}$/;
export const sha256 = (bytes: string | Uint8Array) => createHash('sha256').update(bytes).digest('hex');
type Snapshot = { revision: string; inputSha256: string; files: Record<string, string>; sourceState: 'working-tree-candidate' | 'committed-inputs' };
type CheckReceipt = { version: 1; command: string; revision: string; inputSha256: string; startedAt: string; finishedAt: string; exitCode: number; logSha256: string };
type Evidence = { status: 'missing' | 'invalid' | 'stale' | 'mismatched' | 'failed' | 'passed'; receiptSha256?: string; logSha256?: string; checkedRevision?: string };

// Only repository source/assets and explicitly public configuration examples. Never
// traverse .data, .wrangler, env files, exports, private evidence or credential bindings.
function publicInput(path: string): boolean {
  return /^[A-Za-z0-9_./-]+$/.test(path) && (
    /^(production\/(src|test|scripts|migrations|public)\/|src\/)/.test(path)
    || /^production\/(package(-lock)?\.json|wrangler\.jsonc|tsconfig\.json|eslint\.config\.mjs|[A-Z][A-Z-]*\.md|\.dev\.vars\.example)$/.test(path)
    || ['pom.xml', 'README.md', '.gitignore', 'docs/PRODUCTION-WEBSITE-PRD.md'].includes(path)
  );
}
async function regularBytes(path: string, max = Number.MAX_SAFE_INTEGER): Promise<Buffer> {
  for (let ancestor = dirname(path); ancestor !== dirname(ancestor); ancestor = dirname(ancestor)) {
    if ((await lstat(ancestor)).isSymbolicLink()) throw new Error('Not an allowed regular file.');
  }
  const info = await lstat(path);
  if (!info.isFile() || info.isSymbolicLink() || info.size > max) throw new Error('Not an allowed regular file.');
  return readFile(path);
}
export async function sourceSnapshot(root: string): Promise<Snapshot> {
  const git = (args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  const revision = git(['rev-parse', 'HEAD']);
  if (!REVISION.test(revision)) throw new Error('Invalid Git revision.');
  const paths = [...new Set(git(['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', 'production', 'src', 'pom.xml', 'README.md', '.gitignore', 'docs/PRODUCTION-WEBSITE-PRD.md']).split('\0').filter(publicInput))].sort();
  const files: Record<string, string> = {};
  for (const path of paths) files[path] = sha256(await regularBytes(resolve(root, path)));
  const changed = git(['diff', '--name-only', '--no-renames', 'HEAD', '-z', '--', 'production', 'src', 'pom.xml', 'README.md', '.gitignore', 'docs/PRODUCTION-WEBSITE-PRD.md']).split('\0').some(publicInput)
    || git(['ls-files', '--others', '--exclude-standard', '-z', '--', 'production', 'src', 'pom.xml', 'README.md', '.gitignore', 'docs/PRODUCTION-WEBSITE-PRD.md']).split('\0').some(publicInput);
  return { revision, inputSha256: sha256(JSON.stringify(files)), files, sourceState: changed ? 'working-tree-candidate' : 'committed-inputs' };
}
const validDate = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
function receipt(value: unknown): value is CheckReceipt {
  if (!value || typeof value !== 'object') return false;
  const r = value as Partial<CheckReceipt>;
  return r.version === 1 && r.command === COMMAND && typeof r.revision === 'string' && REVISION.test(r.revision)
    && typeof r.inputSha256 === 'string' && SHA.test(r.inputSha256) && typeof r.logSha256 === 'string' && SHA.test(r.logSha256)
    && validDate(r.startedAt) && validDate(r.finishedAt) && Date.parse(r.startedAt) <= Date.parse(r.finishedAt)
    && Number.isInteger(r.exitCode) && r.exitCode! >= 0 && r.exitCode! <= 255;
}
export function assessEvidence(snapshot: Snapshot, raw: unknown, logSha256: string | undefined, now: number): Evidence {
  if (raw === undefined) return { status: 'missing' };
  if (!receipt(raw) || Date.parse(raw.finishedAt) > now || !logSha256 || !SHA.test(logSha256)) return { status: 'invalid' };
  if (raw.inputSha256 !== snapshot.inputSha256) return { status: 'stale' };
  if (raw.logSha256 !== logSha256) return { status: 'mismatched' };
  return { status: raw.exitCode === 0 ? 'passed' : 'failed', logSha256, checkedRevision: raw.revision };
}
export function readinessReport(snapshot: Snapshot, evidence: Evidence) {
  // Fixed projection: no spread of config, receipt, environment, provider proof or
  // queue fields. This preparation tool has no authorization/activation evaluator.
  return {
    version: 1,
    revision: snapshot.revision,
    sourceFingerprint: snapshot.inputSha256,
    sourceState: snapshot.sourceState,
    inputCount: Object.keys(snapshot.files).length,
    implementation: {
      status: evidence.status,
      command: COMMAND,
      ...(evidence.checkedRevision && REVISION.test(evidence.checkedRevision) ? { checkedRevision: evidence.checkedRevision, revisionBinding: evidence.checkedRevision === snapshot.revision ? 'same-revision' : 'identical-inputs-at-current-revision' } : {}),
      ...(evidence.receiptSha256 && SHA.test(evidence.receiptSha256) ? { receiptSha256: evidence.receiptSha256 } : {}),
      ...(evidence.logSha256 && SHA.test(evidence.logSha256) ? { logSha256: evidence.logSha256 } : {}),
      scope: 'Typecheck, lint, automated tests and offline Worker build only. Local receipts are integrity bindings, not independent attestations.',
    },
    authorization: [
      { story: 'US-026', status: 'authorized-for-private-staging', state: 'owner authorized item26 private preservation and selected isolated staging import; historical volatile inquiry custody remains unknown; production promotion and cutover require separate future review and approval' },
      { story: 'US-028', status: 'requires-further-authorization', state: 'owner-deferred; actual controlled provider, identity, fulfillment, native CPU/budget and recovery proof remain unmet' },
      { story: 'US-029', status: 'blocked', state: 'explicit owner sign-off and all prior launch gates required; preparation/configuration/check success conveys no approval' },
    ],
    finalCutover: 'blocked',
    capabilityObservation: 'Required safe states below; no running instance, environment credentials, account or production binding was inspected.',
    currentSafeCapabilities: [
      'Isolated local preview and synthetic tests; no production administrator access attested.',
      'Required launch state: providers, live deposits, customer mail and supplier orders disabled.',
      'Unconfigured seasonal services are call-only; unapproved stories/photos stay hidden and merchandise unpurchasable.',
      'Unknown/stale/capped account capacity refuses affected new work; existing operations retain reconciliation obligations.',
      'Original demo/private records remain untouched; private preservation and isolated staging do not establish historical volatile inquiry custody.',
    ],
    remainingGates: [
      'Business-owned service register, domain/registrar initial and renewal costs, DNS and sender verification.',
      'Separate Tyson/Cooper Google subjects, roles, two-step/passkeys, invitations and independent recovery custody.',
      'Scoped provider accounts, identity/bank checks; approved terms, rates, cancellation/privacy policy.',
      'Tyson seasonal windows/equipment and per-trip hours/meeting/gear; approved story/portrait/testimonials.',
      'Current TPWD/lake guidance and photo rights/provenance owner review.',
      'Square published photos/listings/variants/stock, US50/DC shipping/tax/returns; Printful mapping/funding and stocked/supplier/mixed proof.',
      'US-028 actual Stripe 31-minute/72-hour, day2/day3, final-window, renewal/races/refunds/reconciliation; Google/Resend controlled proof.',
      'US-028 account-wide budgets/native CPU/backup/isolated restore, weekly encrypted off-provider copy and later deletion/payment authority.',
      'US-026 review of private source backup/volatile inquiry custody limitation, selected isolated import/exclusions/historical unpaid references and reconciled counts; no production promotion.',
      'Reviewed compatible rollback target preserving new D1/R2 data; final revision evidence and explicit US-029 launch approval.',
    ],
    register: 'production/LAUNCH.md',
    rollback: 'production/ROLLBACK.md',
  };
}
async function savedEvidence(root: string, snapshot: Snapshot): Promise<Evidence> {
  let bytes: Buffer;
  try { bytes = await regularBytes(resolve(root, EVIDENCE, 'check-receipt.json'), 4096); }
  catch (error) { return { status: (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'invalid' }; }
  try {
    const logSha = sha256(await regularBytes(resolve(root, EVIDENCE, 'check.log')));
    const result = assessEvidence(snapshot, JSON.parse(bytes.toString()), logSha, Date.now());
    return { ...result, receiptSha256: sha256(bytes) };
  } catch { return { status: 'invalid', receiptSha256: sha256(bytes) }; }
}
async function privateEvidenceDirectory(root: string): Promise<string> {
  let directory = root;
  for (const part of EVIDENCE.split('/')) {
    directory = resolve(directory, part);
    try {
      const info = await lstat(directory);
      if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Evidence directory unavailable.');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      await mkdir(directory, { mode: 0o700 });
    }
  }
  return directory;
}
const PRIVATE_WRITE = constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW;
async function runCheck(root: string): Promise<void> {
  const before = await sourceSnapshot(root);
  const directory = await privateEvidenceDirectory(root);
  for (const name of ['check.log', 'check-receipt.json', 'input-hashes.json']) {
    try {
      const info = await lstat(resolve(directory, name));
      if (!info.isFile() || info.isSymbolicLink()) throw new Error('Evidence output unavailable.');
    } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  }
  const handle = await open(resolve(directory, 'check.log'), PRIVATE_WRITE, 0o600);
  const log = handle.createWriteStream();
  const startedAt = new Date().toISOString();
  const exitCode = await new Promise<number>((done, reject) => {
    const child = spawn('npm', ['--prefix', 'production', 'run', 'check'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.pipe(log, { end: false }); child.stderr.pipe(log, { end: false });
    child.on('error', reject);
    child.on('close', code => log.end(() => done(code ?? 1)));
    log.on('error', reject);
  });
  const after = await sourceSnapshot(root);
  const check: CheckReceipt = { version: 1, command: COMMAND, revision: before.revision, inputSha256: before.inputSha256, startedAt, finishedAt: new Date().toISOString(), exitCode, logSha256: sha256(await regularBytes(resolve(directory, 'check.log'))) };
  await writeFile(resolve(directory, 'check-receipt.json'), JSON.stringify(check, null, 2) + '\n', { flag: PRIVATE_WRITE, mode: 0o600 });
  await writeFile(resolve(directory, 'input-hashes.json'), JSON.stringify(before.files, null, 2) + '\n', { flag: PRIVATE_WRITE, mode: 0o600 });
  if (after.revision !== before.revision || after.inputSha256 !== before.inputSha256) throw new Error('Inputs changed during check; receipt is stale.');
}
async function main() {
  if (process.argv.length > 3 || process.argv[2] && process.argv[2] !== '--check') throw new Error('Use no arguments or --check.');
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
  if (process.argv[2] === '--check') await runCheck(root);
  const snapshot = await sourceSnapshot(root);
  const evidence = await savedEvidence(root, snapshot);
  console.log(JSON.stringify(readinessReport(snapshot, evidence), null, 2));
  // Exit 0 means valid current offline check evidence, never permission to launch.
  process.exitCode = evidence.status === 'passed' ? 0 : 1;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(() => { console.error('Offline readiness report failed. Review source/evidence locally; no activation is available.'); process.exitCode = 1; });
}
