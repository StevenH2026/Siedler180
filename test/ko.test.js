import { test } from 'node:test';
import assert from 'node:assert/strict';
import { koBaum, koFuellen, koPlaetze, KO, quelleText, koSeite, istKo } from '../src/ko.js';

const A = ['A1', 'A2', 'A3', 'A4'];

// Als Zeilen der Tabelle matches.
const zeilen = (baum) => baum.map((m) => ({
  id: m.group, group_name: m.group, reihe: m.reihe, board_plan: m.board,
  spieler_a: m.a, spieler_b: m.b, ko_quelle_a: m.quelle_a, ko_quelle_b: m.quelle_b,
  legs_a: null, legs_b: null, bestaetigt_von: null,
}));

// Alle Spiele der Reihe nach spielen; gewinnt(spiel) entscheidet, ob Spieler A gewinnt.
function durchspielen(spiele, gewinnt = () => true) {
  let stand = spiele;
  for (let i = 0; i < stand.length; i++) {
    stand = koFuellen(stand);
    const s = stand.slice().sort((x, y) => x.reihe - y.reihe)[i];
    const a = gewinnt(s);
    Object.assign(s, { legs_a: a ? 2 : 1, legs_b: a ? 1 : 2, bestaetigt_von: 'x' });
  }
  return koFuellen(stand);
}

test('8 Spieler: 12 Spiele, Viertelfinale überkreuz', () => {
  const baum = koBaum({ A, B: ['B1', 'B2', 'B3', 'B4'] });
  assert.equal(baum.length, 12);
  const vf = baum.filter((m) => m.group.includes('Viertelfinale')).map((m) => [m.a, m.b]);
  assert.deepEqual(vf, [['A1', 'B4'], ['B2', 'A3'], ['B1', 'A4'], ['A2', 'B3']]);
  const hf1 = baum.find((m) => m.group === KO.hf1);
  assert.equal(hf1.a, null);
  assert.equal(hf1.quelle_a, `S|${KO.vf1}`);
  assert.deepEqual(baum.map((m) => m.reihe), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
});

test('7 Spieler: A1 hat ein Freilos, ohne Platz 5–8 a und ohne Spiel um Platz 7', () => {
  const baum = koBaum({ A, B: ['B1', 'B2', 'B3'] });
  const namen = baum.map((m) => m.group);
  assert.ok(!namen.includes(KO.vf1));
  assert.ok(!namen.includes(KO.p58a));
  assert.ok(!namen.includes(KO.p7));
  assert.equal(baum.length, 9);
  const hf1 = baum.find((m) => m.group === KO.hf1);
  assert.equal(hf1.a, 'A1');
  assert.equal(hf1.quelle_b, `S|${KO.vf2}`);
  const p5 = baum.find((m) => m.group === KO.p5);
  assert.equal(p5.quelle_a, `V|${KO.vf2}`);
  assert.equal(p5.quelle_b, `S|${KO.p58b}`);
});

test('Falsche Spielerzahl wird abgelehnt', () => {
  assert.throws(() => koBaum({ A: ['a', 'b', 'c'], B: ['d', 'e', 'f'] }));
});

test('Boards: mit 2 Boards werden die Vorschläge umgelegt', () => {
  const baum = koBaum({ A, B: ['B1', 'B2', 'B3', 'B4'] }, 2);
  assert.ok(baum.every((m) => m.board >= 1 && m.board <= 2));
});

test('Sieger und Verlierer rücken in die Folgespiele', () => {
  const stand = durchspielen(zeilen(koBaum({ A, B: ['B1', 'B2', 'B3', 'B4'] })));
  const finale = stand.find((s) => s.group_name === KO.finale);
  // A gewinnt immer: VF1 A1, VF2 B2 -> HF1 A1; VF3 B1, VF4 A2 -> HF2 B1; Finale A1 – B1
  assert.deepEqual([finale.spieler_a, finale.spieler_b], ['A1', 'B1']);
  const p7 = stand.find((s) => s.group_name === KO.p7);
  assert.deepEqual([p7.spieler_a, p7.spieler_b], ['A3', 'B3']);
});

test('Platzierung 8 Spieler: alle Plätze 1–8, endgültig', () => {
  const stand = durchspielen(zeilen(koBaum({ A, B: ['B1', 'B2', 'B3', 'B4'] })));
  const { plaetze, endgueltig } = koPlaetze(stand);
  assert.equal(endgueltig, true);
  assert.deepEqual([...plaetze.entries()].sort((x, y) => x[1] - y[1]).map(([id]) => id),
    ['A1', 'B1', 'B2', 'A2', 'B4', 'A4', 'A3', 'B3']);
});

test('Platzierung 7 Spieler: Platz 7 ist der Verlierer des Platzierungsspiels', () => {
  const stand = durchspielen(zeilen(koBaum({ A, B: ['B1', 'B2', 'B3'] })), (s) => s.group_name !== KO.p58b);
  const { plaetze, endgueltig } = koPlaetze(stand);
  assert.equal(endgueltig, true);
  assert.equal(plaetze.size, 7);
  // Platz 5–8 b: A4 (Verlierer VF3) gegen B3 (Verlierer VF4), B gewinnt -> A4 ist Siebter
  assert.equal(plaetze.get('A4'), 7);
  assert.deepEqual([...plaetze.values()].sort(), [1, 2, 3, 4, 5, 6, 7]);
});

test('Unvollständiger Baum ist nicht endgültig', () => {
  const { endgueltig } = koPlaetze(zeilen(koBaum({ A, B: ['B1', 'B2', 'B3', 'B4'] })));
  assert.equal(endgueltig, false);
});

test('Anzeige offener Plätze', () => {
  assert.equal(quelleText(`S|${KO.vf2}`), 'Sieger VF2');
  assert.equal(quelleText(`V|${KO.hf1}`), 'Verlierer HF1');
  const hf = zeilen(koBaum({ A, B: ['B1', 'B2', 'B3'] })).find((s) => s.group_name === KO.hf1);
  assert.equal(koSeite(hf, 'a'), 'A1');
  assert.equal(koSeite(hf, 'b'), 'Sieger VF2');
  assert.ok(istKo(KO.finale));
  assert.ok(!istKo('Finale Rang 1'));
});
