// Welche Seiten die Leinwand zeigt (seit 1.5.0 eigenes Modul). Reine Funktion, keine Darstellung.
import { abendPlaetze, ergebnisListe, gruppenTabellen, istFinale, offeneGleichstaende } from './abend.js';
import { istKo } from './ko.js';

export const PRO_SEITE = 15; // Zeilen je Seite bei Listen (Platzierung, Ergebnisse, Gesamtrangliste)

// Ansichten der Auswahl. „fest“ bleibt stehen, bis der Admin etwas anderes wählt, auch nach dem Werten.
export const ANSICHTEN = {
  automatik: {},
  'nur-spielplan': { fest: true },
  'nur-vorrunde': { fest: true },
  'nur-finale': { fest: true },
  'nur-baum': { fest: true },
  durchlauf: {},
  seite: {},
};

/** 'leer' | 'vorrunde' | 'finale' | 'ende' (alle Spiele bestätigt, kein Finale und kein Ausbullen mehr offen) */
export function phaseVon(spiele, bull = []) {
  if (spiele.length === 0) return 'leer';
  const finaleDa = spiele.some((s) => istFinale(s.group_name));
  const finaleFehlt = gruppenTabellen(spiele, bull).length >= 2 && !finaleDa;
  if (spiele.every((s) => s.bestaetigt_von) && !finaleFehlt && offeneGleichstaende(spiele, bull).length === 0) return 'ende';
  return finaleDa ? 'finale' : 'vorrunde';
}

function seiten(titel, typ, anzahl) {
  const n = Math.max(1, Math.ceil(anzahl / PRO_SEITE));
  return Array.from({ length: n }, (_, i) => ({ titel: n > 1 ? `${titel} (${i + 1}/${n})` : titel, typ, seite: i }));
}

/**
 * @param {{ansicht: string, spiele: Array, bull?: Array, turniermodus?: string|null, beendet?: boolean, gesamtAnzahl?: number}} o
 *   beendet: der Abend ist gewertet, die Leinwand zeigt den letzten Stand weiter
 * @returns {Array<{titel: string, typ: string}>}
 */
export function folienPlan({ ansicht, spiele, bull = [], turniermodus = null, beendet = false, gesamtAnzahl = 0 }) {
  const phase = phaseVon(spiele, bull);
  if (phase === 'leer') return [];
  const gruppen = gruppenTabellen(spiele, bull);
  const koModus = turniermodus === 'ko' || spiele.some((s) => istKo(s.group_name));
  const spielplan = { titel: 'Spielplan', typ: 'spielplan' };
  const alle = { titel: gruppen.length > 1 ? 'Gruppen' : 'Tabelle', typ: 'alle' };
  // Ist der Baum ausgelost, braucht er den ganzen Platz: ohne Vorrundentabellen daneben.
  const baum = { titel: 'Turnierbaum', typ: 'ko', breit: spiele.some((s) => istKo(s.group_name)) };
  const finalgruppen = { titel: 'Finale', typ: 'finalgruppen' };

  if (ansicht === 'nur-spielplan') return [spielplan];
  if (ansicht === 'nur-vorrunde') return [alle];
  if (ansicht === 'nur-finale' || ansicht === 'nur-baum') {
    const hinweis = (titel, text) => [{ titel, typ: 'hinweis', text }];
    if (gruppen.length < 2) return hinweis(ansicht === 'nur-baum' ? 'Turnierbaum' : 'Finale', 'Heute wird in einer Gruppe gespielt, ohne Finale.');
    if (ansicht === 'nur-baum') return koModus ? [baum] : hinweis('Turnierbaum', 'Heute gibt es Finalgruppen statt eines Turnierbaums. Bitte oben „Nur Finale“ wählen.');
    return koModus ? hinweis('Finale', 'Heute gibt es einen Turnierbaum statt Finalgruppen. Bitte oben „Nur Turnierbaum“ wählen.') : [finalgruppen];
  }

  const platzierung = seiten('Platzierung des Abends', 'rangliste', abendPlaetze(spiele, bull).zeilen.length);
  const liste = ergebnisListe(spiele);
  const ergebnisse = liste.length === 0 ? [] : seiten('Alle Ergebnisse', 'ergebnisse', liste.length)
    .map((f) => ({ ...f, daten: liste.slice(f.seite * PRO_SEITE, (f.seite + 1) * PRO_SEITE) }));
  if (beendet) return [...platzierung, ...ergebnisse, ...seiten('Gesamtrangliste', 'gesamt', gesamtAnzahl)];

  if (ansicht === 'automatik') {
    if (phase === 'ende') return [...platzierung, ...ergebnisse];
    if (phase === 'vorrunde') return [spielplan, alle];
    const finale = koModus ? baum : finalgruppen;
    // Alle Finalspiele bestätigt, aber ein Gleichstand ist offen: Der Spielplan ruft zum Ausbullen auf.
    return spiele.every((s) => s.bestaetigt_von) ? [spielplan, finale] : [finale];
  }

  // Bisherige Ansichten (bis 1.4.7), unverändert.
  const weg = gruppen.length < 2 ? [] : [koModus ? { ...baum, breit: false } : { titel: 'Weg ins Finale', typ: 'finale' }];
  const anfang = phase === 'ende' ? [] : [spielplan];
  const ende = [...(phase === 'ende' ? ergebnisse : []), ...platzierung];
  if (ansicht === 'seite') return [...anfang, { titel: 'Gruppen', typ: 'alle' }, ...weg, ...ende];
  return [...anfang, ...gruppen.map((g) => ({ titel: g.gruppe, typ: 'gruppe', daten: g })), ...weg, ...ende];
}
