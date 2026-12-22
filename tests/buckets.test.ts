import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bucketOf } from '../src/buckets.ts';

test('cada tarea abierta cae en una sola bandeja', () => {
  const at = (due_date: string | null, status = 'pending' as const) => bucketOf({ due_date, status }, '2026-12-22');
  assert.equal(at('2026-12-21'), 'overdue');
  assert.equal(at('2026-12-22'), 'today');
  assert.equal(at('2027-01-01'), 'upcoming');
  assert.equal(at(null), 'nodate');
  assert.equal(bucketOf({ due_date: null, status: 'done' }, '2026-12-22'), null);
});
