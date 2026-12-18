import { koBaum, koDoppelOut, KO, KO_SPIELER } from './ko.js';
import { simuliereDauer } from './boards.js';

// Abendform: Gruppen so wählen, dass die Spiele fair verteilt sind (erste Priorität), danach
// Round-Robin pro Gruppe und Aufteilung auf Spielrunden (Slots). Danach Finale nach Rängen.
// Reine Funktionen, keine Abhängigkeiten. Zufall ist injizierbar (rng), damit Tests deterministisch sind.

export const MIN_PLAYERS = 3; // 3 bis 5 Spieler: eine Gruppe, alle gegen alle, kein Finale
export const MIN_GROUP = 3; // jeder Spieler soll mindestens 2 Gruppenspiele haben
export const MAX_GROUP = 5;

/**
 * Gruppenanzahl für n Spieler. Erste Priorität: gleich große Gruppen, denn dann spielt jeder
 * gleich viele Spiele. Danach: Gruppengröße möglichst nahe 4. Gruppen zwischen 3 und 5 Spielern.
 * 3 bis 5 Spieler bilden eine einzige Gruppe (alle gegen alle); ein Finale gibt es dann nicht.
 * Ist keine gleich große Aufteilung möglich, wird der Größenunterschied auf 1 begrenzt.
 */
export function gruppenAnzahl(n) {
  // Kleine Runde: eine Gruppe reicht, zwei Gruppen hätten weniger als MIN_GROUP Spieler.
  if (n >= MIN_PLAYERS && n < 2 * MIN_GROUP) return 1;
  const kandidaten = [];
  for (let g = 2; g <= Math.floor(n / MIN_GROUP); g++) {
    const kleinst = Math.floor(n / g);
    const groesst = Math.ceil(n / g);
    if (kleinst < MIN_GROUP || groesst > MAX_GROUP) continue;
    kandidaten.push({ g, ungleich: groesst - kleinst, abstand: Math.abs(n / g - 4) });
  }
  if (kandidaten.length === 0) {
    throw new Error(`keine passende Gruppenaufteilung für ${n} Spieler`);
  }
  kandidaten.sort((a, b) => a.ungleich - b.ungleich || a.abstand - b.abstand);
  return kandidaten[0].g;
}

/**
 * Plant die Gruppenphase eines Spielabends.
 * @param {object} opts
 * @param {Array<string|number>} opts.players  Anwesende (Ids)
 * @param {number} opts.boards                 verfügbare Boards
 * @param {number|null} [opts.gruppen]         feste Gruppenanzahl, sonst automatisch
 * @param {boolean|null} [opts.rueckrunde]     jeder zweimal gegen jeden; Standard: nur bei einer
 *                                             einzigen Gruppe mit höchstens MAX_GROUP Spielern
 * @param {number} [opts.minutesPerSlot=7]     geschätzte Dauer einer Spielrunde
 * @param {number} [opts.targetMinutes=120]    Zielzeit des Abends
 * @param {() => number} [opts.rng=Math.random]
 */
export function planEvening({
  players,
  boards,
  gruppen = null,
  rueckrunde = null,
  minutesPerSlot = 7,
  targetMinutes = 120,
  rng = Math.random,
}) {
  if (!Number.isInteger(boards) || boards < 1) {
    throw new Error('boards muss eine ganze Zahl >= 1 sein');
  }
  if (players.length < MIN_PLAYERS) {
    throw new Error(`mindestens ${MIN_PLAYERS} Spieler nötig, angemeldet: ${players.length}`);
  }
  if (new Set(players).size !== players.length) {
    throw new Error('doppelte Spieler-Ids in der Anmeldung');
  }

  const shuffled = shuffle(players, rng);

  // Gleichmäßig verteilen: Gruppengrößen unterscheiden sich um höchstens 1.
  if (gruppen !== null && (!Number.isInteger(gruppen) || gruppen < 1 || gruppen > players.length)) {
    throw new Error('gruppen muss zwischen 1 und der Spielerzahl liegen');
  }
  const anzahl = gruppen ?? gruppenAnzahl(players.length);
  const groups = Array.from({ length: anzahl }, (_, i) => ({
    name: `Gruppe ${String.fromCharCode(65 + i)}`,
    players: [],
  }));
  shuffled.forEach((p, i) => groups[i % anzahl].players.push(p));

  const matches = roundRobinMatches(groups, (g) => g.name);
  // Kleine Runde (eine Gruppe, 3 bis 5 Spieler): Hin- und Rückrunde, damit der Abend nicht nach
  // einer halben Stunde vorbei ist. Die Rückrunde wird getrennt gepackt und folgt der Hinrunde,
  // so spielt niemand dieselbe Paarung zweimal hintereinander in der Hinrunde.
  const mitRueckrunde = rueckrunde ?? (anzahl === 1 && players.length <= MAX_GROUP);
  let slots = packSlots(matches, boards, rng);
  if (mitRueckrunde) {
    const runden = Math.max(0, ...matches.map((m) => m.round));
    const rueck = matches.map((m) => ({ group: m.group, round: m.round + runden, a: m.b, b: m.a }));
    slots = [...slots, ...packSlots(rueck, boards, rng)];
  }
  slots = verteileBoards(slots, boards);
  return { ...summarize({ groups, slots, boards, minutesPerSlot, targetMinutes }), rueckrunde: mitRueckrunde };
}

/**
 * Vergibt die Boards (Entscheidung 01.12.2026): Jeder Spieler soll möglichst auf jedem Board spielen.
 * Runde für Runde werden die Spiele so auf die Boards gelegt, dass die Spieler möglichst auf ein
 * Board kommen, auf dem sie noch selten standen. Paarungen und Runden bleiben unverändert;
 * jedes Spiel bekommt die Eigenschaft `board`, die Runde ist danach nach Board sortiert.
 * Eine Garantie gibt es nicht: Wer weniger Spiele als Boards hat, kann nicht überall spielen.
 */
export function verteileBoards(slots, boards) {
  const zaehler = new Map(); // Spieler -> Array der Einsätze je Board
  const anzahl = (p, b) => zaehler.get(p)?.[b] ?? 0;
  const kosten = (m, b) => anzahl(m.a, b) ** 2 + anzahl(m.b, b) ** 2;
  const erste = slots.map((slot) => {
    let beste = null;
    let besteKosten = Infinity;
    const belegt = new Array(boards + 1).fill(false);
    const wahl = [];
    // Vollständige Suche bei wenigen Boards, sonst gierig (jedes Spiel nimmt das günstigste freie Board).
    if (boards <= 8) {
      const suche = (i, summe) => {
        if (summe >= besteKosten) return;
        if (i === slot.length) {
          besteKosten = summe;
          beste = wahl.slice();
          return;
        }
        for (let b = 1; b <= boards; b++) {
          if (belegt[b]) continue;
          belegt[b] = true;
          wahl.push(b);
          // Kleiner Zuschlag je Boardnummer: bei Gleichstand die vorderen Boards.
          suche(i + 1, summe + kosten(slot[i], b) + b * 1e-6);
          wahl.pop();
          belegt[b] = false;
        }
      };
      suche(0, 0);
    } else {
      beste = slot.map((m) => {
        let bb = 0;
        for (let b = 1; b <= boards; b++) {
          if (!belegt[b] && (bb === 0 || kosten(m, b) < kosten(m, bb))) bb = b;
        }
        belegt[bb] = true;
        return bb;
      });
    }
    const neu = slot.map((m, i) => ({ ...m, board: beste[i] }));
    for (const m of neu) {
      for (const p of [m.a, m.b]) {
        if (!zaehler.has(p)) zaehler.set(p, new Array(boards + 1).fill(0));
        zaehler.get(p)[m.board] += 1;
      }
    }
    return neu;
  });
  return nachbessern(erste, boards).map((slot) => slot.slice().sort((x, y) => x.board - y.board));
}

// Gesamtkosten: je Spieler und Board die Anzahl der Einsätze zum Quadrat (Wiederholungen kosten mehr).
function boardKosten(slots, boards) {
  const z = new Map();
  for (const slot of slots) for (const m of slot) for (const p of [m.a, m.b]) {
    if (!z.has(p)) z.set(p, new Array(boards + 1).fill(0));
    z.get(p)[m.board] += 1;
  }
  let summe = 0;
  for (const arr of z.values()) for (const c of arr) summe += c * c;
  return summe;
}

// Lokale Verbesserung über den ganzen Abend: innerhalb einer Runde zwei Spiele die Boards tauschen
// lassen oder ein Spiel auf ein freies Board legen, solange das die Gesamtkosten senkt.
function nachbessern(slots, boards) {
  let aktuell = boardKosten(slots, boards);
  for (let durchlauf = 0; durchlauf < 50; durchlauf++) {
    let besser = false;
    for (const slot of slots) {
      for (let i = 0; i < slot.length; i++) {
        for (let b = 1; b <= boards; b++) {
          const alt = slot[i].board;
          if (b === alt) continue;
          const j = slot.findIndex((m) => m.board === b);
          slot[i].board = b;
          if (j >= 0) slot[j].board = alt;
          const neu = boardKosten(slots, boards);
          if (neu < aktuell) {
            aktuell = neu;
            besser = true;
          } else {
            slot[i].board = alt;
            if (j >= 0) slot[j].board = b;
          }
        }
      }
    }
    if (!besser) break;
  }
  return slots;
}

/**
 * Plant das Finale: je Rang eine Gruppe (alle Ersten, alle Zweiten, ...).
 * @param {object} opts
 * @param {Array<Array<string|number>>} opts.rankGroups  Spieler je Rang, Index 0 = Rang 1
 */
export function planFinale({
  rankGroups,
  boards,
  minutesPerSlot = 7,
  targetMinutes = 120,
  rng = Math.random,
}) {
  if (!Number.isInteger(boards) || boards < 1) {
    throw new Error('boards muss eine ganze Zahl >= 1 sein');
  }
  const groups = rankGroups
    .map((players, i) => ({ name: `Finale Rang ${i + 1}`, players: players.slice() }))
    .filter((g) => g.players.length >= 2);
  const matches = roundRobinMatches(groups, (g) => g.name);
  // Reihenfolge (Entscheidung 21.11.2026): die Plätze von hinten nach vorn ausspielen,
  // das Spiel um Platz 1 zum Schluss. Runden sind voneinander unabhängig und dürfen umsortiert werden.
  const rang = (m) => Number(m.group.replace('Finale Rang ', '')) || 0;
  const slots = packSlots(matches, boards, rng)
    .map((slot) => slot.slice().sort((x, y) => rang(x) - rang(y)))
    .map((slot, i) => ({ slot, i, besterRang: Math.min(...slot.map(rang)) }))
    .sort((x, y) => y.besterRang - x.besterRang || x.i - y.i)
    .map((x) => x.slot);
  return summarize({ groups, slots, boards, minutesPerSlot, targetMinutes });
}

function roundRobinMatches(groups, nameOf) {
  const perGroupRounds = groups.map((g) => roundRobin(g.players));
  const maxRounds = Math.max(0, ...perGroupRounds.map((r) => r.length));
  const matches = [];
  for (let r = 0; r < maxRounds; r++) {
    perGroupRounds.forEach((rounds, gi) => {
      for (const [a, b] of rounds[r] ?? []) {
        matches.push({ group: nameOf(groups[gi]), round: r + 1, a, b });
      }
    });
  }
  return matches;
}

function summarize({ groups, slots, boards, minutesPerSlot, targetMinutes }) {
  const matchCount = slots.reduce((sum, s) => sum + s.length, 0);
  const estimatedMinutes = slots.length * minutesPerSlot;
  const warnings = [];
  if (estimatedMinutes > targetMinutes) {
    warnings.push(
      `Geschätzte Dauer ${estimatedMinutes} min überschreitet die Zielzeit von ${targetMinutes} min. ` +
        'Mehr Boards oder kleinere Gruppen einplanen.',
    );
  }
  return { groups, slots, matchCount, estimatedMinutes, warnings };
}

/**
 * Round-Robin nach der Kreismethode. Gibt für jede Runde die Paarungen zurück.
 * Bei ungerader Spielerzahl entfällt in jeder Runde genau ein Spieler (Freilos).
 */
export function roundRobin(players) {
  const list = players.slice();
  if (list.length % 2 === 1) list.push(null);
  const n = list.length;
  const rounds = [];
  for (let r = 0; r < n - 1; r++) {
    const pairs = [];
    for (let i = 0; i < n / 2; i++) {
      const a = list[i];
      const b = list[n - 1 - i];
      if (a !== null && b !== null) pairs.push([a, b]);
    }
    rounds.push(pairs);
    // Erstes Element fest, der Rest rotiert.
    list.splice(1, 0, list.pop());
  }
  return rounds;
}

/**
 * Packt Spiele auf Slots: höchstens `boards` Spiele pro Slot, kein Spieler zweimal im Slot.
 * Ein Greedy-Durchlauf in Reihenfolge; danach werden zufällige Reihenfolgen probiert,
 * bis die Untergrenze erreicht ist oder die Versuche aufgebraucht sind.
 */
export function packSlots(matches, boards, rng = Math.random, tries = 200) {
  // Gruppen mischen (Entscheidung 01.12.2026): In jede Runde kommt bevorzugt ein Spiel aus der Gruppe,
  // die in dieser Runde am wenigsten vertreten ist. Bei 2 Gruppen und 2 Boards spielt so je Runde ein
  // Spiel aus A und eins aus B; dann lassen sich die Boards fair verteilen, und jeder hat Pausen.
  const greedy = (order) => {
    const rest = order.slice();
    const slots = [];
    while (rest.length > 0) {
      const slot = [];
      const belegt = new Set();
      const proGruppe = new Map();
      while (slot.length < boards) {
        let wahl = -1;
        for (let i = 0; i < rest.length; i++) {
          const m = rest[i];
          if (belegt.has(m.a) || belegt.has(m.b)) continue;
          if (wahl < 0 || (proGruppe.get(m.group) ?? 0) < (proGruppe.get(rest[wahl].group) ?? 0)) wahl = i;
        }
        if (wahl < 0) break;
        const [m] = rest.splice(wahl, 1);
        slot.push(m);
        belegt.add(m.a);
        belegt.add(m.b);
        proGruppe.set(m.group, (proGruppe.get(m.group) ?? 0) + 1);
      }
      slots.push(slot);
    }
    return slots;
  };
  // Wie stark die Runden ungemischt sind: Spiele, die sich in einer Runde dieselbe Gruppe teilen,
  // abzüglich dessen, was bei mehr Boards als Gruppen unvermeidbar ist. 0 = bestmöglich gemischt.
  const gruppenGesamt = new Set(matches.map((m) => m.group)).size;
  const haeufung = (slots) => slots.reduce((sum, slot) => {
    const verschieden = new Set(slot.map((m) => m.group)).size;
    return sum + (slot.length - verschieden) - Math.max(0, slot.length - gruppenGesamt);
  }, 0);

  // Untergrenze: Boards-Kapazität und die meisten Spiele eines einzelnen Spielers
  // (ein Spieler kann pro Slot nur einmal antreten).
  const proSpieler = new Map();
  for (const m of matches) {
    proSpieler.set(m.a, (proSpieler.get(m.a) ?? 0) + 1);
    proSpieler.set(m.b, (proSpieler.get(m.b) ?? 0) + 1);
  }
  const untergrenze = Math.max(
    Math.ceil(matches.length / boards),
    ...proSpieler.values(),
  );

  // Erst so wenige Runden wie möglich, dann möglichst gemischte Runden.
  const besser = (x, y) => x.length < y.length || (x.length === y.length && haeufung(x) < haeufung(y));
  let best = greedy(matches);
  for (let t = 0; t < tries && (best.length > untergrenze || haeufung(best) > 0); t++) {
    const candidate = greedy(shuffle(matches, rng));
    if (besser(candidate, best)) best = candidate;
  }
  return best;
}

function shuffle(items, rng) {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Optionen für die Gruppenform, die der Admin wählt. Die automatische Form ist immer dabei.
 * Ist sie ungleich groß (7, 11, 13 Spieler ...), kommt die Variante „eine große Gruppe“ dazu,
 * mit Spielzahl und Zeit, damit der Admin die Spieler fragen kann.
 */
export function gruppenOptionen({ players, boards, minutesPerSlot = 7 }) {
  const beschreibe = (plan) => {
    const groessen = plan.groups.map((g) => g.players.length);
    return {
      groessen,
      spiele: plan.matchCount,
      minuten: plan.estimatedMinutes,
      gruppen: groessen.length,
    };
  };
  const ids = Array.from({ length: players }, (_, i) => i + 1);
  const auto = planEvening({ players: ids, boards, minutesPerSlot, rng: seeded(1) });
  const optionen = [{
    wert: 'auto',
    ...beschreibe(auto),
    label: auto.rueckrunde ? 'Hin- und Rückrunde: jeder zweimal gegen jeden' : 'Automatisch (faire Spielverteilung)',
  }];
  if (auto.rueckrunde) {
    const einfach = planEvening({ players: ids, boards, rueckrunde: false, minutesPerSlot, rng: seeded(1) });
    optionen.push({ wert: 'einfach', ...beschreibe(einfach), label: 'Nur Hinrunde: jeder einmal gegen jeden' });
  }
  const groessen = auto.groups.map((g) => g.players.length);
  if (Math.max(...groessen) !== Math.min(...groessen)) {
    // Zwei Gruppen mit Größenunterschied 1 (z. B. 6/5 bei 11 Spielern), falls die Automatik nicht schon zwei nimmt.
    if (auto.groups.length !== 2) {
      const zwei = planEvening({ players: ids, boards, gruppen: 2, minutesPerSlot, rng: seeded(1) });
      optionen.push({
        wert: 2,
        ...beschreibe(zwei),
        label: 'Zwei Gruppen',
      });
    }
    const einzel = planEvening({ players: ids, boards, gruppen: 1, minutesPerSlot, rng: seeded(1) });
    optionen.push({
      wert: 1,
      ...beschreibe(einzel),
      label: `Eine große Gruppe: alle gegen alle, jeder spielt ${players - 1} Spiele`,
    });
  }
  return optionen;
}

// Fester Zufall nur für die Vorschau, damit die Zahlen stabil bleiben.
function seeded(seed) {
  let x = seed;
  return () => {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    return x / 0x80000000;
  };
}

// Zielzeit eines Abends: 90 bis 150 Minuten, ±15 Minuten Toleranz (Entscheidung 17.12.2026, vorher 60 bis 90).
export const ZIELZEIT = { min: 90, max: 150, toleranz: 15 };

/**
 * Alle Turniermodi für die Auslosung: Gruppenanzahl (1 bis Spieler/3) jeweils mit und ohne
 * Hin- und Rückrunde, bei mehreren Gruppen mit Finale nach Platzierung.
 * Die Dauer schätzt Vorrunde plus Finale (Finale ohne Gleichstände gerechnet, daher „ca.“).
 * Sortiert: im Zeitfenster zuerst, dann nach Abstand zur Mitte des Zielfensters.
 * @returns {Array<{wert, gruppen, rueckrunde, groessen, spiele, finaleSpiele, minuten, lage, passt, label}>}
 *   lage: 'ideal' (im Zielfenster), 'passt' (in der Toleranz), 'zu kurz', 'zu lang'
 */
export function turnierModi({ players, boards, minutesPerSlot = 7, minutesPerSlotFinale = minutesPerSlot, minutesPerSlotKo = minutesPerSlot, minutesPerSlotP3 = minutesPerSlotFinale, ziel = ZIELZEIT }) {
  if (!Number.isInteger(players) || players < MIN_PLAYERS) return [];
  const ids = Array.from({ length: players }, (_, i) => i + 1);
  const modi = [];
  const maxGruppen = Math.max(1, Math.floor(players / MIN_GROUP));
  for (let g = 1; g <= maxGruppen; g++) {
    for (const rueckrunde of [false, true]) {
      const plan = planEvening({ players: ids, boards, gruppen: g, rueckrunde, minutesPerSlot, rng: seeded(1) });
      const groessen = plan.groups.map((x) => x.players.length);
      let finaleSlots = 0;
      let finaleSpiele = 0;
      if (g >= 2) {
        const groesste = Math.max(...groessen);
        const rankGroups = Array.from({ length: groesste }, (_, r) =>
          plan.groups.filter((x) => x.players.length > r).map((x) => x.players[r]));
        const finale = planFinale({ rankGroups, boards, minutesPerSlot, rng: seeded(1) });
        finaleSlots = finale.slots.length;
        finaleSpiele = finale.matchCount;
      }
      // Finale kann in einem anderen Spielmodus laufen (eigene Dauer je Runde).
      const minuten = plan.slots.length * minutesPerSlot + finaleSlots * minutesPerSlotFinale;
      let lage = 'passt';
      if (minuten < ziel.min - ziel.toleranz) lage = 'zu kurz';
      else if (minuten > ziel.max + ziel.toleranz) lage = 'zu lang';
      else if (minuten >= ziel.min && minuten <= ziel.max) lage = 'ideal';
      const art = g === 1
        ? (rueckrunde ? 'Eine Gruppe, Hin- und Rückrunde' : 'Eine Gruppe, jeder gegen jeden')
        : `${g} Gruppen (${groessen.join('/')})${rueckrunde ? ' mit Hin- und Rückrunde' : ''} + Finale`;
      modi.push({
        wert: `${g}-${rueckrunde ? 'hr' : 'h'}`,
        gruppen: g,
        rueckrunde,
        groessen,
        spiele: plan.matchCount,
        finaleSpiele,
        minuten,
        lage,
        passt: lage === 'ideal' || lage === 'passt',
        label: art,
      });
    }
  }
  // K.-o.-Baum (Entscheidung 04.12.2026): nur bei 7 oder 8 Spielern, zwei Gruppen, danach Viertelfinale.
  // Viertel- und Halbfinale sowie die Plätze 5–8 im K.-o.-Modus (seit 1.4.2, sonst Vorrundenmodus),
  // Finale und Spiel um Platz 3 im Finalmodus.
  if (KO_SPIELER.includes(players)) {
    const plan = planEvening({ players: ids, boards, gruppen: 2, rueckrunde: false, minutesPerSlot, rng: seeded(1) });
    const groessen = plan.groups.map((x) => x.players.length);
    const ko = koDauer({ players, boards, minutesPerSlot: minutesPerSlotKo, minutesPerSlotFinale, minutesPerSlotP3 });
    const minuten = plan.slots.length * minutesPerSlot + ko.minuten;
    let lage = 'passt';
    if (minuten < ziel.min - ziel.toleranz) lage = 'zu kurz';
    else if (minuten > ziel.max + ziel.toleranz) lage = 'zu lang';
    else if (minuten >= ziel.min && minuten <= ziel.max) lage = 'ideal';
    modi.push({
      wert: 'ko',
      gruppen: 2,
      rueckrunde: false,
      ko: true,
      groessen,
      spiele: plan.matchCount,
      finaleSpiele: ko.spiele,
      minuten,
      lage,
      passt: lage === 'ideal' || lage === 'passt',
      label: `2 Gruppen (${groessen.join('/')}) + K.-o.-Baum mit Viertelfinale`,
    });
  }
  const mitte = (ziel.min + ziel.max) / 2;
  return modi.sort((a, b) => Number(b.passt) - Number(a.passt)
    || Math.abs(a.minuten - mitte) - Math.abs(b.minuten - mitte));
}

/**
 * Geschätzte Gesamtdauer (Vorrunde plus Finale bzw. K.-o.-Baum) eines Turniermodus, gleiche Rechnung
 * wie die Auswahlliste (turnierModi). Seit 1.8.1 für die Rückfrage beim Auslosen; vorher stand dort nur
 * die Vorrunde (Testabend 18.12.2026: Auswahl 162 min, Rückfrage 72 min).
 * @param {string} wert  'ko' oder '<gruppen>-h' bzw. '<gruppen>-hr'
 * @returns {number|null}  Minuten oder null, wenn der Modus für diese Spielerzahl nicht existiert
 */
export function turnierModusMinuten({ wert, ...rest }) {
  const modus = turnierModi(rest).find((m) => m.wert === wert);
  return modus ? modus.minuten : null;
}

/**
 * Dauer des K.-o.-Baums mit boardweisem Nachrücken (Schätzung, ohne Pausenregel).
 * @returns {{minuten: number, spiele: number}}
 */
export function koDauer({ players, boards, minutesPerSlot, minutesPerSlotFinale = minutesPerSlot, minutesPerSlotP3 = minutesPerSlotFinale }) {
  const A = ['A1', 'A2', 'A3', 'A4'];
  const B = ['B1', 'B2', 'B3', 'B4'].slice(0, players - 4);
  const spiele = koBaum({ A, B }, boards).map((m) => ({
    id: m.group, group_name: m.group, reihe: m.reihe, board_plan: m.board,
    spieler_a: m.a, spieler_b: m.b, ko_quelle_a: m.quelle_a, ko_quelle_b: m.quelle_b,
  }));
  const minuten = simuliereDauer(spiele, {
    boards,
    // Platz 3 seit 1.9.0 mit eigener Dauer (Standard: wie Finale).
    dauer: (s) => (s.group_name === KO.p3 ? minutesPerSlotP3 : koDoppelOut(s.group_name) ? minutesPerSlotFinale : minutesPerSlot),
  });
  return { minuten, spiele: spiele.length };
}
