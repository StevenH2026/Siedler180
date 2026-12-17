// Seite „Spieler“ (nur Admin, seit 1.8.0): alle Konten, Zustimmung zur Rangliste, letzte Teilnahme und
// Löschungen, die laut Datenschutzerklärung fällig sind. Gelöscht wird nur nach gespeicherter Sicherung
// und Eintippen zur Bestätigung.
import { euro } from './src/getraenke.js?v=1';
import { SICHERUNG_GILT_MS, dateiname, loeschenBis, vollstaendig } from './src/sicherung.js?v=1';

const el = (tag, klasse = '', text = null) => {
  const e = document.createElement(tag);
  if (klasse) e.className = klasse;
  if (text !== null) e.textContent = text;
  return e;
};
const datum = (iso) => iso.split('-').reverse().join('.');
export const anzahlFaellig = (d) => d.konten.filter((k) => k.faellig).length + d.ergebnisse.filter((e) => e.faellig).length;

/** @param {{supabase, inhalt: HTMLElement, melde: (text: string) => void, fehlerText: Function, zeitlimit: Function, beiAenderung: (d: object) => void}} o */
export function spielerSeite({ supabase, inhalt, melde, fehlerText, zeitlimit, beiAenderung }) {
  let lauf = 0;
  const offen = new Set(); // aufgeklappte Konten
  let sicherung = null; // { zeit, name, bestaetigt }: gilt für mehrere Löschungen hintereinander
  const gesichert = () => Boolean(sicherung?.bestaetigt) && Date.now() - sicherung.zeit < SICHERUNG_GILT_MS;

  async function lade() {
    const { data, error } = await supabase.rpc('spieler_uebersicht').abortSignal(zeitlimit());
    if (error) throw error;
    beiAenderung(data);
    return data;
  }

  async function loesche(knopf, name, werte, okText) {
    if (!gesichert()) { melde('Bitte zuerst die Sicherung speichern.'); return; }
    knopf.disabled = true;
    melde('');
    const { data, error } = await supabase.rpc(name, werte).abortSignal(zeitlimit());
    const text = error ? `Nicht gelöscht: ${fehlerText(error)}` : okText(data);
    try { await zeichne(); } catch { knopf.disabled = false; }
    melde(text);
  }

  async function holeSicherung() {
    const { data, error } = await supabase.rpc('sicherung_daten').abortSignal(zeitlimit(30000));
    if (error) throw error;
    const text = JSON.stringify(data, null, 2);
    if (!vollstaendig(text)) throw new Error('Die Sicherung ist unvollständig.');
    return text;
  }

  // Edge, Vivaldi und Chrome am PC: Speicherort wählen, schreiben, zurücklesen und vergleichen.
  // Andere Browser laden die Datei nur herunter; dann bestätigt der Admin, dass sie da ist.
  async function speichereSicherung() {
    const name = dateiname(new Date());
    if (window.showSaveFilePicker) {
      const datei = await window.showSaveFilePicker({ suggestedName: name, types: [{ description: 'Sicherung', accept: { 'application/json': ['.json'] } }] });
      const text = await holeSicherung();
      const strom = await datei.createWritable();
      await strom.write(text);
      await strom.close();
      if (await (await datei.getFile()).text() !== text) throw new Error('Die gespeicherte Datei stimmt nicht mit den Daten überein.');
      return { zeit: Date.now(), name: datei.name, bestaetigt: true };
    }
    const adresse = URL.createObjectURL(new Blob([await holeSicherung()], { type: 'application/json' }));
    const a = el('a');
    a.href = adresse;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(adresse), 60000);
    return { zeit: Date.now(), name, bestaetigt: false };
  }

  // Löschen in zwei Schritten: 1. Sicherung, 2. Name bzw. Jahr eintippen. Ohne Schritt 1 bleibt Schritt 2 gesperrt.
  function loeschKasten({ knopfText, warnung, eintippen, ausloesen }) {
    const k = el('div');
    const start = el('button', 'sekundaer gefahr', knopfText);
    start.type = 'button';
    start.addEventListener('click', () => {
      const kasten = el('div', 'loesch-kasten');
      const zeichneKasten = () => {
        const schritt1 = el('div', 'loesch-schritt');
        schritt1.append(el('strong', '', '1. Sicherung'));
        if (gesichert()) {
          schritt1.append(el('p', 'hinweis', `✓ ${sicherung.name} ist gespeichert. Bitte bis ${loeschenBis(new Date(sicherung.zeit))} löschen, sie enthält auch die hier gelöschten Daten.`));
        } else {
          schritt1.append(el('p', 'hinweis', window.showSaveFilePicker ? 'Im Projektordner unter „Sicherungen“ speichern.' : 'Die Datei landet bei deinen Downloads. Danach in den Projektordner unter „Sicherungen“ legen.'));
          const sichern = el('button', '', 'Sicherung speichern');
          sichern.type = 'button';
          sichern.addEventListener('click', async () => {
            sichern.disabled = true;
            melde('');
            try {
              sicherung = await speichereSicherung();
              zeichneKasten();
            } catch (e) {
              sichern.disabled = false;
              melde(e?.name === 'AbortError' ? 'Keine Sicherung gespeichert. Gelöscht wurde nichts.' : `Sicherung fehlgeschlagen, gelöscht wurde nichts: ${fehlerText(e)}`);
            }
          });
          schritt1.append(sichern);
          if (sicherung && !sicherung.bestaetigt && Date.now() - sicherung.zeit < SICHERUNG_GILT_MS) {
            const l = el('label', 'loesch-haken');
            const h = document.createElement('input');
            h.type = 'checkbox';
            h.addEventListener('change', () => { if (h.checked) { sicherung.bestaetigt = true; zeichneKasten(); } });
            l.append(h, ` Ich habe geprüft: ${sicherung.name} ist bei den Downloads angekommen.`);
            schritt1.append(l);
          }
        }
        const schritt2 = el('form', 'loesch-schritt');
        const feld = document.createElement('input');
        feld.setAttribute('aria-label', `Zum Bestätigen ${eintippen} eintippen`);
        feld.autocomplete = 'off';
        const weg = el('button', 'gefahr-voll', 'Endgültig löschen');
        weg.type = 'submit';
        feld.disabled = !gesichert();
        weg.disabled = true;
        feld.addEventListener('input', () => { weg.disabled = feld.value.trim() !== eintippen; });
        schritt2.append(el('strong', '', '2. Löschen'), el('p', 'hinweis', `${warnung} Zum Bestätigen eintippen: ${eintippen}`), feld, weg);
        schritt2.addEventListener('submit', (ev) => { ev.preventDefault(); if (feld.value.trim() === eintippen) ausloesen(weg); });
        const abbrechen = el('button', 'sekundaer', 'Abbrechen');
        abbrechen.type = 'button';
        abbrechen.addEventListener('click', () => k.replaceChildren(start));
        kasten.replaceChildren(schritt1, schritt2, abbrechen);
      };
      zeichneKasten();
      k.replaceChildren(kasten);
    });
    k.append(start);
    return k;
  }

  function konto(k) {
    const name = k.name ?? 'ohne Namen';
    const d = el('details', `spieler-konto${k.faellig ? ' faellig' : ''}`);
    d.open = offen.has(k.id);
    d.addEventListener('toggle', () => { if (d.open) offen.add(k.id); else offen.delete(k.id); });
    const kopf = el('summary');
    const zeile = el('span', 'spieler-kopf');
    zeile.append(el('strong', '', name), el('span', 'hinweis', k.letzte ? `zuletzt ${datum(k.letzte)}` : 'noch nie dabei'));
    kopf.append(zeile);
    const marken = el('span', 'spieler-marken');
    if (k.admin) marken.append(el('span', 'badge badge-neutral', 'Admin'));
    marken.append(k.rangliste ? el('span', 'badge badge-gut', 'Rangliste: ja') : el('span', 'badge badge-neutral', 'Rangliste: nein'));
    if (k.faellig) marken.append(el('span', 'badge badge-schlecht', 'Löschung fällig'));
    kopf.append(marken);
    d.append(kopf);
    const fakten = [
      `E-Mail: ${k.email ?? 'keine'}`,
      `Konto seit ${datum(k.seit)}, ${k.abende === 1 ? '1 Abend' : `${k.abende} Abende`} mit Ergebnissen`,
    ];
    if (k.offen_cent > 0) fakten.push(`Getränke offen: ${euro(k.offen_cent)}`);
    if (!k.admin) fakten.push(k.faellig ? `Zu löschen seit ${datum(k.loeschen_ab)} (24 Monate ohne Teilnahme)` : `Zu löschen ab ${datum(k.loeschen_ab)}, wenn keine Teilnahme dazukommt`);
    for (const f of fakten) d.append(el('p', 'hinweis', f));
    if (k.admin) return d;
    const grund = k.ergebnisse > 0 ? 'Löschen geht erst, wenn zu diesem Konto keine Ergebnisse mehr gespeichert sind.'
      : k.offen_cent > 0 ? 'Löschen geht erst, wenn die Getränke bezahlt sind.' : null;
    if (grund) { d.append(el('p', 'hinweis', grund)); return d; }
    d.append(loeschKasten({
      knopfText: 'Konto löschen',
      warnung: 'Profil, E-Mail-Adresse und Teilnahmen sind danach weg.',
      eintippen: name,
      ausloesen: (weg) => loesche(weg, 'konto_loeschen', { p_spieler: k.id, p_name: name }, () => `Konto „${name}“ gelöscht.`),
    }));
    return d;
  }

  async function zeichne() {
    lauf += 1;
    const meiner = lauf;
    const d = await lade();
    if (meiner !== lauf) return;
    const f = document.createDocumentFragment();
    const faellig = anzahlFaellig(d);
    const stand = el('section', `abend${faellig ? ' getraenke-test' : ''}`);
    const ja = d.konten.filter((k) => k.rangliste).length;
    stand.append(el('h3', '', faellig ? `${faellig === 1 ? '1 Löschung ist' : `${faellig} Löschungen sind`} fällig` : 'Nichts zu löschen'),
      el('p', 'hinweis', `${d.konten.length} Konten, ${ja} mit Zustimmung zur Rangliste.`),
      el('p', 'hinweis', 'Laut Datenschutzerklärung löschen wir Konten spätestens 24 Monate nach der letzten Teilnahme und Ergebnisse 12 Monate nach Ende des Kalenderjahres. Die App löscht nichts davon von selbst. Vor jeder Löschung speicherst du eine Sicherung.'));
    f.append(stand);

    const erg = el('section', 'abend');
    erg.append(el('h3', '', 'Ergebnisse nach Jahr'));
    if (d.ergebnisse.length === 0) erg.append(el('p', 'hinweis', 'Keine Ergebnisse gespeichert.'));
    for (const e of d.ergebnisse) {
      const z = el('div', 'spieler-jahr');
      z.append(el('p', '', `${e.jahr}: ${e.abende === 1 ? '1 Abend' : `${e.abende} Abende`}, ${e.spiele === 1 ? '1 Spiel' : `${e.spiele} Spiele`}`),
        el('p', 'hinweis', e.faellig ? `Zu löschen seit ${datum(e.loeschen_ab)}` : `Zu löschen ab ${datum(e.loeschen_ab)}`));
      if (e.faellig) {
        z.append(loeschKasten({
          knopfText: `Ergebnisse ${e.jahr} löschen`,
          warnung: 'Die Spiele fehlen danach in den Archiven, und die Spielstärke wird ohne sie neu berechnet. Termine und Teilnahmen bleiben.',
          eintippen: String(e.jahr),
          ausloesen: (weg) => loesche(weg, 'ergebnisse_loeschen', { p_jahr: e.jahr }, (n) => `${n === 1 ? '1 Spiel' : `${n} Spiele`} aus ${e.jahr} gelöscht.`),
        }));
      }
      erg.append(z);
    }
    f.append(erg);

    const liste = el('section', 'abend');
    liste.append(el('h3', '', 'Konten'));
    const sortiert = d.konten.slice().sort((x, y) => Number(y.faellig) - Number(x.faellig));
    liste.append(...sortiert.map(konto));
    f.append(liste);
    inhalt.replaceChildren(f);
  }

  return { zeichne, lade };
}
