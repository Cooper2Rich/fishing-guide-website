import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture } from './sqlite-fixture.ts';

test('fresh SQLite migrations initialize pricing and pass integrity checks', t => {
  const f = fixture(); t.after(f.close);
  assert.deepEqual({ ...f.db.prepare('SELECT * FROM current_prices').get() }, { singleton: 1, price_version_id: null });
  assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
  assert.equal(f.db.prepare('PRAGMA integrity_check').get()?.integrity_check, 'ok');
});
