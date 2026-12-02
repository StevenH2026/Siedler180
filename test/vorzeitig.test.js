import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vorzeitigBeenden } from '../src/abend.js';
import { minutenProRunde, modusLabel, modusVon } from '../src/spielmodus.js';

const spiel = (runde, ergebnis, bestaetigt = ergebnis) => ({
  group_name: 'Gruppe A', runde, spieler_a: 'x', spieler_b: 'y',
  legs_a: ergebnis ? 2 : null, legs_b: ergebnis ? 1 : null, bestaetigt_von: bestaetigt ? 'x' : null,
});

test('vorzeitig: zwei volle Runden gespielt, Rest offen (wie 01.12.2026)', () => {
  const s = [spiel(1, true), spiel(1, true), spiel(2, true), spiel(2, true), spiel(3, false), spiel(3, false)];
  const r = vorzeitigBeenden(s);
  assert.equal(r.moeglich, true);
  assert.equal(r.bleibend, 4);
  assert.equal(r.wegfallend, 2);
});

test('vorzeitig: angefangene Runde verhindert das Beenden', () => {
  const r = vorzeitigBeenden([spiel(1, true), spiel(1, true), spiel(2, true), spiel(2, false)]);
  assert.equal(r.moeglich, false);
  assert.deepEqual(r.angefangen, ['Gruppe A, Runde 2']);
});

test('vorzeitig: eingetragen, aber nicht bestätigt zählt als angefangen', () => {
  const r = vorzeitigBeenden([spiel(1, true), spiel(1, true, false), spiel(2, false)]);
  assert.equal(r.moeglich, false);
});

test('vorzeitig: ohne Ergebnis oder schon komplett nicht möglich', () => {
  assert.equal(vorzeitigBeenden([spiel(1, false)]).moeglich, false);
  assert.equal(vorzeitigBeenden([spiel(1, true)]).moeglich, false);
});

test('Spielmodus: Vorgabe 501 DO, eigene Dauer geht vor', () => {
  assert.equal(modusVon({}), '501do');
  assert.equal(minutenProRunde({}), 25);
  assert.equal(minutenProRunde({ spielmodus: '301do' }), 20);
  assert.equal(minutenProRunde({ spielmodus: '501so' }), 15);
  assert.equal(minutenProRunde({ spielmodus: '301so' }), 12);
  assert.equal(minutenProRunde({ spielmodus: '501do', minuten_pro_runde: 30 }), 30);
  assert.equal(minutenProRunde({ spielmodus: 'xyz', minuten_pro_runde: 200 }), 25);
  assert.equal(modusLabel({ spielmodus: '301do' }), '301 Double Out, Best of 3 Legs');
});

test('Spielmodus Finale: Vorrunde 501 SO, Finale 501 DO', async () => {
  const { modusFinaleVon, modusKurz, modusLabel, minutenFinale, minutenProRunde } = await import('../src/spielmodus.js');
  const a = { spielmodus: '501so', spielmodus_finale: '501do' };
  assert.equal(modusFinaleVon(a), '501do');
  assert.equal(minutenProRunde(a), 15);
  assert.equal(minutenFinale(a), 25);
  assert.equal(modusKurz(a), '501 SO / Finale 501 DO');
  assert.equal(modusLabel(a), 'Vorrunde 501 Single Out, Finale 501 Double Out, Best of 3 Legs');
  const b = { spielmodus: '301do', minuten_pro_runde: 22 };
  assert.equal(modusFinaleVon(b), '301do');
  assert.equal(minutenFinale(b), 22);
  assert.equal(modusKurz(b), '301 DO');
});
