// Boardweises Nachrücken (Entscheidung 04.12.2026, Konzept-Turnierbaum-Boardstreifen.md).
// Wird ein Board frei (Ergebnis eingetragen), bekommt es die nächste spielbare Partie: die erste in der
// ausgelosten Reihenfolge, deren beide Spieler feststehen und gerade nicht an einem Board stehen.
// Pausenregel: Wer in den letzten 5 Minuten ein Ergebnis eingetragen bekommen hat, kommt nur dran,
// wenn keine andere Partie spielbar ist. Bei gleicher Reihenfolge zählt das ausgeloste Board.
//
// Die Datenbank (Funktion boards_nachruecken) setzt dieselbe Regel um. Diese Datei ist die Vorlage dafür,
// rechnet die Vorschau „danach“ auf dem Board-Streifen und schätzt die Dauer des K.-o.-Baums.
// Reine Funktionen. Zeiten als ISO-Text oder Millisekunden.
import { koFuellen } from './ko.js';

export const PAUSE_MINUTEN = 5;

const ms = (t) => (t === null || t === undefined ? null : typeof t === 'number' ? t : Date.parse(t));
const offen = (s) => s.legs_a === null || s.legs_a === undefined;
const amBoard = (s) => s.board !== null && s.board !== undefined && Boolean(s.zugeordnet_am) && offen(s);
const bekannt = (s) => Boolean(s.spieler_a) && Boolean(s.spieler_b);
const reiheVon = (s) => s.reihe ?? ((s.slot ?? 0) * 100 + (s.board_plan ?? s.board ?? 0));

// Finalspiele (Finalgruppen oder K.-o.) bilden eine eigene Phase mit eigener Board-Zahl.
const phaseVon = (s) => (s.group_name.startsWith('Finale Rang') || s.group_name.startsWith('KO ') ? 1 : 0);

/** Anzahl Boards der laufenden Phase: höchstes ausgelostes Board ihrer Spiele. */
export function boardAnzahl(spiele) {
  if (spiele.length === 0) return 0;
  const offene = spiele.filter(offen);
  const phase = offene.length > 0 ? Math.max(...offene.map(phaseVon)) : Math.max(...spiele.map(phaseVon));
  const dieser = spiele.filter((s) => phaseVon(s) === phase);
  return Math.max(0, ...dieser.map((s) => s.board_plan ?? s.board ?? 0));
}

/** Spieler, die gerade an einem Board stehen (Partie zugeordnet, noch kein Ergebnis). */
export function belegteSpieler(spiele) {
  const belegt = new Set();
  for (const s of spiele) {
    if (!amBoard(s)) continue;
    if (s.spieler_a) belegt.add(s.spieler_a);
    if (s.spieler_b) belegt.add(s.spieler_b);
  }
  return belegt;
}

/**
 * Nächste spielbare Partie für ein freies Board.
 * @param {Array} spiele
 * @param {number} board
 * @param {{jetzt?: number|string, ausser?: string|null, pause?: boolean}} [opts]
 */
export function naechstePartie(spiele, board, { jetzt = Date.now(), ausser = null, pause = true } = {}) {
  const belegt = belegteSpieler(spiele);
  const grenze = ms(jetzt) - PAUSE_MINUTEN * 60 * 1000;
  const geradeFertig = new Set();
  if (pause) {
    for (const s of spiele) {
      if (offen(s) || !s.eingetragen_am || ms(s.eingetragen_am) <= grenze) continue;
      geradeFertig.add(s.spieler_a);
      geradeFertig.add(s.spieler_b);
    }
  }
  const kandidaten = spiele.filter((s) => offen(s) && !s.zugeordnet_am && bekannt(s) && s.id !== ausser
    && !belegt.has(s.spieler_a) && !belegt.has(s.spieler_b));
  const ruht = (s) => (geradeFertig.has(s.spieler_a) || geradeFertig.has(s.spieler_b) ? 1 : 0);
  const eigenesBoard = (s) => ((s.board_plan ?? s.board) === board ? 0 : 1);
  kandidaten.sort((x, y) => ruht(x) - ruht(y) || reiheVon(x) - reiheVon(y) || eigenesBoard(x) - eigenesBoard(y));
  return kandidaten[0] ?? null;
}

/**
 * Belegt alle freien Boards (aufsteigend) nach der Regel oben. Gibt eine neue Liste zurück.
 * @param {{jetzt?, boards?: number, ausser?: string|null, pause?: boolean}} [opts]
 */
export function nachruecken(spiele, { jetzt = Date.now(), boards = null, ausser = null, pause = true } = {}) {
  const neu = spiele.map((s) => ({ ...s }));
  const n = boards ?? boardAnzahl(neu);
  for (let b = 1; b <= n; b++) {
    if (neu.some((s) => amBoard(s) && s.board === b)) continue;
    const wahl = naechstePartie(neu, b, { jetzt, ausser, pause });
    if (!wahl) continue;
    wahl.board = b;
    wahl.zugeordnet_am = typeof jetzt === 'number' ? new Date(jetzt).toISOString() : jetzt;
    wahl.gestartet_am = null;
  }
  return neu;
}

/** Warteschlange: offene, noch keinem Board zugeordnete Partien in Spielreihenfolge. */
export function warteschlange(spiele) {
  return spiele.filter((s) => offen(s) && !s.zugeordnet_am).sort((x, y) => reiheVon(x) - reiheVon(y));
}

// Warum eine Partie (noch) nicht spielbar ist: unbekannte Spieler (K.-o.) oder Spieler an einem anderen Board.
function wartegrund(s, belegt) {
  if (!bekannt(s)) return { art: 'quelle', quellen: [s.spieler_a ? null : s.ko_quelle_a, s.spieler_b ? null : s.ko_quelle_b].filter(Boolean) };
  const spieler = [s.spieler_a, s.spieler_b].filter((p) => belegt.has(p));
  return spieler.length > 0 ? { art: 'spieler', spieler } : null;
}

/**
 * Board-Streifen für die Leinwand: je Board die aktuelle Partie und die voraussichtlich nächste.
 * Vorhersage: Die Boards werden in der Reihenfolge frei, in der ihre Partien zugeordnet wurden;
 * jedes freie Board nimmt nach der Regel die nächste Partie (Pausenregel mit der aktuellen Uhrzeit gerechnet).
 * @returns {Array<{board, spiel, zustand: 'laeuft'|'dran'|'frei', seit, danach, grund}>}
 *   grund: warum „danach“ (bzw. bei freiem Board die nächste Partie) noch wartet, sonst null
 */
export function boardStreifen(spiele, { boards = null, jetzt = Date.now() } = {}) {
  const n = boards ?? boardAnzahl(spiele);
  const virtuell = spiele.map((s) => ({ ...s }));
  const zeilen = [];
  for (let b = 1; b <= n; b++) {
    const spiel = spiele.find((s) => amBoard(s) && s.board === b) ?? null;
    zeilen.push({
      board: b,
      spiel,
      zustand: spiel ? (spiel.gestartet_am ? 'laeuft' : 'dran') : 'frei',
      seit: spiel ? (spiel.gestartet_am ?? spiel.zugeordnet_am) : null,
      danach: null,
      grund: null,
    });
  }
  const reihenfolge = zeilen.slice().sort((x, y) => (ms(x.spiel?.zugeordnet_am) ?? -Infinity) - (ms(y.spiel?.zugeordnet_am) ?? -Infinity)
    || x.board - y.board);
  let platzhalter = 0;
  for (const z of reihenfolge) {
    if (z.spiel) {
      // Partie dieses Boards gilt als beendet: Spieler werden frei. Sieger bleibt offen (K.-o.-Folgespiele warten).
      const v = virtuell.find((s) => s.id === z.spiel.id);
      if (v) { v.legs_a = -1; v.legs_b = -1; }
    }
    const wahl = naechstePartie(virtuell, z.board, { jetzt });
    if (wahl) {
      z.danach = wahl;
      const v = virtuell.find((s) => s === wahl);
      v.board = z.board;
      v.zugeordnet_am = `virtuell-${platzhalter++}`;
      continue;
    }
    // Keine spielbare Partie: die erste wartende zeigen und warum sie wartet.
    const erste = warteschlange(virtuell).find((s) => s.zugeordnet_am === null || s.zugeordnet_am === undefined);
    if (erste) {
      z.danach = spiele.find((s) => s.id === erste.id) ?? erste;
      z.grund = wartegrund(erste, belegteSpieler(virtuell));
      const v = virtuell.find((s) => s.id === erste.id);
      if (v) v.zugeordnet_am = `vorgemerkt-${platzhalter++}`;
      // Vorgemerkt, aber nicht am Board: bleibt offen, belegt aber keine Spieler.
      if (v) v.board = null;
    }
  }
  return zeilen;
}

/**
 * Schätzt die Dauer eines Spielplans mit boardweisem Nachrücken (ohne Pausenregel).
 * Ergebnisse werden sofort eingetragen und bestätigt, Spieler A gewinnt.
 * @param {Array} spiele  Spiele mit group_name, reihe, board_plan, spieler_a/b oder ko_quelle_a/b
 * @param {{boards: number, dauer: (spiel) => number}} opts  dauer in Minuten
 * @returns {number} Minuten
 */
export function simuliereDauer(spiele, { boards, dauer }) {
  let stand = spiele.map((s, i) => ({
    id: s.id ?? `s${i}`, ...s, legs_a: null, legs_b: null, bestaetigt_von: null,
    board: null, zugeordnet_am: null, eingetragen_am: null,
  }));
  const ende = new Map(); // id -> Minute
  let t = 0;
  for (let schritt = 0; schritt < 10_000; schritt++) {
    stand = koFuellen(stand);
    stand = nachruecken(stand, { jetzt: t, boards, pause: false });
    for (const s of stand) if (amBoard(s) && !ende.has(s.id)) ende.set(s.id, t + dauer(s));
    const laufend = stand.filter(amBoard);
    if (laufend.length === 0) break;
    t = Math.min(...laufend.map((s) => ende.get(s.id)));
    for (const s of laufend) {
      if (ende.get(s.id) === t) {
        s.legs_a = 2; s.legs_b = 0; s.bestaetigt_von = 'sim'; s.eingetragen_am = t;
      }
    }
  }
  return t;
}
