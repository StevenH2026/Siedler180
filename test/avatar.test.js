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

test('Avatar: Paarung mit Vorsatz und Zusatz (seit 1.4.4)', () => {
  assert.deepEqual(namensTeile('VF1: Snowball – Eric', hat),
    [{ text: 'VF1: ' }, { name: 'Snowball' }, { text: ' – ' }, { name: 'Eric' }]);
  assert.deepEqual(namensTeile('VF1: Eric – Snowball', hat),
    [{ text: 'VF1: ' }, { name: 'Eric' }, { text: ' – ' }, { name: 'Snowball' }]);
  assert.deepEqual(namensTeile('Danach: Triple 1 – Eric (wartet auf Eric)', hat),
    [{ text: 'Danach: ' }, { name: 'Triple 1' }, { text: ' – ' }, { name: 'Eric' }, { text: ' (wartet auf Eric)' }]);
  assert.equal(namensTeile('VF2: Eric – Bernie', hat), null);
});
