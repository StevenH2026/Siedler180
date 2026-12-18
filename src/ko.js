// K.-o.-Turnierbaum für 7 oder 8 Spieler (Entscheidung 04.12.2026).
// Zwei Vorrundengruppen (A mit 4, B mit 3 oder 4 Spielern), danach Viertelfinale überkreuz,
// Halbfinale, Finale und Spiel um Platz 3; die Verlierer der Viertelfinals spielen die Plätze 5 bis 8 aus.
// Bei 7 Spielern hat A1 ein Freilos, Platz 7 ist der Verlierer des einzigen Platzierungsspiels 5–8.
// Reine Funktionen. Die Datenbank (Funktion ko_fortschreiben) setzt Sieger und Verlierer in die Folgespiele.

export const KO_SPIELER = [7, 8];
export const istKo = (gruppe) => typeof gruppe === 'string' && gruppe.startsWith('KO ');

// Spielnamen (group_name) und Kurzformen für Leinwand und Spielplan.
export const KO = {
  vf1: 'KO Viertelfinale 1',
  vf2: 'KO Viertelfinale 2',
  vf3: 'KO Viertelfinale 3',
  vf4: 'KO Viertelfinale 4',
  hf1: 'KO Halbfinale 1',
  hf2: 'KO Halbfinale 2',
  p58a: 'KO Platz 5–8 a',
  p58b: 'KO Platz 5–8 b',
  finale: 'KO Finale',
  p3: 'KO Spiel um Platz 3',
  p5: 'KO Spiel um Platz 5',
  p7: 'KO Spiel um Platz 7',
};

const KURZ = new Map([
  [KO.vf1, 'VF1'], [KO.vf2, 'VF2'], [KO.vf3, 'VF3'], [KO.vf4, 'VF4'],
  [KO.hf1, 'HF1'], [KO.hf2, 'HF2'], [KO.p58a, 'Platz 5–8 a'], [KO.p58b, 'Platz 5–8 b'],
  [KO.finale, 'Finale'], [KO.p3, 'Spiel um Platz 3'], [KO.p5, 'Spiel um Platz 5'], [KO.p7, 'Spiel um Platz 7'],
]);

export const koKurz = (gruppe) => KURZ.get(gruppe) ?? gruppe.replace(/^KO /, '');

// Finale und Spiel um Platz 3 laufen im Finalmodus, die übrigen K.-o.-Spiele seit 1.4.2 im K.-o.-Modus (src/spielmodus.js).
// Seit 1.9.0 kann Platz 3 einen eigenen Modus haben (Standard: wie Finale).
export const koDoppelOut = (gruppe) => gruppe === KO.finale || gruppe === KO.p3;

// Quelle eines Platzes: 'S|<Spiel>' = Sieger, 'V|<Spiel>' = Verlierer.
export function quelleText(quelle) {
  if (!quelle) return 'offen';
  const [art, spiel] = quelle.split('|');
  return `${art === 'S' ? 'Sieger' : 'Verlierer'} ${koKurz(spiel)}`;
}

// Reihenfolge und Board-Vorschlag (Zeitplan aus dem Konzept vom 04.12.2026).
const VORLAGE = [
  { g: KO.vf1, a: 'G|A1', b: 'G|B4', board: 1 },
  { g: KO.vf2, a: 'G|B2', b: 'G|A3', board: 2 },
  { g: KO.vf3, a: 'G|B1', b: 'G|A4', board: 3 },
  { g: KO.vf4, a: 'G|A2', b: 'G|B3', board: 1 },
  { g: KO.hf1, a: `S|${KO.vf1}`, b: `S|${KO.vf2}`, board: 2 },
  { g: KO.p58a, a: `V|${KO.vf1}`, b: `V|${KO.vf2}`, board: 3 },
  { g: KO.hf2, a: `S|${KO.vf3}`, b: `S|${KO.vf4}`, board: 1 },
  { g: KO.p58b, a: `V|${KO.vf3}`, b: `V|${KO.vf4}`, board: 2 },
  { g: KO.finale, a: `S|${KO.hf1}`, b: `S|${KO.hf2}`, board: 1 },
  { g: KO.p3, a: `V|${KO.hf1}`, b: `V|${KO.hf2}`, board: 2 },
  { g: KO.p5, a: `S|${KO.p58a}`, b: `S|${KO.p58b}`, board: 3 },
  { g: KO.p7, a: `V|${KO.p58a}`, b: `V|${KO.p58b}`, board: 3 },
];

// Welche Platzierung Sieger und Verlierer eines Spiels bekommen.
const PLAETZE = [
  { g: KO.finale, sieger: 1, verlierer: 2 },
  { g: KO.p3, sieger: 3, verlierer: 4 },
  { g: KO.p5, sieger: 5, verlierer: 6 },
  { g: KO.p7, sieger: 7, verlierer: 8 },
];

/**
 * Baut den K.-o.-Baum aus den Vorrundentabellen.
 * Fehlt ein Platz (7 Spieler), entfällt das Spiel; der vorhandene Spieler rückt kampflos weiter,
 * und für den fehlenden Verlierer entfällt auch dessen Folgespiel.
 * @param {{A: Array<string>, B: Array<string>}} setzliste  Spieler je Gruppe in Tabellenreihenfolge
 * @param {number} boards  Boards für die K.-o.-Runde (Board-Vorschläge über 'boards' hinaus werden umgelegt)
 * @returns {Array<{group, reihe, board, a, b, quelle_a, quelle_b}>}  a/b = Spieler-Kennung oder null
 */
export function koBaum({ A, B }, boards = 3) {
  const n = A.length + B.length;
  if (!KO_SPIELER.includes(n) || A.length < 4 || B.length < 3) {
    throw new Error(`K.-o.-Baum nur für 7 oder 8 Spieler in zwei Gruppen (4/3 oder 4/4), hier ${A.length}/${B.length}`);
  }
  const gruppe = { A, B };
  // Auflösung: Quelle -> {spieler} | {quelle} | null (entfällt).
  const ersatz = new Map();
  const aufloesen = (q) => {
    if (q.startsWith('G|')) {
      const [g, platz] = [q[2], Number(q.slice(3))];
      const id = gruppe[g][platz - 1];
      return id === undefined ? null : { spieler: id };
    }
    return ersatz.has(q) ? ersatz.get(q) : { quelle: q };
  };
  const spiele = [];
  let reihe = 0;
  for (const v of VORLAGE) {
    const a = aufloesen(v.a);
    const b = aufloesen(v.b);
    if (!a || !b) {
      // Spiel entfällt: der vorhandene Teilnehmer gilt als Sieger, einen Verlierer gibt es nicht.
      ersatz.set(`S|${v.g}`, a ?? b);
      ersatz.set(`V|${v.g}`, null);
      continue;
    }
    reihe += 1;
    spiele.push({
      group: v.g,
      reihe,
      board: ((v.board - 1) % Math.max(1, boards)) + 1,
      a: a.spieler ?? null,
      b: b.spieler ?? null,
      quelle_a: a.quelle ?? null,
      quelle_b: b.quelle ?? null,
    });
  }
  return spiele;
}

const siegerVon = (s) => (s.legs_a > s.legs_b ? s.spieler_a : s.spieler_b);
const verliererVon = (s) => (s.legs_a > s.legs_b ? s.spieler_b : s.spieler_a);
const fertig = (s) => s && s.bestaetigt_von && s.legs_a !== null && s.legs_a !== undefined;

/**
 * Setzt Sieger und Verlierer bestätigter Spiele in die Folgespiele (wie die Datenbank).
 * Für Simulation und Tests; ändert die Eingabe nicht.
 */
export function koFuellen(spiele) {
  const neu = spiele.map((s) => ({ ...s }));
  const nachName = new Map(neu.map((s) => [s.group_name, s]));
  const wert = (q) => {
    if (!q) return undefined;
    const [art, name] = q.split('|');
    const quelle = nachName.get(name);
    if (!fertig(quelle)) return null;
    return art === 'S' ? siegerVon(quelle) : verliererVon(quelle);
  };
  // Reihenfolge der Vorlage genügt: Quellen stehen immer vor ihren Folgespielen.
  for (const s of neu.slice().sort((x, y) => (x.reihe ?? 0) - (y.reihe ?? 0))) {
    if (s.ko_quelle_a) s.spieler_a = wert(s.ko_quelle_a);
    if (s.ko_quelle_b) s.spieler_b = wert(s.ko_quelle_b);
  }
  return neu;
}

/**
 * Platzierung aus dem K.-o.-Baum.
 * @returns {{plaetze: Map<id, number>, endgueltig: boolean}}
 */
export function koPlaetze(spiele) {
  const ko = spiele.filter((s) => istKo(s.group_name));
  const nachName = new Map(ko.map((s) => [s.group_name, s]));
  const plaetze = new Map();
  if (ko.length === 0) return { plaetze, endgueltig: false };
  for (const p of PLAETZE) {
    const s = nachName.get(p.g);
    if (fertig(s)) {
      plaetze.set(siegerVon(s), p.sieger);
      plaetze.set(verliererVon(s), p.verlierer);
    }
  }
  // 7 Spieler: kein Spiel um Platz 7, Platz 7 ist der Verlierer des Platzierungsspiels 5–8.
  if (!nachName.has(KO.p7)) {
    const einzig = nachName.get(KO.p58b) ?? nachName.get(KO.p58a);
    if (fertig(einzig)) plaetze.set(verliererVon(einzig), 7);
  }
  const spieler = new Set(ko.flatMap((s) => [s.spieler_a, s.spieler_b]).filter(Boolean));
  const endgueltig = ko.every(fertig) && [...spieler].every((id) => plaetze.has(id));
  return { plaetze, endgueltig };
}

// Anzeige eines Platzes im Baum: Spielername oder „Sieger VF2“.
export function koSeite(s, seite) {
  const id = seite === 'a' ? s.spieler_a : s.spieler_b;
  const quelle = seite === 'a' ? s.ko_quelle_a : s.ko_quelle_b;
  return id ?? quelleText(quelle);
}

/**
 * Turnierbaum für die Anzeige: Spalten Viertelfinale, Halbfinale, Finale/Platz 3, darunter Plätze 5–8.
 * @returns {{runden: Array<{titel, spiele}>, platzierung: Array<{titel, spiele}>}}
 */
export function koSpalten(spiele) {
  const nachName = new Map(spiele.filter((s) => istKo(s.group_name)).map((s) => [s.group_name, s]));
  const nimm = (...namen) => namen.map((n) => nachName.get(n)).filter(Boolean);
  return {
    runden: [
      { titel: 'Viertelfinale', spiele: nimm(KO.vf1, KO.vf2, KO.vf3, KO.vf4) },
      { titel: 'Halbfinale', spiele: nimm(KO.hf1, KO.hf2) },
      { titel: 'Finale', spiele: nimm(KO.finale, KO.p3) },
    ],
    platzierung: [
      { titel: 'Plätze 5–8', spiele: nimm(KO.p58a, KO.p58b, KO.p5, KO.p7) },
    ],
  };
}
