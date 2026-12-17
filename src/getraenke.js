// Rechnen und Gruppieren für „Theke“ (seit 1.6.0). Reine Funktionen, Beträge immer in Cent.

export const ZAHLARTEN = { bar: 'bar', karte: 'Karte', ueberweisung: 'Überweisung' };

export function euro(cent) {
  const c = Math.round(cent);
  const betrag = Math.abs(c);
  const ganze = String(Math.floor(betrag / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${c < 0 ? '−' : ''}${ganze},${String(betrag % 100).padStart(2, '0')} €`;
}

/** „1,50“, „1.5“, „2 €“ -> Cent; null, wenn es kein gültiger Preis zwischen 0 und 100 € ist. */
export function centAus(text) {
  const t = String(text ?? '').replace('€', '').trim().replace(',', '.');
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(t)) return null;
  const cent = Math.round(Number(t) * 100);
  return cent <= 10000 ? cent : null;
}

export const summeVon = (buchungen) => buchungen.reduce((s, b) => s + b.anzahl * b.preis_cent, 0);
export const offeneVon = (buchungen) => buchungen.filter((b) => !b.zahlung_id);

/** Gleiche Getränke zum gleichen Preis zusammenfassen: [{name, preis_cent, anzahl, cent}], in Buchungsreihenfolge. */
export function positionen(buchungen) {
  const m = new Map();
  for (const b of buchungen) {
    const k = `${b.name}\u0000${b.preis_cent}`;
    const p = m.get(k) ?? { name: b.name, preis_cent: b.preis_cent, anzahl: 0, cent: 0 };
    p.anzahl += b.anzahl;
    p.cent += b.anzahl * b.preis_cent;
    m.set(k, p);
  }
  return [...m.values()];
}

export const positionenText = (buchungen) => positionen(buchungen).map((p) => `${p.anzahl}× ${p.name}`).join(', ');

/** Nach einem Schlüssel gruppieren, Reihenfolge des ersten Auftretens. */
export function gruppiere(zeilen, schluessel) {
  const m = new Map();
  for (const z of zeilen) {
    const k = schluessel(z);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(z);
  }
  return m;
}

/** Letzte eigene, noch änderbare Buchung eines Getränks an diesem Abend (für „−1“); null, wenn es keine gibt. */
export function letzteEigene(buchungen, { getraenkId, abendId, userId }) {
  return buchungen
    .filter((b) => b.getraenk_id === getraenkId && b.abend_id === abendId && b.erstellt_von === userId && b.spieler_id === userId && !b.zahlung_id)
    .sort((x, y) => y.erstellt_am.localeCompare(x.erstellt_am))[0] ?? null;
}

/** Offene Beträge je Spieler, höchster zuerst: [{spielerId, cent, buchungen}]. */
export function offenJeSpieler(buchungen) {
  return [...gruppiere(offeneVon(buchungen), (b) => b.spieler_id)]
    .map(([spielerId, liste]) => ({ spielerId, buchungen: liste, cent: summeVon(liste) }))
    .sort((x, y) => y.cent - x.cent);
}

/** Kasse je Zahlungstag, neuester zuerst: [{tag, cent, arten: {bar, karte, ueberweisung}, zahlungen}]. */
export function kassentage(zahlungen) {
  return [...gruppiere(zahlungen, (z) => z.bezahlt_am)].map(([tag, liste]) => {
    const arten = { bar: 0, karte: 0, ueberweisung: 0 };
    for (const z of liste) arten[z.art] += z.betrag_cent;
    return { tag, zahlungen: liste, arten, cent: liste.reduce((s, z) => s + z.betrag_cent, 0) };
  }).sort((x, y) => y.tag.localeCompare(x.tag));
}

/** Monat „JJJJ-MM“ eines Abends in deutscher Zeit. */
export function monatVon(iso) {
  return new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' }).slice(0, 7);
}

export function monatText(monat) {
  const [j, m] = monat.split('-').map(Number);
  return new Date(Date.UTC(j, m - 1, 15)).toLocaleDateString('de-DE', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}
