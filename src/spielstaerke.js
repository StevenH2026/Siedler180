// Spielstärke in „Mein Archiv“ (seit 1.7.0): Auswertung des Verlaufs, den die Datenbank liefert. Reine Funktionen.
export const START = 1000;
export const SICHER_AB = 15; // ab so vielen Spielen ist der Wert einigermaßen aussagekräftig

/**
 * @param {Array<{abend: string, beginn_at: string, sieg: boolean, wert: number}>} verlauf ein Eintrag je Spiel, zeitlich sortiert
 * @returns {{wert: number, spiele: number, abende: Array<{abend, beginn_at, siege, spiele, wert, aenderung}>}|null}
 */
export function auswertung(verlauf) {
  if (verlauf.length === 0) return null;
  const abende = [];
  let vorher = START;
  for (const p of verlauf) {
    let a = abende.at(-1);
    if (!a || a.abend !== p.abend) {
      vorher = a ? a.wert : START;
      a = { abend: p.abend, beginn_at: p.beginn_at, siege: 0, spiele: 0, wert: vorher, aenderung: 0 };
      abende.push(a);
    }
    a.spiele += 1;
    if (p.sieg) a.siege += 1;
    a.wert = p.wert;
    a.aenderung = p.wert - vorher;
  }
  return { wert: verlauf.at(-1).wert, spiele: verlauf.length, abende };
}

export const mitVorzeichen = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '±0');

/** Punkte für die Verlaufslinie (mit Startpunkt 1000) in einem Feld breite × hoehe. */
export function linie(verlauf, { breite, hoehe, links = 0, rand = 8 }) {
  const werte = [START, ...verlauf.map((p) => p.wert)];
  const mitte = (Math.min(...werte) + Math.max(...werte)) / 2;
  const spanne = Math.max(100, Math.max(...werte) - Math.min(...werte)); // kleine Schwankungen nicht aufblasen
  const unten = mitte - spanne / 2;
  const y = (w) => rand + (hoehe - 2 * rand) * (1 - (w - unten) / spanne);
  const x = (i) => links + rand + (breite - links - 2 * rand) * (i / (werte.length - 1));
  return {
    punkte: werte.map((w, i) => ({ x: x(i), y: y(w), wert: w, sieg: i === 0 ? null : verlauf[i - 1].sieg, abend: i === 0 ? null : verlauf[i - 1].abend })),
    startY: y(START),
    min: Math.min(...werte),
    max: Math.max(...werte),
    y,
  };
}
