import { test } from 'node:test';
import assert from 'node:assert/strict';
import { naechstePartie, nachruecken, boardStreifen, boardAnzahl, warteschlange, simuliereDauer } from '../src/boards.js';
import { koBaum, koDoppelOut } from '../src/ko.js';
import { planEvening } from '../src/draw.js';

const T0 = Date.parse('2026-12-08T19:00:00Z');
const min = (m) => new Date(T0 + m * 60000).toISOString();

// Spiel in der Form der Tabelle matches.
const sp = (id, a, b, reihe, board_plan, extra = {}) => ({
  id, group_name: 'Gruppe A', spieler_a: a, spieler_b: b, legs_a: null, legs_b: null,
  bestaetigt_von: null, eingetragen_am: null, reihe, board_plan, board: null, zugeordnet_am: null, gestartet_am: null, ...extra,
});
const fertig = (s, minute) => Object.assign(s, { legs_a: 2, legs_b: 1, eingetragen_am: min(minute) });

test('Nachrücken: zu Beginn bekommt jedes Board die erste Partie seiner Runde', () => {
  const spiele = [
    sp('m1', 'A', 'B', 101, 1), sp('m2', 'C', 'D', 102, 2), sp('m3', 'E', 'F', 103, 3),
    sp('m4', 'A', 'C', 201, 1), sp('m5', 'B', 'E', 202, 2),
  ];
  const neu = nachruecken(spiele, { jetzt: T0 });
  assert.deepEqual(neu.filter((s) => s.board).map((s) => [s.id, s.board]), [['m1', 1], ['m2', 2], ['m3', 3]]);
});

test('Fall vom 01.12.: Spieler noch am anderen Board, die nächste spielbare Partie wird vorgezogen', () => {
  let spiele = nachruecken([
    sp('m1', 'A', 'B', 101, 1), sp('m2', 'C', 'D', 102, 2),
    sp('m3', 'A', 'C', 201, 1), // C spielt noch an Board 2
    sp('m4', 'B', 'E', 202, 2),
  ], { jetzt: T0, boards: 2 });
  fertig(spiele.find((s) => s.id === 'm1'), 10);
  spiele = nachruecken(spiele, { jetzt: T0 + 10 * 60000, boards: 2 });
  const board1 = spiele.find((s) => s.board === 1 && s.legs_a === null);
  // A–C wartet auf C, also kommt B–E an Board 1 (B ist gerade fertig, aber sonst ist nichts spielbar).
  assert.equal(board1.id, 'm4');
  assert.equal(spiele.find((s) => s.id === 'm3').zugeordnet_am, null);
});

test('Nachrücken überspringt Partien mit Spielern an einem anderen Board', () => {
  const spiele = [
    sp('lauf', 'A', 'B', 101, 2, { board: 2, zugeordnet_am: min(0) }),
    sp('x', 'A', 'C', 201, 1),
    sp('y', 'D', 'E', 202, 1),
  ];
  assert.equal(naechstePartie(spiele, 1, { jetzt: T0 }).id, 'y');
});

test('Pausenregel: wer gerade fertig ist, kommt nur dran, wenn sonst nichts spielbar ist', () => {
  const spiele = [
    fertig(sp('alt', 'A', 'B', 101, 1, { board: 1, zugeordnet_am: min(0) }), 10),
    sp('x', 'A', 'C', 201, 1),
    sp('y', 'D', 'E', 202, 2),
  ];
  assert.equal(naechstePartie(spiele, 1, { jetzt: T0 + 12 * 60000 }).id, 'y');
  // Nach 5 Minuten gilt die Pause nicht mehr.
  assert.equal(naechstePartie(spiele, 1, { jetzt: T0 + 16 * 60000 }).id, 'x');
  // Ist nur die Partie mit dem gerade fertigen Spieler spielbar, kommt sie trotzdem dran.
  const nurX = spiele.filter((s) => s.id !== 'y');
  assert.equal(naechstePartie(nurX, 1, { jetzt: T0 + 12 * 60000 }).id, 'x');
});

test('Bei gleicher Reihenfolge bevorzugt das Board seine ausgeloste Partie', () => {
  const spiele = [sp('p1', 'A', 'B', 100, 1), sp('p2', 'C', 'D', 100, 2)];
  assert.equal(naechstePartie(spiele, 2, { jetzt: T0 }).id, 'p2');
});

test('Ein eingetragenes, noch unbestätigtes Ergebnis gibt das Board frei', () => {
  const spiele = [
    sp('a', 'A', 'B', 101, 1, { board: 1, zugeordnet_am: min(0), legs_a: 2, legs_b: 0, eingetragen_am: min(10) }),
    sp('b', 'C', 'D', 201, 1),
  ];
  const neu = nachruecken(spiele, { jetzt: T0 + 11 * 60000 });
  assert.equal(neu.find((s) => s.id === 'b').board, 1);
});

test('Board-Anzahl: höchstes ausgelostes Board der laufenden Phase', () => {
  const spiele = [
    fertig(sp('g', 'A', 'B', 101, 3), 1),
    { ...sp('f', 'A', 'B', 1, 1), group_name: 'Finale Rang 1' },
  ];
  assert.equal(boardAnzahl(spiele), 1);
});

test('Streifen: laufende und dran-Partien, danach die voraussichtlich nächste', () => {
  const spiele = [
    sp('m1', 'A', 'B', 101, 1, { board: 1, zugeordnet_am: min(0), gestartet_am: min(1) }),
    sp('m2', 'C', 'D', 102, 2, { board: 2, zugeordnet_am: min(2) }),
    sp('m3', 'A', 'C', 201, 1),
    sp('m4', 'B', 'D', 202, 2),
  ];
  const z = boardStreifen(spiele, { boards: 2 });
  assert.equal(z[0].zustand, 'laeuft');
  assert.equal(z[1].zustand, 'dran');
  // Board 1 wird zuerst frei: A und B sind dann frei, C steht noch an Board 2 -> m4 (B–D)? D auch an Board 2.
  // Also wartet m3/m4, bis Board 2 fertig ist.
  assert.equal(z[0].danach.id, 'm3');
  assert.deepEqual(z[0].grund, { art: 'spieler', spieler: ['C'] });
  assert.equal(z[1].danach.id, 'm4');
  assert.equal(z[1].grund, null);
});

test('Streifen: freies Board ohne spielbare Partie zeigt, worauf es wartet', () => {
  const spiele = [
    sp('m1', 'A', 'B', 101, 1, { board: 1, zugeordnet_am: min(0) }),
    sp('m2', 'A', 'C', 201, 2),
  ];
  const z = boardStreifen(spiele, { boards: 2 });
  assert.equal(z[1].zustand, 'frei');
});

test('Warteschlange in Spielreihenfolge', () => {
  const spiele = [sp('b', 'A', 'B', 202, 1), sp('a', 'C', 'D', 101, 2)];
  assert.deepEqual(warteschlange(spiele).map((s) => s.id), ['a', 'b']);
});

// K.-o.-Baum als Spielliste wie nach ko_auslosen.
function koSpiele(n, boards = 3) {
  const A = ['A1', 'A2', 'A3', 'A4'];
  const B = n === 8 ? ['B1', 'B2', 'B3', 'B4'] : ['B1', 'B2', 'B3'];
  return koBaum({ A, B }, boards).map((m) => ({
    id: m.group, group_name: m.group, reihe: m.reihe, board_plan: m.board,
    spieler_a: m.a, spieler_b: m.b, ko_quelle_a: m.quelle_a, ko_quelle_b: m.quelle_b,
  }));
}

test('Dauer K.-o.-Baum, 8 Spieler, 3 Boards, 301 SO 12 min / DO 20 min: 60 min (Konzept)', () => {
  const dauer = (s) => (koDoppelOut(s.group_name) ? 20 : 12);
  assert.equal(simuliereDauer(koSpiele(8), { boards: 3, dauer }), 60);
});

test('Dauer K.-o.-Baum, 7 Spieler, 3 Boards: 44 min', () => {
  const dauer = (s) => (koDoppelOut(s.group_name) ? 20 : 12);
  // VF2–4 (12), HF1 + HF2 + Platz 5–8 (12), Finale/Platz 3 (20), Spiel um 5 parallel (12)
  assert.equal(simuliereDauer(koSpiele(7), { boards: 3, dauer }), 44);
});

test('Vorrunde 2×4 mit 3 Boards und Nachrücken: 4 Runden à 12 min', () => {
  const plan = planEvening({ players: [1, 2, 3, 4, 5, 6, 7, 8], boards: 3, gruppen: 2, rng: () => 0.3 });
  const spiele = plan.slots.flatMap((slot, i) => slot.map((m) => ({
    group_name: m.group, spieler_a: m.a, spieler_b: m.b, reihe: (i + 1) * 100 + m.board, board_plan: m.board,
  })));
  assert.equal(simuliereDauer(spiele, { boards: 3, dauer: () => 12 }), 48);
});
