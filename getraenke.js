// Seiten „Theke“ (Spieler) und „Getränke-Kasse“ (Admin), seit 1.6.0.
// Alle Schreibzugriffe laufen über Datenbankfunktionen; die Rechte prüft die Datenbank.
import {
  ZAHLARTEN, centAus, euro, gruppiere, kassentage, letzteEigene, monatText, monatVon, offenJeSpieler, offeneVon,
  positionen, positionenText, summeVon,
} from './src/getraenke.js?v=1';
import { fehlerText, zeitlimit } from './src/netz.js?v=1';

const el = (tag, klasse = '', text = null) => {
  const e = document.createElement(tag);
  if (klasse) e.className = klasse;
  if (text !== null) e.textContent = text;
  return e;
};
const tagText = (iso) => new Date(iso).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: '2-digit', timeZone: 'Europe/Berlin' });
const datumText = (datum) => datum.split('-').reverse().join('.');
const heute = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });

function neueKennung() {
  if (crypto.randomUUID) return crypto.randomUUID();
  // iPhones vor iOS 15.4
  const h = [...crypto.getRandomValues(new Uint8Array(16))];
  h[6] = (h[6] % 16) + 64;
  h[8] = (h[8] % 64) + 128;
  const s = h.map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}

/**
 * @param {{supabase, userId: () => string|null, istAdmin: () => boolean, inhalt: HTMLElement, status: HTMLElement}} o
 */
export function getraenkeSeiten({ supabase, userId, istAdmin, inhalt, status }) {
  let lauf = 0;
  let gezeichnet = 0;
  let ansicht = 'mein';
  const wahl = { abend: null, monat: null, offen: new Map() }; // Auswahl der Kasse, übersteht das Neuzeichnen
  // Kennung je Getränk, bis die Buchung sicher angekommen ist: Nochmal tippen nach einem Funkloch zählt nicht doppelt.
  const unterwegs = new Map();

  const melde = (text) => { status.textContent = text; };
  const geprueft = ({ data, error }) => { if (error) throw error; return data; };

  // Die Schnittstelle liefert höchstens 1000 Zeilen je Abruf, darum seitenweise.
  async function alleZeilen(tabelle, felder) {
    const alle = [];
    for (let von = 0; ; von += 1000) {
      const teil = geprueft(await supabase.from(tabelle).select(felder).order('id').range(von, von + 999).abortSignal(zeitlimit()));
      alle.push(...teil);
      if (teil.length < 1000) return alle;
    }
  }

  async function lade() {
    const signal = zeitlimit();
    const [st, getraenke, buchungen, zahlungen, abende] = await Promise.all([
      supabase.rpc('getraenke_status').abortSignal(signal).then(geprueft),
      supabase.from('getraenke').select('id, name, preis_cent, aktiv, sortierung').order('sortierung').abortSignal(signal).then(geprueft),
      alleZeilen('getraenk_buchungen', 'id, spieler_id, abend_id, getraenk_id, name, preis_cent, anzahl, erstellt_am, erstellt_von, zahlung_id'),
      alleZeilen('getraenk_zahlungen', 'id, spieler_id, betrag_cent, art, bezahlt_am, erstellt_am'),
      supabase.from('evenings').select('id, beginn_at, status').order('beginn_at').abortSignal(signal).then(geprueft),
    ]);
    buchungen.sort((x, y) => x.erstellt_am.localeCompare(y.erstellt_am));
    for (const [g, id] of unterwegs) if (buchungen.some((b) => b.id === id)) unterwegs.delete(g);
    return { ...st, getraenke, buchungen, zahlungen, abende };
  }

  // Aktion ausführen, danach neu laden. Während des Speicherns ist der Knopf gesperrt.
  // angekommen: prüft nach dem Neuladen, ob trotz Fehlermeldung gespeichert wurde (nur die Antwort ging verloren).
  async function ausfuehren(knopf, aktion, okText, angekommen = () => false) {
    if (knopf) knopf.disabled = true;
    melde('');
    let fehler = null;
    try {
      const { error } = await aktion();
      if (error) fehler = fehlerText(error);
    } catch (e) {
      fehler = fehlerText(e);
    }
    if (fehler) {
      // Sofort melden und den Knopf freigeben; das Neuladen kann im Funkloch noch dauern.
      melde(fehler);
      if (knopf) knopf.disabled = false;
    }
    try {
      await zeichne(ansicht);
      if (!fehler || angekommen()) melde(okText);
    } catch {
      if (knopf) knopf.disabled = false;
      if (!fehler) melde(`${okText} Die Anzeige konnte nicht aktualisiert werden, bitte Seite neu laden.`);
    }
  }
  const rpc = (name, werte) => () => supabase.rpc(name, werte).abortSignal(zeitlimit());

  const buche = (getraenk, knopf) => {
    if (!unterwegs.has(getraenk.id)) unterwegs.set(getraenk.id, neueKennung());
    const id = unterwegs.get(getraenk.id);
    return ausfuehren(knopf, async () => {
      const r = await supabase.rpc('getraenk_buchen', { p_id: id, p_getraenk: getraenk.id }).abortSignal(zeitlimit());
      if (!r.error) unterwegs.delete(getraenk.id);
      return r;
    }, `${getraenk.name} gebucht.`, () => unterwegs.get(getraenk.id) !== id);
  };

  // ---------- Spieler ----------

  function zeichneMein(d) {
    const f = document.createDocumentFragment();
    const uid = userId();
    const meine = d.buchungen.filter((b) => b.spieler_id === uid);
    const offen = offeneVon(meine);
    const abendText = (id) => { const a = d.abende.find((x) => x.id === id); return a ? tagText(a.beginn_at) : 'Abend'; };

    const stand = el('section', 'abend getraenke-offen');
    stand.append(el('p', 'hinweis', 'Offen bis zur nächsten Abrechnung'), el('p', 'getraenke-betrag', euro(summeVon(offen))));
    f.append(stand);

    const karte = el('section', 'abend');
    if (!d.abend) {
      karte.append(el('h3', '', 'Buchen'), el('p', 'hinweis', 'Buchen kannst du am Spielabend, ab 3 Stunden vor Beginn.'));
    } else {
      const heuteGebucht = meine.filter((b) => b.abend_id === d.abend);
      karte.append(el('h3', '', `Heute, ${abendText(d.abend)}`));
      for (const g of d.getraenke.filter((x) => x.aktiv)) {
        const zeile = el('div', 'getraenk-zeile');
        const info = el('div', 'getraenk-info');
        info.append(el('strong', '', g.name), el('span', 'hinweis', euro(g.preis_cent)));
        const anzahl = heuteGebucht.filter((b) => b.getraenk_id === g.id).reduce((s, b) => s + b.anzahl, 0);
        const letzte = letzteEigene(meine, { getraenkId: g.id, abendId: d.abend, userId: uid });
        const minus = el('button', 'sekundaer getraenk-knopf', '−1');
        minus.type = 'button';
        minus.disabled = !letzte;
        minus.setAttribute('aria-label', `${g.name}: letzte Buchung zurücknehmen`);
        minus.addEventListener('click', () => ausfuehren(minus, rpc('getraenk_stornieren', { p_buchung: letzte.id }), `${g.name} zurückgenommen.`));
        const zahl = el('span', anzahl > 0 ? 'getraenk-zahl aktiv' : 'getraenk-zahl', String(anzahl));
        const plus = el('button', 'getraenk-knopf', '+1');
        plus.type = 'button';
        plus.setAttribute('aria-label', `${g.name} buchen`);
        plus.addEventListener('click', () => buche(g, plus));
        zeile.append(info, minus, zahl, plus);
        karte.append(zeile);
      }
      karte.append(el('p', 'getraenke-heute', `Heute: ${euro(summeVon(heuteGebucht))}`));
      karte.append(el('p', 'hinweis', 'Getränke für deine Begleitung buchst du einfach bei dir mit. Vertippt? „−1“ nimmt die letzte Buchung zurück, aber nur heute.'));
    }
    f.append(karte);

    if (offen.length > 0) {
      const s = el('section', 'abend');
      s.append(el('h3', '', 'Noch offen'));
      for (const [abendId, liste] of gruppiere(offen, (b) => b.abend_id)) {
        const z = el('div', 'getraenke-posten');
        z.append(el('span', '', `${abendText(abendId)}: ${positionenText(liste)}`), el('strong', '', euro(summeVon(liste))));
        s.append(z);
      }
      s.append(el('p', 'hinweis', 'Abgerechnet wird am letzten Spielabend des Monats, bar oder mit Karte. Wer fehlt, zahlt beim nächsten Mal oder überweist an den Verein.'));
      f.append(s);
    }

    const bezahlt = d.zahlungen.filter((z) => z.spieler_id === uid).sort((x, y) => y.bezahlt_am.localeCompare(x.bezahlt_am));
    if (bezahlt.length > 0) {
      const s = el('section', 'abend');
      s.append(el('h3', '', 'Bezahlt'));
      for (const z of bezahlt) {
        const det = el('details', 'getraenke-zahlung');
        const sum = el('summary', '', `${datumText(z.bezahlt_am)} · ${euro(z.betrag_cent)} · ${ZAHLARTEN[z.art]}`);
        det.append(sum);
        for (const [abendId, liste] of gruppiere(meine.filter((b) => b.zahlung_id === z.id), (b) => b.abend_id)) {
          det.append(el('p', 'hinweis', `${abendText(abendId)}: ${positionenText(liste)} · ${euro(summeVon(liste))}`));
        }
        s.append(det);
      }
      s.append(el('p', 'hinweis', 'Wird 12 Monate nach der Abrechnung gelöscht.'));
      f.append(s);
    }
    return f;
  }

  // ---------- Admin ----------

  function abschnitt(titel, schluessel, offenStandard) {
    const d = el('details', 'abend getraenke-abschnitt');
    d.open = wahl.offen.get(schluessel) ?? offenStandard;
    d.addEventListener('toggle', () => wahl.offen.set(schluessel, d.open));
    d.append(el('summary', '', titel));
    return d;
  }

  function tabelle(kopf, zeilen, fuss = null) {
    const t = el('table', 'archiv-tabelle');
    const k = t.createTHead().insertRow();
    kopf.forEach((x, i) => k.append(el('th', i > 0 ? 'zahl' : '', x)));
    const b = t.createTBody();
    const zeile = (werte, klasse) => {
      const r = b.insertRow();
      if (klasse) r.className = klasse;
      werte.forEach((w, i) => { const c = r.insertCell(); c.textContent = w; if (i > 0) c.className = 'zahl'; });
    };
    for (const z of zeilen) zeile(z);
    if (fuss) zeile(fuss, 'summe');
    const w = el('div', 'tabelle-wrap');
    w.append(t);
    return w;
  }

  function auswahl(beschriftung, optionen, wert) {
    const l = el('label', '', beschriftung);
    const s = document.createElement('select');
    for (const [v, text] of optionen) s.append(new Option(text, v));
    if (wert !== null && wert !== undefined && optionen.some(([v]) => v === wert)) s.value = wert;
    l.append(s);
    return [l, s];
  }

  async function zeichneKasse(d) {
    const signal = zeitlimit();
    const [profile, einst] = await Promise.all([
      supabase.from('profiles').select('id, anzeigename').abortSignal(signal).then(geprueft),
      supabase.from('getraenke_einstellung').select('id, fuer_alle, testkonto, loeschfrist_monate').abortSignal(signal).then(geprueft),
    ]);
    return () => kasse(d, profile, einst[0]);
  }

  function kasse(d, profile, einstellung) {
    const f = document.createDocumentFragment();
    const name = (id) => profile.find((p) => p.id === id)?.anzeigename ?? 'Ohne Spielernamen';
    const abendVon = (id) => d.abende.find((a) => a.id === id);
    const abendText = (id) => (abendVon(id) ? tagText(abendVon(id).beginn_at) : 'Abend');

    // Freigabe
    const frei = el('section', einstellung.fuer_alle ? 'abend' : 'abend getraenke-test');
    frei.append(el('h3', '', einstellung.fuer_alle ? 'Für alle Spieler freigeschaltet' : 'Testbetrieb'));
    frei.append(el('p', 'hinweis', einstellung.fuer_alle
      ? 'Alle Spieler sehen „Theke“ und können am Spielabend buchen.'
      : `Nur Admins${einstellung.testkonto ? ` und „${name(einstellung.testkonto)}“` : ''} sehen „Theke“.`));
    const um = el('button', einstellung.fuer_alle ? 'sekundaer' : '', einstellung.fuer_alle ? 'Für Spieler wieder ausblenden' : 'Für alle Spieler freischalten');
    um.type = 'button';
    um.addEventListener('click', () => {
      const neu = !einstellung.fuer_alle;
      if (!confirm(neu ? '„Theke“ jetzt für alle Spieler freischalten?' : '„Theke“ für die Spieler ausblenden? Gebuchtes bleibt erhalten.')) return;
      ausfuehren(um, () => supabase.from('getraenke_einstellung').update({ fuer_alle: neu }).eq('id', 1), neu ? 'Für alle freigeschaltet.' : 'Für Spieler ausgeblendet.');
    });
    frei.append(um);

    // Offen und abrechnen
    const offene = offenJeSpieler(d.buchungen);
    const ab = abschnitt(`Offen: ${euro(offene.reduce((s, o) => s + o.cent, 0))} (${offene.length} Spieler)`, 'offen', true);
    if (offene.length === 0) ab.append(el('p', 'hinweis', 'Alles bezahlt.'));
    else {
      const datumLabel = el('label', '', 'Bezahlt am');
      const datum = document.createElement('input');
      datum.type = 'date';
      datum.value = heute();
      datum.max = heute();
      datumLabel.append(datum);
      ab.append(datumLabel);
      for (const o of offene) {
        const k = el('div', 'kasse-spieler');
        const kopf = el('div', 'getraenke-posten');
        kopf.append(el('strong', '', name(o.spielerId)), el('strong', '', euro(o.cent)));
        const det = el('details', 'hinweis');
        det.open = wahl.offen.get(`s-${o.spielerId}`) ?? false;
        det.addEventListener('toggle', () => wahl.offen.set(`s-${o.spielerId}`, det.open));
        det.append(el('summary', '', positionenText(o.buchungen)));
        for (const b of o.buchungen) {
          const z = el('div', 'getraenke-posten');
          z.append(el('span', '', `${abendText(b.abend_id)} · ${b.anzahl}× ${b.name} · ${euro(b.anzahl * b.preis_cent)}${b.erstellt_von === b.spieler_id ? '' : ' · nachgetragen'}`));
          const weg = el('button', 'sekundaer klein', 'Löschen');
          weg.type = 'button';
          weg.addEventListener('click', () => {
            if (!confirm(`${b.anzahl}× ${b.name} bei ${name(b.spieler_id)} löschen?`)) return;
            ausfuehren(weg, rpc('getraenk_stornieren', { p_buchung: b.id }), 'Buchung gelöscht.');
          });
          z.append(weg);
          det.append(z);
        }
        const knoepfe = el('div', 'kasse-arten');
        for (const [art, text] of Object.entries(ZAHLARTEN)) {
          const z = el('button', 'sekundaer', text);
          z.type = 'button';
          z.addEventListener('click', () => {
            if (!datum.value) { melde('Bitte ein Zahlungsdatum wählen.'); return; }
            if (!confirm(`${name(o.spielerId)} hat ${euro(o.cent)} bezahlt (${text}, ${datumText(datum.value)})?`)) return;
            ausfuehren(z, rpc('getraenke_abrechnen', { p_spieler: o.spielerId, p_betrag: o.cent, p_art: art, p_bezahlt_am: datum.value }), `${name(o.spielerId)}: ${euro(o.cent)} bezahlt (${text}).`);
          });
          knoepfe.append(z);
        }
        k.append(kopf, det, el('p', 'hinweis', 'Bezahlt mit:'), knoepfe);
        ab.append(k);
      }
    }

    // Abend: Übersicht zum Abgleich mit der Strichliste
    const gebuchteAbende = new Set(d.buchungen.map((b) => b.abend_id));
    const jetzt = Date.now() + 3 * 3600 * 1000;
    const abende = d.abende.filter((a) => gebuchteAbende.has(a.id) || (a.status !== 'abgesagt' && a.status !== 'entwurf' && new Date(a.beginn_at).getTime() <= jetzt)).reverse();
    const abendOptionen = abende.map((a) => [a.id, tagText(a.beginn_at)]);
    if (!abende.some((a) => a.id === wahl.abend)) wahl.abend = d.abend ?? abende[0]?.id ?? null;
    const ueb = abschnitt('Übersicht je Abend (Abgleich Strichliste)', 'abend', true);
    if (!wahl.abend) ueb.append(el('p', 'hinweis', 'Noch kein Spielabend.'));
    else {
      const [l, s] = auswahl('Abend', abendOptionen, wahl.abend);
      s.addEventListener('change', () => { wahl.abend = s.value; zeichne(ansicht).catch(() => {}); });
      ueb.append(l);
      const b = d.buchungen.filter((x) => x.abend_id === wahl.abend);
      if (b.length === 0) ueb.append(el('p', 'hinweis', 'An diesem Abend ist nichts gebucht.'));
      else {
        const sorten = positionen(b).map((p) => p.name).filter((n, i, a) => a.indexOf(n) === i);
        const zahl = (liste, n) => { const x = liste.filter((y) => y.name === n).reduce((q, y) => q + y.anzahl, 0); return x ? String(x) : ''; };
        ueb.append(tabelle(['Spieler', ...sorten, 'Summe'],
          [...gruppiere(b, (x) => x.spieler_id)].map(([id, liste]) => [name(id), ...sorten.map((n) => zahl(liste, n)), euro(summeVon(liste))]).sort((x, y) => x[0].localeCompare(y[0])),
          ['Gesamt', ...sorten.map((n) => zahl(b, n)), euro(summeVon(b))]));
      }
    }

    // Nachtragen
    const nach = abschnitt('Nachtragen', 'nachtragen', false);
    if (wahl.abend) {
      const form = el('form', 'kasse-form');
      const spieler = profile.filter((p) => p.anzeigename).sort((x, y) => x.anzeigename.localeCompare(y.anzeigename));
      const [la, sa] = auswahl('Abend', abendOptionen, wahl.abend);
      const [ls, ss] = auswahl('Spieler', [['', 'Bitte wählen …'], ...spieler.map((p) => [p.id, p.anzeigename])], wahl.nachSpieler);
      const [lg, sg] = auswahl('Getränk', d.getraenke.map((g) => [g.id, `${g.name} · ${euro(g.preis_cent)}${g.aktiv ? '' : ' (inaktiv)'}`]), null);
      const ln = el('label', '', 'Anzahl');
      const n = document.createElement('input');
      Object.assign(n, { type: 'number', min: '1', max: '50', value: '1', required: true });
      ln.append(n);
      const ok = el('button', '', 'Nachtragen');
      ok.type = 'submit';
      ss.required = true;
      const kennung = neueKennung(); // bleibt bis zum Neuzeichnen gleich, doppelt senden zählt einmal
      form.addEventListener('submit', (ev) => {
        ev.preventDefault();
        wahl.nachSpieler = ss.value;
        ausfuehren(ok, rpc('getraenk_nachtragen', { p_id: kennung, p_spieler: ss.value, p_abend: sa.value, p_getraenk: sg.value, p_anzahl: Number(n.value) }), `Nachgetragen: ${n.value}× ${sg.selectedOptions[0].text.split(' · ')[0]} für ${name(ss.value)}.`);
      });
      form.append(la, ls, lg, ln, ok);
      nach.append(form);
    }

    // Monat
    const monate = [...new Set(d.buchungen.map((b) => monatVon(abendVon(b.abend_id)?.beginn_at ?? b.erstellt_am)))].sort().reverse();
    const mon = abschnitt('Übersicht je Monat', 'monat', false);
    if (monate.length === 0) mon.append(el('p', 'hinweis', 'Noch nichts gebucht.'));
    else {
      if (!monate.includes(wahl.monat)) wahl.monat = monate[0];
      const [l, s] = auswahl('Monat', monate.map((m) => [m, monatText(m)]), wahl.monat);
      s.addEventListener('change', () => { wahl.monat = s.value; zeichne(ansicht).catch(() => {}); });
      const b = d.buchungen.filter((x) => monatVon(abendVon(x.abend_id)?.beginn_at ?? x.erstellt_am) === wahl.monat);
      mon.append(l,
        tabelle(['Getränk', 'Anzahl', 'Summe'], positionen(b).map((p) => [`${p.name} (${euro(p.preis_cent)})`, String(p.anzahl), euro(p.cent)]), ['Gesamt', String(b.reduce((q, x) => q + x.anzahl, 0)), euro(summeVon(b))]),
        tabelle(['Spieler', 'Summe', 'davon offen'], [...gruppiere(b, (x) => x.spieler_id)].map(([id, liste]) => [name(id), euro(summeVon(liste)), euro(summeVon(offeneVon(liste)))]).sort((x, y) => x[0].localeCompare(y[0]))));
    }

    // Zahlungen
    const zahl = abschnitt('Zahlungen und Kassensummen', 'zahlungen', false);
    const tage = kassentage(d.zahlungen);
    if (tage.length === 0) zahl.append(el('p', 'hinweis', 'Noch keine Zahlungen.'));
    for (const t of tage) {
      const k = el('div', 'kasse-spieler');
      const kopf = el('div', 'getraenke-posten');
      kopf.append(el('strong', '', datumText(t.tag)), el('strong', '', euro(t.cent)));
      k.append(kopf, el('p', 'hinweis', Object.entries(ZAHLARTEN).filter(([a]) => t.arten[a] > 0).map(([a, x]) => `${x} ${euro(t.arten[a])}`).join(' · ')));
      for (const z of t.zahlungen) {
        const r = el('div', 'getraenke-posten');
        r.append(el('span', '', `${name(z.spieler_id)} · ${euro(z.betrag_cent)} · ${ZAHLARTEN[z.art]}`));
        const weg = el('button', 'sekundaer klein', 'Zurücknehmen');
        weg.type = 'button';
        weg.addEventListener('click', () => {
          if (!confirm(`Zahlung von ${name(z.spieler_id)} über ${euro(z.betrag_cent)} zurücknehmen? Der Betrag ist danach wieder offen.`)) return;
          ausfuehren(weg, rpc('getraenke_zahlung_zuruecknehmen', { p_zahlung: z.id }), 'Zahlung zurückgenommen.');
        });
        r.append(weg);
        k.append(r);
      }
      zahl.append(k);
    }
    zahl.append(el('p', 'hinweis', `Bezahltes wird ${einstellung.loeschfrist_monate} Monate nach der Abrechnung automatisch gelöscht. Offenes bleibt, bis es bezahlt ist.`));

    // Preisliste
    const preise = abschnitt('Preisliste', 'preise', false);
    const preisForm = (g) => {
      const form = el('form', 'preis-form');
      const nameFeld = document.createElement('input');
      Object.assign(nameFeld, { value: g?.name ?? '', placeholder: 'Neues Getränk', maxLength: 40, required: true });
      nameFeld.setAttribute('aria-label', 'Name');
      const preisFeld = document.createElement('input');
      Object.assign(preisFeld, { value: g ? euro(g.preis_cent).replace(' €', '') : '', placeholder: '1,50', inputMode: 'decimal', required: true });
      preisFeld.setAttribute('aria-label', 'Preis in Euro');
      const ok = el('button', 'sekundaer', g ? 'Speichern' : 'Hinzufügen');
      ok.type = 'submit';
      form.append(nameFeld, preisFeld, ok);
      if (g) {
        const an = el('button', 'sekundaer', g.aktiv ? 'Ausblenden' : 'Einblenden');
        an.type = 'button';
        an.addEventListener('click', () => ausfuehren(an, () => supabase.from('getraenke').update({ aktiv: !g.aktiv }).eq('id', g.id), `${g.name} ${g.aktiv ? 'ausgeblendet' : 'wieder sichtbar'}.`));
        form.append(an);
        if (!g.aktiv) form.classList.add('inaktiv');
      }
      form.addEventListener('submit', (ev) => {
        ev.preventDefault();
        const cent = centAus(preisFeld.value);
        const neuerName = nameFeld.value.trim();
        if (cent === null) { melde('Bitte einen Preis wie 1,50 eingeben (höchstens 100 €).'); return; }
        if (neuerName.length < 2) { melde('Bitte einen Namen mit mindestens 2 Zeichen eingeben.'); return; }
        const doppelt = d.getraenke.some((x) => x.id !== g?.id && x.name.trim().toLowerCase() === neuerName.toLowerCase());
        if (doppelt) { melde(`„${neuerName}“ gibt es schon.`); return; }
        const letzte = Math.max(0, ...d.getraenke.map((x) => x.sortierung));
        ausfuehren(ok, () => (g
          ? supabase.from('getraenke').update({ name: neuerName, preis_cent: cent }).eq('id', g.id)
          : supabase.from('getraenke').insert({ name: neuerName, preis_cent: cent, sortierung: letzte + 10 })), `${neuerName}: ${euro(cent)} gespeichert.`);
      });
      return form;
    };
    preise.append(...d.getraenke.map(preisForm), preisForm(null), el('p', 'hinweis', 'Ein neuer Preis gilt ab der nächsten Buchung. Bereits Gebuchtes behält den alten Preis.'));

    f.append(frei, ab, ueb, nach, mon, zahl, preise);
    return f;
  }

  /** @param {'mein'|'kasse'} welche */
  async function zeichne(welche) {
    ansicht = welche;
    lauf += 1;
    const meiner = lauf;
    const d = await lade();
    let fertig;
    if (!d.frei) fertig = () => el('p', 'hinweis', 'Die Theke ist noch nicht freigeschaltet.');
    else if (welche === 'kasse' && istAdmin()) fertig = await zeichneKasse(d);
    else fertig = () => zeichneMein(d);
    if (meiner < gezeichnet) return; // eine neuere Anzeige steht schon
    gezeichnet = meiner;
    inhalt.replaceChildren(fertig());
  }

  return { zeichne, leereMeldung: () => melde('') };
}
