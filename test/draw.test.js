import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planEvening, planFinale, roundRobin, gruppenAnzahl, turnierModi, turnierModusMinuten, verteileBoards } from '../src/draw.js';
import { SPIELMODI } from '../src/spielmodus.js';

// Deterministischer Zufall für reproduzierbare Tests.
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const ids = (n) => Array.from({ length: n }, (_, i) => `P${i + 1}`);

test('roundRobin: gerade Anzahl, jedes Paar genau einmal', () => {
  const rounds = roundRobin(['A', 'B', 'C', 'D']);
  assert.equal(rounds.length, 3);
  const pairs = rounds.flat().map((p) => p.slice().sort().join('-')).sort();
  assert.deepEqual(pairs, ['A-B', 'A-C', 'A-D', 'B-C', 'B-D', 'C-D']);
});

test('roundRobin: ungerade Anzahl, Freilos in jeder Runde', () => {
  const rounds = roundRobin(['A', 'B', 'C']);
  const pairs = rounds.flat().map((p) => p.slice().sort().join('-')).sort();
  assert.deepEqual(pairs, ['A-B', 'A-C', 'B-C']);
  for (const r of rounds) assert.equal(r.length, 1);
});

test('9 Spieler ergeben 3/3/3, 9 Spiele, 3 Slots, 21 min', () => {
  const plan = planEvening({ players: ids(9), boards: 3, rng: seeded(7) });
  assert.deepEqual(plan.groups.map((g) => g.players.length), [3, 3, 3]);
  assert.equal(plan.matchCount, 9);
  assert.equal(plan.slots.length, 3);
  assert.equal(plan.estimatedMinutes, 21);
  assert.deepEqual(plan.warnings, []);
});

test('12 Spieler: 4/4/4, 18 Spiele, 6 Slots', () => {
  const plan = planEvening({ players: ids(12), boards: 3, rng: seeded(7) });
  assert.deepEqual(plan.groups.map((g) => g.players.length), [4, 4, 4]);
  assert.equal(plan.matchCount, 18);
  assert.equal(plan.slots.length, 6);
  assert.equal(plan.estimatedMinutes, 42);
});

test('17 Spieler: 4 Gruppen 5/4/4/4, 28 Spiele', () => {
  const plan = planEvening({ players: ids(17), boards: 3, rng: seeded(5) });
  assert.deepEqual(plan.groups.map((g) => g.players.length).sort((a, b) => b - a), [5, 4, 4, 4]);
  assert.equal(plan.matchCount, 28);
});

test('Gruppenanzahl: faire Verteilung zuerst, Gruppengröße nahe 4', () => {
  assert.equal(gruppenAnzahl(6), 2);   // 3/3
  assert.equal(gruppenAnzahl(8), 2);   // 4/4
  assert.equal(gruppenAnzahl(9), 3);   // 3/3/3
  assert.equal(gruppenAnzahl(10), 2);  // 5/5
  assert.equal(gruppenAnzahl(12), 3);  // 4/4/4
  assert.equal(gruppenAnzahl(16), 4);  // 4/4/4/4
});

test('8 Spieler: jeder spielt genau 3 Vorrundenspiele', () => {
  const plan = planEvening({ players: ids(8), boards: 2, rng: seeded(3) });
  const anzahl = new Map();
  for (const slot of plan.slots) for (const m of slot) {
    anzahl.set(m.a, (anzahl.get(m.a) ?? 0) + 1);
    anzahl.set(m.b, (anzahl.get(m.b) ?? 0) + 1);
  }
  assert.deepEqual([...new Set(anzahl.values())], [3]);
});

test('jede Gruppe spielt jedes Paar genau einmal', () => {
  const plan = planEvening({ players: ids(12), boards: 3, rng: seeded(42) });
  for (const g of plan.groups) {
    const groupMatches = plan.slots
      .flat()
      .filter((m) => m.group === g.name)
      .map((m) => [m.a, m.b].sort().join('-'));
    assert.equal(new Set(groupMatches).size, groupMatches.length, 'keine Doppelpaarung');
    const erwartet = (g.players.length * (g.players.length - 1)) / 2;
    assert.equal(groupMatches.length, erwartet);
  }
});

test('kein Spieler spielt zweimal in derselben Spielrunde', () => {
  const plan = planEvening({ players: ids(13), boards: 2, rng: seeded(3) });
  for (const slot of plan.slots) {
    const seen = new Set();
    for (const m of slot) {
      assert.ok(!seen.has(m.a) && !seen.has(m.b), 'Doppelbelegung in Slot');
      seen.add(m.a);
      seen.add(m.b);
    }
    assert.ok(slot.length <= 2, 'nicht mehr Matches als Boards');
  }
});

test('Gruppengrößen unterscheiden sich höchstens um 1', () => {
  for (const n of [6, 7, 9, 13, 17]) {
    const plan = planEvening({ players: ids(n), boards: 4, rng: seeded(n) });
    const sizes = plan.groups.map((g) => g.players.length);
    assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, `n=${n}: ${sizes}`);
    assert.equal(sizes.reduce((a, b) => a + b, 0), n);
  }
});

test('Warnung, wenn die geschätzte Dauer die Zielzeit überschreitet', () => {
  // 12 Spieler, 1 Board: 18 Slots à 7 min = 126 min > 120 min
  const plan = planEvening({ players: ids(12), boards: 1, rng: seeded(1) });
  assert.equal(plan.estimatedMinutes, 126);
  assert.equal(plan.warnings.length, 1);
});

test('Fehlerfälle: zu wenige Spieler, ungültige Boards, doppelte Ids', () => {
  assert.throws(() => planEvening({ players: ids(2), boards: 2 }), /mindestens 3/);
  assert.throws(() => planEvening({ players: ids(6), boards: 0 }), /boards/);
  assert.throws(() => planEvening({ players: ['A', 'A', 'B', 'C', 'D', 'E'], boards: 2 }), /doppelte/);
});

test('8 Spieler, 3 Boards: 4/4, 12 Spiele', () => {
  const plan = planEvening({ players: ids(8), boards: 3, rng: seeded(11) });
  assert.deepEqual(plan.groups.map((g) => g.players.length), [4, 4]);
  assert.equal(plan.matchCount, 12);
});

test('Invarianten über viele Kombinationen: Paare, Slots, Boards, Spieler je Slot', () => {
  for (let n = 6; n <= 30; n++) {
    for (let boards = 1; boards <= 4; boards++) {
      const plan = planEvening({ players: ids(n), boards, rng: seeded(n * 10 + boards) });
      // Jedes Paar einer Gruppe genau einmal
      const paare = new Map();
      for (const slot of plan.slots) {
        assert.ok(slot.length <= boards, `n=${n} b=${boards}: Slot über Boardzahl`);
        const seen = new Set();
        for (const m of slot) {
          assert.ok(!seen.has(m.a) && !seen.has(m.b), `n=${n} b=${boards}: Doppelbelegung`);
          seen.add(m.a);
          seen.add(m.b);
          const key = `${m.group}#${[m.a, m.b].sort().join('|')}`;
          paare.set(key, (paare.get(key) ?? 0) + 1);
        }
      }
      for (const [key, count] of paare) assert.equal(count, 1, `n=${n} b=${boards}: ${key}`);
      const erwartet = plan.groups.reduce((s, g) => s + (g.players.length * (g.players.length - 1)) / 2, 0);
      assert.equal(plan.matchCount, erwartet, `n=${n} b=${boards}: Spieleanzahl`);
    }
  }
});

test('Finale: je Rang eine Gruppe, jeder gegen jeden, Slots eingehalten', () => {
  const rankGroups = [['A1', 'B1', 'C1'], ['A2', 'B2', 'C2'], ['A3', 'B3', 'C3']];
  const plan = planFinale({ rankGroups, boards: 3, rng: seeded(2) });
  assert.deepEqual(plan.groups.map((g) => g.name), ['Finale Rang 1', 'Finale Rang 2', 'Finale Rang 3']);
  assert.equal(plan.matchCount, 9);
  assert.equal(plan.slots.length, 3);
  for (const slot of plan.slots) {
    const spieler = slot.flatMap((m) => [m.a, m.b]);
    assert.equal(new Set(spieler).size, spieler.length, 'Doppelbelegung im Finale-Slot');
  }
});

test('Finale: Rang mit weniger als zwei Spielern entfällt', () => {
  const plan = planFinale({ rankGroups: [['A', 'B'], ['C']], boards: 3, rng: seeded(1) });
  assert.deepEqual(plan.groups.map((g) => g.name), ['Finale Rang 1']);
  assert.equal(plan.matchCount, 1);
});

test('3 bis 5 Spieler: eine Gruppe, Hin- und Rückrunde', () => {
  for (const [n, spiele] of [[3, 6], [4, 12], [5, 20]]) {
    const plan = planEvening({ players: ids(n), boards: 2, rng: seeded(3) });
    assert.equal(plan.groups.length, 1, `${n} Spieler`);
    assert.equal(plan.rueckrunde, true);
    assert.equal(plan.matchCount, spiele);
    // Jede Paarung genau zweimal, einmal mit getauschtem Anwurf.
    const alle = plan.slots.flat();
    const paare = new Map();
    for (const m of alle) {
      const k = [m.a, m.b].sort().join('-');
      paare.set(k, (paare.get(k) ?? 0) + 1);
    }
    assert.ok([...paare.values()].every((v) => v === 2));
    // Die Rückrunde beginnt erst, wenn die Hinrunde gepackt ist.
    const ersteRueck = plan.slots.findIndex((sl) => sl.some((m) => m.round > n - (n % 2 === 0 ? 1 : 0)));
    const letzteHin = plan.slots.findLastIndex((sl) => sl.some((m) => m.round <= n - (n % 2 === 0 ? 1 : 0)));
    assert.ok(letzteHin < ersteRueck);
  }
});

test('Nur Hinrunde auf Wunsch', () => {
  const plan = planEvening({ players: ids(5), boards: 2, rueckrunde: false, rng: seeded(3) });
  assert.equal(plan.rueckrunde, false);
  assert.equal(plan.matchCount, 10);
});

test('Ab 6 Spielern keine Rückrunde', () => {
  assert.equal(planEvening({ players: ids(6), boards: 2, rng: seeded(3) }).rueckrunde, false);
  assert.equal(planEvening({ players: ids(7), boards: 2, gruppen: 1, rng: seeded(3) }).rueckrunde, false);
});

test('6 Spieler bleiben bei zwei Gruppen', () => {
  const plan = planEvening({ players: ids(6), boards: 2, rng: seeded(3) });
  assert.deepEqual(plan.groups.map((g) => g.players.length), [3, 3]);
});

test('turnierModi: alle Gruppenzahlen mit und ohne Rückrunde, passende zuerst', () => {
  const modi = turnierModi({ players: 7, boards: 2 });
  assert.deepEqual(modi.map((m) => m.wert).sort(), ['1-h', '1-hr', '2-h', '2-hr', 'ko']);
  const passend = modi.filter((m) => m.passt);
  assert.ok(passend.length > 0);
  assert.ok(modi.findIndex((m) => !m.passt) === -1 || modi.findIndex((m) => !m.passt) >= passend.length);
  for (const m of modi) {
    assert.ok(['ideal', 'passt', 'zu kurz', 'zu lang'].includes(m.lage));
    if (m.gruppen >= 2) assert.ok(m.finaleSpiele > 0);
  }
});

test('turnierModi: 5 Spieler, 2 Boards: Hin- und Rückrunde passt, nur Hinrunde ist zu kurz', () => {
  const modi = turnierModi({ players: 5, boards: 2 });
  assert.equal(modi[0].wert, '1-hr');
  assert.equal(modi[0].minuten, 70);
  assert.equal(modi.find((m) => m.wert === '1-h').lage, 'zu kurz');
});

test('turnierModi: Spielabend 15.12.2026 (11 Spieler, 3 Boards, 301 SO) wird realistisch geschätzt', () => {
  // Gemessen: 165 min von der Auslosung bis zum letzten Ergebnis.
  const modi = turnierModi({ players: 11, boards: 3, minutesPerSlot: SPIELMODI['301so'].minutenProRunde });
  assert.equal(modi[0].wert, '3-h');
  assert.equal(modi[0].minuten, 162);
  assert.equal(modi[0].lage, 'passt');
});

test('turnierModi: weniger als 3 Spieler, keine Modi', () => {
  assert.deepEqual(turnierModi({ players: 2, boards: 2 }), []);
});

test('Finale: Platz 1 zum Schluss, schlechtere Plätze zuerst', () => {
  const plan = planFinale({ rankGroups: [['A1', 'B1'], ['A2', 'B2'], ['A3', 'B3']], boards: 2, rng: seeded(4) });
  const letzte = plan.slots[plan.slots.length - 1];
  assert.ok(letzte.some((m) => m.group === 'Finale Rang 1'));
  assert.ok(plan.slots.slice(0, -1).every((sl) => sl.every((m) => m.group !== 'Finale Rang 1')));
  // Im letzten Slot steht das Spiel um Platz 1 vorn (Board 1).
  assert.equal(letzte[0].group, 'Finale Rang 1');
});

test('Finale an einem Board: Rang 3, Rang 2, Rang 1', () => {
  const plan = planFinale({ rankGroups: [['A1', 'B1'], ['A2', 'B2'], ['A3', 'B3']], boards: 1, rng: seeded(4) });
  assert.deepEqual(plan.slots.map((sl) => sl[0].group), ['Finale Rang 3', 'Finale Rang 2', 'Finale Rang 1']);
});

// Boardverteilung (01.12.2026): jeder Spieler möglichst auf jedem Board.
function boardsJeSpieler(plan) {
  const m = new Map();
  for (const slot of plan.slots) for (const s of slot) for (const p of [s.a, s.b]) {
    if (!m.has(p)) m.set(p, { boards: new Set(), spiele: 0 });
    m.get(p).boards.add(s.board);
    m.get(p).spiele += 1;
  }
  return m;
}

test('Boards: jedes Spiel hat ein Board, in einer Runde kein Board doppelt', () => {
  for (const [n, b] of [[5, 2], [6, 3], [9, 3], [12, 3], [17, 3]]) {
    const plan = planEvening({ players: ids(n), boards: b, rng: seeded(3) });
    for (const slot of plan.slots) {
      const nummern = slot.map((s) => s.board);
      assert.ok(nummern.every((x) => Number.isInteger(x) && x >= 1 && x <= b));
      assert.equal(new Set(nummern).size, nummern.length);
      assert.deepEqual(nummern, nummern.slice().sort((x, y) => x - y));
    }
  }
});

test('Boards: Verteilung ändert weder Paarungen noch Runden', () => {
  const slots = [
    [{ group: 'A', round: 1, a: 1, b: 2 }, { group: 'A', round: 1, a: 3, b: 4 }],
    [{ group: 'A', round: 2, a: 1, b: 3 }, { group: 'A', round: 2, a: 2, b: 4 }],
    [{ group: 'A', round: 3, a: 1, b: 4 }],
  ];
  const neu = verteileBoards(slots, 3);
  assert.equal(neu.length, slots.length);
  neu.forEach((slot, i) => {
    const ohneBoard = slot.map(({ board, ...rest }) => JSON.stringify(rest)).sort();
    assert.deepEqual(ohneBoard, slots[i].map((m) => JSON.stringify(m)).sort());
  });
});

test('Boards: kleine Runde (5 oder 6 Spieler, eine Gruppe) bringt jeden auf jedes Board', () => {
  for (const [n, b] of [[5, 2], [5, 3], [6, 2], [6, 3], [7, 3], [8, 2]]) {
    for (let seed = 1; seed <= 30; seed++) {
      const plan = planEvening({ players: ids(n), boards: b, gruppen: 1, rng: seeded(seed) });
      for (const [p, x] of boardsJeSpieler(plan)) {
        assert.equal(x.boards.size, Math.min(b, x.spiele), `${n} Spieler, ${b} Boards, Seed ${seed}: ${p}`);
      }
    }
  }
});

test('Boards: zwei Gruppen bleiben nicht mehr auf festen Boards', () => {
  const plan = planEvening({ players: ids(6), boards: 2, gruppen: 2, rueckrunde: true, rng: seeded(4) });
  for (const [, x] of boardsJeSpieler(plan)) assert.equal(x.boards.size, 2);
});

test('2 Gruppen, 2 Boards (8 Spieler, wie 01.12.2026): Runden gemischt, Boards fair', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const plan = planEvening({ players: ids(8), boards: 2, gruppen: 2, rng: seeded(seed) });
    assert.equal(plan.slots.length, 6, 'Untergrenze 12 Spiele / 2 Boards');
    for (const slot of plan.slots) {
      assert.equal(new Set(slot.map((m) => m.group)).size, 2, `seed ${seed}: je Runde ein Spiel aus A und B`);
    }
    const z = new Map();
    for (const slot of plan.slots) for (const m of slot) for (const p of [m.a, m.b]) {
      if (!z.has(p)) z.set(p, [0, 0, 0]);
      z.get(p)[m.board] += 1;
    }
    for (const [p, arr] of z) {
      assert.ok(Math.abs(arr[1] - arr[2]) <= 1, `seed ${seed}: ${p} spielt ${arr[1]}× Board 1, ${arr[2]}× Board 2`);
    }
  }
});

test('turnierModi: Finale mit eigener Dauer je Runde', () => {
  const gleich = turnierModi({ players: 8, boards: 2, minutesPerSlot: 15 }).find((o) => o.wert === '2-h');
  const getrennt = turnierModi({ players: 8, boards: 2, minutesPerSlot: 15, minutesPerSlotFinale: 25 }).find((o) => o.wert === '2-h');
  const finaleRunden = (getrennt.minuten - gleich.minuten) / 10;
  assert.ok(Number.isInteger(finaleRunden) && finaleRunden > 0, 'Differenz = Finalrunden × 10 min');
});

test('Turniermodus K.-o.-Baum nur bei 7 oder 8 Spielern, mit Zeitschätzung aus dem Nachrücken', async () => {
  const { turnierModi } = await import('../src/draw.js');
  for (const n of [6, 9, 12]) {
    assert.ok(!turnierModi({ players: n, boards: 3, minutesPerSlot: 12 }).some((o) => o.ko), `${n} Spieler ohne K.-o.`);
  }
  const sieben = turnierModi({ players: 7, boards: 3, minutesPerSlot: 12, minutesPerSlotFinale: 20 }).find((o) => o.ko);
  assert.equal(sieben.wert, 'ko');
  assert.deepEqual(sieben.groessen, [4, 3]);
  assert.equal(sieben.minuten, 36 + 44);
  const acht = turnierModi({ players: 8, boards: 3, minutesPerSlot: 12, minutesPerSlotFinale: 20 }).find((o) => o.ko);
  assert.equal(acht.minuten, 48 + 60);
  assert.equal(acht.finaleSpiele, 12);
});

test('turnierModusMinuten: Gesamtdauer wie in der Auswahl, nicht nur Vorrunde (Testabend 18.12.2026)', () => {
  const opt = { players: 8, boards: 3, minutesPerSlot: 18, minutesPerSlotFinale: 25, minutesPerSlotKo: 18 };
  const modi = turnierModi(opt);
  const ko = modi.find((m) => m.wert === 'ko');
  assert.equal(turnierModusMinuten({ ...opt, wert: 'ko' }), ko.minuten);
  const vorrunde = planEvening({ players: [1, 2, 3, 4, 5, 6, 7, 8], boards: 3, gruppen: 2, rueckrunde: false, minutesPerSlot: 18, rng: seeded(1) });
  assert.ok(ko.minuten > vorrunde.estimatedMinutes);
  const zwei = modi.find((m) => m.wert === '2-h');
  assert.equal(turnierModusMinuten({ ...opt, wert: '2-h' }), zwei.minuten);
  assert.equal(turnierModusMinuten({ ...opt, wert: '9-h' }), null);
});

test('K.-o.-Baum: Platz 3 mit eigener Dauer verkürzt die Schätzung nicht über das Finale hinaus', async () => {
  const { koDauer } = await import('../src/draw.js');
  const wieFinale = koDauer({ players: 8, boards: 3, minutesPerSlot: 18, minutesPerSlotFinale: 30 });
  const p3kurz = koDauer({ players: 8, boards: 3, minutesPerSlot: 18, minutesPerSlotFinale: 30, minutesPerSlotP3: 18 });
  assert.ok(p3kurz.minuten <= wieFinale.minuten);
  assert.equal(p3kurz.spiele, wieFinale.spiele);
  const opt = { players: 8, boards: 3, minutesPerSlot: 18, minutesPerSlotFinale: 30, minutesPerSlotKo: 18 };
  assert.equal(turnierModusMinuten({ ...opt, wert: 'ko' }), turnierModusMinuten({ ...opt, minutesPerSlotP3: 30, wert: 'ko' }));
});
