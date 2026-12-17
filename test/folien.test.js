import { test } from 'node:test';
import assert from 'node:assert/strict';
import { folienPlan, phaseVon } from '../src/folien.js';

const spiel = (group_name, a, b, ergebnis = null, bestaetigt = true) => ({
  id: `${group_name}-${a}${b}`, group_name, runde: 1, slot: 1, board: 1, spieler_a: a, spieler_b: b,
  legs_a: ergebnis?.[0] ?? null, legs_b: ergebnis?.[1] ?? null, bestaetigt_von: ergebnis && bestaetigt ? 'x' : null,
});
const gruppe = (name, [a, b, c], fertig) => [
  spiel(name, a, b, [2, 0]), spiel(name, a, c, fertig ? [2, 0] : null), spiel(name, b, c, fertig ? [2, 0] : null),
];
const offen = [...gruppe('Gruppe A', ['A1', 'A2', 'A3'], false), ...gruppe('Gruppe B', ['B1', 'B2', 'B3'], false)];
const vorrunde = [...gruppe('Gruppe A', ['A1', 'A2', 'A3'], true), ...gruppe('Gruppe B', ['B1', 'B2', 'B3'], true)];
const finale = (erg, best = true) => [1, 2, 3].map((r) => spiel(`Finale Rang ${r}`, `A${r}`, `B${r}`, erg, best));
const typen = (ansicht, spiele, o = {}) => folienPlan({ ansicht, spiele, ...o }).map((f) => f.typ);

test('Automatisch: Vorrunde zeigt Spielplan und alle Gruppen, auch bis das Finale ausgelost ist', () => {
  assert.deepEqual(typen('automatik', offen), ['spielplan', 'alle']);
  assert.deepEqual(typen('automatik', vorrunde), ['spielplan', 'alle']);
  assert.equal(phaseVon(vorrunde), 'vorrunde');
});

test('Automatisch: nach der Auslosung nur Finale bzw. Turnierbaum', () => {
  assert.deepEqual(typen('automatik', [...vorrunde, ...finale(null)]), ['finalgruppen']);
  assert.deepEqual(typen('automatik', [...vorrunde, ...finale([2, 1], false)]), ['finalgruppen'], 'unbestätigt ist noch nicht fertig');
  assert.deepEqual(typen('automatik', [...vorrunde, spiel('KO Halbfinale 1', 'A1', 'B2')], { turniermodus: 'ko' }), ['ko']);
});

test('Automatisch: am Ende Platzierung und Ergebnisse, nach dem Werten dazu die Gesamtrangliste', () => {
  const alles = [...vorrunde, ...finale([2, 1])];
  assert.deepEqual(typen('automatik', alles), ['rangliste', 'ergebnisse']);
  assert.deepEqual(typen('automatik', alles, { beendet: true, gesamtAnzahl: 20 }), ['rangliste', 'ergebnisse', 'gesamt', 'gesamt']);
});

test('Automatisch: offener Gleichstand im Finale ruft zum Ausbullen auf', () => {
  const kreis = [spiel('Finale Rang 1', 'A1', 'B1', [2, 1]), spiel('Finale Rang 1', 'B1', 'C1', [2, 1]), spiel('Finale Rang 1', 'C1', 'A1', [2, 1])];
  assert.deepEqual(typen('automatik', [...vorrunde, ...kreis]), ['spielplan', 'finalgruppen']);
});

test('Automatisch: eine Gruppe ohne Finale', () => {
  assert.deepEqual(typen('automatik', gruppe('Gruppe A', ['A1', 'A2', 'A3'], false)), ['spielplan', 'alle']);
  assert.deepEqual(typen('automatik', gruppe('Gruppe A', ['A1', 'A2', 'A3'], true)), ['rangliste', 'ergebnisse']);
});

test('Feste Ansichten bleiben in jeder Phase stehen, auch nach dem Werten', () => {
  const alles = [...vorrunde, ...finale([2, 1])];
  for (const [ansicht, typ] of [['nur-spielplan', 'spielplan'], ['nur-vorrunde', 'alle'], ['nur-finale', 'finalgruppen']]) {
    for (const s of [offen, vorrunde, alles]) assert.deepEqual(typen(ansicht, s), [typ]);
    assert.deepEqual(typen(ansicht, alles, { beendet: true }), [typ]);
  }
  assert.deepEqual(typen('nur-baum', offen, { turniermodus: 'ko' }), ['ko']);
});

test('Feste Ansicht, die nicht zum Abend passt, zeigt einen Hinweis statt einer leeren Seite', () => {
  assert.match(folienPlan({ ansicht: 'nur-baum', spiele: offen })[0].text, /Finalgruppen/);
  assert.match(folienPlan({ ansicht: 'nur-finale', spiele: offen, turniermodus: 'ko' })[0].text, /Turnierbaum/);
  assert.match(folienPlan({ ansicht: 'nur-finale', spiele: gruppe('Gruppe A', ['A1', 'A2', 'A3'], false) })[0].text, /ohne Finale/);
});

test('Bisherige Durchläufe bleiben wie in 1.4.7', () => {
  assert.deepEqual(typen('durchlauf', offen), ['spielplan', 'gruppe', 'gruppe', 'finale', 'rangliste']);
  assert.deepEqual(typen('seite', offen), ['spielplan', 'alle', 'finale', 'rangliste']);
  assert.deepEqual(typen('durchlauf', [...vorrunde, ...finale([2, 1])]), ['gruppe', 'gruppe', 'finale', 'ergebnisse', 'rangliste']);
  assert.deepEqual(typen('automatik', []), []);
});
