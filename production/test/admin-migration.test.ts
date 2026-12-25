import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import { URL } from 'node:url';

const directory = new URL('../migrations/', import.meta.url);
const migrationName = '0022_admin_identity_setup.sql';
const intakeMigrationName = '0022_managed_intake.sql';
const oldName = '0020_admin_identity_setup.sql';
test('migration prefixes are unique and administrator setup follows 0021', () => {
  const names = readdirSync(directory).filter(name => name.endsWith('.sql')).sort();
  // Live d1_migrations records 0022_managed_intake.sql by this exact name, so renaming it would re-run it. Only this pair may share a prefix.
  assert.deepEqual(names.filter(name => name.startsWith('0022_')), [migrationName, intakeMigrationName]);
  const others = names.filter(name => !name.startsWith('0022_'));
  assert.equal(new Set(others.map(name => name.split('_')[0])).size, others.length);
  assert.ok(names.includes('0020_private_recovery.sql'));
  assert.ok(names.includes('0021_operational_circuits.sql'));
  assert.ok(names.indexOf('0021_operational_circuits.sql') < names.indexOf(migrationName));
  assert.equal(names.indexOf(intakeMigrationName), names.indexOf(migrationName) + 1);
  assert.ok(!names.includes(oldName));
});
