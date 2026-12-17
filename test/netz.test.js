import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fehlerText, zeitlimit } from '../src/netz.js';

test('fehlerText: Verbindungsfehler der verschiedenen Browser auf Deutsch', () => {
  for (const m of ['AbortError: This operation was aborted', 'TypeError: Failed to fetch', 'TypeError: Load failed', 'NetworkError when attempting to fetch resource.']) {
    assert.match(fehlerText({ message: m }), /^Keine Verbindung/);
  }
});

test('fehlerText: abgelaufene Anmeldung und Meldungen der Datenbank', () => {
  assert.match(fehlerText({ message: 'JWT expired' }), /Anmeldung ist abgelaufen/);
  assert.match(fehlerText({ message: 'nicht angemeldet' }), /Anmeldung ist abgelaufen/);
  assert.equal(fehlerText({ message: 'Ergebnis ist bereits bestätigt' }), 'Ergebnis ist bereits bestätigt');
});

test('zeitlimit bricht nach der Frist ab', async () => {
  const signal = zeitlimit(20);
  assert.equal(signal.aborted, false);
  await new Promise((r) => { setTimeout(r, 60); });
  assert.equal(signal.aborted, true);
});
