import { test } from 'node:test';
import assert from 'node:assert/strict';
import { modusFuerSpiel, modusKoVon, koAbweichend, modusKurz, modusLabel, minutenKo } from '../src/spielmodus.js';

// Wie der Abend am 08.12.2026: Vorrunde 301 SO, Finale 301 DO, K.-o.-Runde nicht eigens gesetzt.
const abend = { spielmodus: '301so', spielmodus_finale: '301do', spielmodus_ko: null };

test('Modus je Spiel nach der Regel (wie public.spielmodus_fuer)', () => {
  assert.equal(modusFuerSpiel(abend, { group_name: 'Gruppe A' }), '301so');
  assert.equal(modusFuerSpiel(abend, { group_name: 'KO Viertelfinale 1' }), '301so');
  assert.equal(modusFuerSpiel(abend, { group_name: 'KO Halbfinale 2' }), '301so');
  assert.equal(modusFuerSpiel(abend, { group_name: 'KO Platz 5–8 a' }), '301so');
  assert.equal(modusFuerSpiel(abend, { group_name: 'KO Finale' }), '301do');
  assert.equal(modusFuerSpiel(abend, { group_name: 'KO Spiel um Platz 3' }), '301do');
  assert.equal(modusFuerSpiel(abend, { group_name: 'Finale Rang 1' }), '301do');
});

test('Eigener K.-o.-Modus gilt für VF, HF und Platzierungen, nicht für Finale und Platz 3', () => {
  const a = { ...abend, spielmodus_ko: '501so' };
  assert.equal(modusKoVon(a), '501so');
  assert.equal(koAbweichend(a), true);
  assert.equal(modusFuerSpiel(a, { group_name: 'KO Viertelfinale 3' }), '501so');
  assert.equal(modusFuerSpiel(a, { group_name: 'KO Spiel um Platz 7' }), '501so');
  assert.equal(modusFuerSpiel(a, { group_name: 'KO Finale' }), '301do');
  assert.equal(modusFuerSpiel(a, { group_name: 'Gruppe B' }), '301so');
  assert.equal(minutenKo(a), 15);
  assert.equal(modusKurz(a), '301 SO / K.-o. 501 SO / Finale 301 DO');
  assert.equal(modusLabel(a), 'Vorrunde 301 Single Out, K.-o.-Runde 501 Single Out, Finale 301 Double Out, Best of 3 Legs');
});

test('Gespeicherter Modus eines gestarteten Spiels geht der Regel vor', () => {
  const a = { ...abend, spielmodus_ko: '501do' };
  assert.equal(modusFuerSpiel(a, { group_name: 'KO Viertelfinale 1', spielmodus: '301so' }), '301so');
});

test('Ohne Abweichungen bleibt die Anzeige wie bisher', () => {
  const a = { spielmodus: '501do' };
  assert.equal(koAbweichend(a), false);
  assert.equal(modusKurz(a), '501 DO');
  assert.equal(modusLabel(a), '501 Double Out, Best of 3 Legs');
  assert.equal(minutenKo(a), 25);
});
