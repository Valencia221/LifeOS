import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flushSave, scheduleSave } from '../src/services/autosave.ts';

test('flush guarda solo la última versión, una vez', async () => {
  const saved: string[] = [];
  scheduleSave(async () => saved.push('a'), 10_000);
  scheduleSave(async () => saved.push('b'), 10_000);
  await flushSave();
  await flushSave();
  assert.deepEqual(saved, ['b']);
});

test('si falla, el cambio queda pendiente', async () => {
  let attempts = 0;
  scheduleSave(async () => {
    if (++attempts === 1) throw new Error('disco');
  }, 10_000);
  await assert.rejects(flushSave());
  await flushSave();
  assert.equal(attempts, 2);
});
