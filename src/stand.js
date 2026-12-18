// Fingerabdruck des angezeigten Abends (seit 1.4.7). Beim Zeichnen gemerkt, beim Nachsehen verglichen:
// So fällt auch eine Änderung auf, die zwischen dem Laden der Seite und dem ersten Nachsehen passiert ist.
const SPIEL_FELDER = ['id', 'spieler_a', 'spieler_b', 'legs_a', 'legs_b', 'bestaetigt_von', 'board', 'zugeordnet_am', 'gestartet_am', 'spielmodus'];
const ABEND_FELDER = ['status', 'boards', 'spielmodus', 'spielmodus_finale', 'spielmodus_ko', 'spielmodus_p3', 'turniermodus', 'ausgelost_am', 'spielbeginn_am', 'vorzeitig_beendet_am'];

export const SPIEL_AUSWAHL = SPIEL_FELDER.join(', ');
export const ABEND_AUSWAHL = ABEND_FELDER.join(', ');

const werte = (zeile, felder) => felder.map((f) => zeile?.[f] ?? null);

/** @param {{abendId: string, abend: object|null, spiele: object[], bull: object[]}} daten nur Zeilen dieses Abends */
export function standVon({ abendId, abend, spiele, bull }) {
  return JSON.stringify([
    abendId,
    abend ? werte(abend, ABEND_FELDER) : null,
    spiele.map((s) => werte(s, SPIEL_FELDER)).sort((x, y) => String(x[0]).localeCompare(String(y[0]))),
    bull.map((b) => [b.group_name, b.player_id, b.rang]).sort((x, y) => `${x[0]}|${x[1]}`.localeCompare(`${y[0]}|${y[1]}`)),
  ]);
}
