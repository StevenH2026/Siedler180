import { test } from 'node:test';
import assert from 'node:assert/strict';
import { namensTeile } from '../src/avatar.js';

const hat = (n) => ['Snowball', 'Triple 1'].includes(n);

test('Avatar: einzelner Name', () => {
  assert.deepEqual(namensTeile('Snowball', hat), [{ name: 'Snowball' }]);
  assert.deepEqual(namensTeile('  Triple 1 ', hat), [{ name: 'Triple 1' }]);
});

test('Avatar: Paarung, auch wenn nur einer ein Bild hat', () => {
  assert.deepEqual(namensTeile('Snowball – Eric', hat), [{ name: 'Snowball' }, { text: ' – ' }, { name: 'Eric' }]);
});

test('Avatar: andere Texte bleiben unberührt', () => {
  assert.equal(namensTeile('Eric', hat), null);
  assert.equal(namensTeile('Eric – Bernie', hat), null);
  assert.equal(namensTeile('Hallo Snowball', hat), null);
  assert.equal(namensTeile('', hat), null);
});
