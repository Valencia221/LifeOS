import assert from 'node:assert/strict';
import { test } from 'node:test';
import { onColor } from '../src/color.ts';

test('el texto sobre el color de acento siempre se lee', () => {
  assert.equal(onColor('#007aff'), '#ffffff');
  assert.equal(onColor('#ffff99'), '#000000');
  assert.equal(onColor('#000000'), '#ffffff');
});
