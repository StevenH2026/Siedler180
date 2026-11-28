import { test } from 'node:test';
import assert from 'node:assert/strict';
import { berlinZuIso, isoZuBerlin } from '../src/zeit.js';

test('Winterzeit: Berlin 19:00 ist 18:00 UTC', () => {
  assert.equal(berlinZuIso('2026-12-06T19:00'), '2026-12-06T18:00:00.000Z');
  assert.equal(isoZuBerlin('2026-12-06T18:00:00Z'), '2026-12-06T19:00');
});

test('Sommerzeit: Berlin 19:00 ist 17:00 UTC', () => {
  assert.equal(berlinZuIso('2027-06-10T19:00'), '2027-06-10T17:00:00.000Z');
  assert.equal(isoZuBerlin('2027-06-10T17:00:00+00:00'), '2027-06-10T19:00');
});

test('Hin und zurück ergibt dieselbe Ortszeit', () => {
  for (const lokal of ['2026-11-30T19:00', '2027-03-28T12:00', '2027-10-31T12:00', '2026-12-31T23:59']) {
    assert.equal(isoZuBerlin(berlinZuIso(lokal)), lokal);
  }
});

test('Ungültige Eingabe wird abgelehnt', () => {
  assert.throws(() => berlinZuIso(''), /Ungültige/);
  assert.throws(() => berlinZuIso('6.12.2026 19:00'), /Ungültige/);
});
