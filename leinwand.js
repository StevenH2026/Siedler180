import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config.js';
import { computeStandings } from './src/legquote.js';
import { starteAvatarSchmuck } from './src/avatar.js?v=2';
import { SPIELMODI, modusVon, modusKurz, finaleAbweichend, koAbweichend, modusFuerSpiel } from './src/spielmodus.js?v=5';
import { gruppenTabellen, abendPlaetze, finaleUebersicht, offeneGleichstaende, bullFuer, istFinale } from './src/abend.js?v=10';
import { boardStreifen, boardAnzahl, warteschlange, belegteSpieler } from './src/boards.js?v=1';
import { ANSICHTEN, PRO_SEITE, folienPlan } from './src/folien.js?v=1';
import { istKo, koBaum, koKurz, koSeite, koSpalten, koDoppelOut, quelleText } from './src/ko.js?v=1';

// Leinwand: zeigt den vom Admin markierten Abend, solange er läuft (nicht gewertet, nicht abgesagt,
// höchstens 12 Stunden nach Beginn). Die Lesefunktion liefert nur an angemeldete Admins Daten; die Leinwand
// nutzt dafür die Anmeldung der App im selben Browser. Ansicht und Wechselzeit wählt man oben im Bild;
// die Wahl wird im Browser dieses Geräts gemerkt.
const AKTUALISIEREN_SEKUNDEN = 8;
const SCHLUESSEL = 'siedler180-leinwand';
// Seit 1.5.0 ist „Automatisch“ Standard. Die Wahl aus älteren Versionen gilt nicht mehr (nur die Wechselzeit),
// sonst bliebe auf dem Beamer-PC die alte Ansicht stehen.
const EINSTELLUNG_STAND = 2;
const STANDARD = { ansicht: 'automatik', sek: 12 };
const ERLAUBTE_SEKUNDEN = [8, 12, 20, 30, 60];

const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

const $ = (id) => document.getElementById(id);
let einstellung = leseEinstellung();
let spiele = [];
let gruppen = [];
let bull = []; // Ausbullen-Reihenfolge: Array<{group_name, spieler (Name), rang}>
let folien = [];
let index = 0;
let abendDaten = null;
let wechselTimer = null;
// Nach dem Ende des Abends (gewertet, Markierung weg oder Zeitfenster vorbei) bleibt die letzte
// Ansicht stehen, ergänzt um die Gesamtrangliste, bis die Seite geschlossen wird.
let abschluss = null;

function leseEinstellung() {
  try {
    const gespeichert = JSON.parse(localStorage.getItem(SCHLUESSEL) || 'null');
    if (gespeichert && ERLAUBTE_SEKUNDEN.includes(Number(gespeichert.sek))) {
      const gueltig = gespeichert.stand === EINSTELLUNG_STAND && Object.hasOwn(ANSICHTEN, gespeichert.ansicht);
      return { ansicht: gueltig ? gespeichert.ansicht : STANDARD.ansicht, sek: Number(gespeichert.sek) };
    }
  } catch { /* Speicher nicht verfügbar: Standard nehmen */ }
  return { ...STANDARD };
}

function speichereEinstellung() {
  try {
    localStorage.setItem(SCHLUESSEL, JSON.stringify({ ...einstellung, stand: EINSTELLUNG_STAND }));
  } catch { /* nicht gespeicherte Wahl ist nicht schlimm */ }
}

function zeitText(iso) {
  return new Date(iso).toLocaleString('de-DE', {
    timeZone: 'Europe/Berlin', weekday: 'long', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
  });
}

function tabelle(kopf, zeilen) {
  const wrap = document.createElement('div');
  wrap.className = 'tabelle-wrap';
  const t = document.createElement('table');
  const k = t.createTHead().insertRow();
  for (const text of kopf) {
    const th = document.createElement('th');
    th.textContent = text;
    k.append(th);
  }
  const body = t.createTBody();
  for (const zeile of zeilen) {
    const tr = body.insertRow();
    for (const wert of zeile) tr.insertCell().textContent = wert;
  }
  wrap.append(t);
  return wrap;
}

// Feste Farbe je Gruppe (nur Leinwand, Entscheidung 21.11.2026). Alle Finalgruppen in Gold.
const GRUPPEN_FARBEN = ['#7fd6a0', '#7fbef5', '#f5b86b', '#d9a0ee', '#f28d8d', '#e8df72', '#75dcd6', '#c7c7c7'];
function gruppenFarbe(name) {
  if (!name) return null;
  if (name.startsWith('Finale')) return '#f2c94c';
  const m = name.match(/^Gruppe ([A-Z])$/);
  return m ? GRUPPEN_FARBEN[(m[1].charCodeAt(0) - 65) % GRUPPEN_FARBEN.length] : null;
}

// Tabellenkopf in Gruppenfarbe.
function faerbeKopf(wrap, farbe) {
  if (farbe) for (const th of wrap.querySelectorAll('th')) th.style.color = farbe;
  return wrap;
}

// Spalte mit Gruppennamen einfärben.
function faerbeGruppenSpalte(wrap, spalte) {
  for (const tr of wrap.querySelectorAll('tbody tr')) {
    const td = tr.cells[spalte];
    const farbe = td && gruppenFarbe(td.textContent);
    if (farbe) td.style.color = farbe;
  }
  return wrap;
}

const AUSBULLEN_VERMERK = 'Reihenfolge bei Gleichstand nach Ausbullen.';

function gruppenTabelle(g) {
  const zeilen = g.tabelle.map((e) => [
    g.hatErgebnis ? String(e.rang) : '–',
    e.id,
    `${e.legsGewonnen}:${e.legsVerloren}`,
    String(e.spiele),
  ]);
  const hülle = document.createElement('div');
  hülle.append(faerbeKopf(tabelle(['Platz', 'Spieler', 'Legs', 'Spiele'], zeilen), gruppenFarbe(g.gruppe)));
  if (bullFuer(bull, g.gruppe)) hülle.append(absatz(AUSBULLEN_VERMERK, 'hinweis'));
  return hülle;
}

function baueFolien() {
  const vorher = folien.map((f) => f.titel).join('|');
  folien = abendDaten ? folienPlan({
    ansicht: einstellung.ansicht,
    spiele,
    bull,
    turniermodus: abendDaten.turniermodus,
    beendet: Boolean(abschluss),
    gesamtAnzahl: abschluss?.gesamt?.ergebnis.ranking.length ?? 0,
  }) : [];
  // Neue Phase (z. B. Finale ausgelost): vorne anfangen. Während „Abend beendet“ nur Seiten ergänzen.
  if (!abschluss && folien.map((f) => f.titel).join('|') !== vorher) index = 0;
  $('wechsel').disabled = folien.length < 2;
}

function legquoteText(q) {
  return q === null ? '–' : `${(q * 100).toFixed(1).replace('.', ',')} %`;
}

// Gesamtrangliste wie im Ranglisten-Fenster der App: gewertete Abende der letzten 12 Monate,
// ab 4 gewerteten Abenden je Spieler. Liest mit der Admin-Anmeldung dieses Browsers.
async function ladeGesamt() {
  const [ev, ma, pr] = await Promise.all([
    supabase.from('evenings').select('id, datum, status').eq('status', 'gewertet'),
    supabase.from('matches').select('evening_id, spieler_a, spieler_b, legs_a, legs_b, bestaetigt_von'),
    supabase.from('profiles').select('id, anzeigename, rangliste_optin'),
  ]);
  for (const r of [ev, ma, pr]) if (r.error) throw r.error;
  const namen = new Map(pr.data.map((p) => [p.id, p.anzeigename ?? 'Unbekannt']));
  // Gesamtrangliste nur mit Zustimmung der Spieler (seit 1.2.5).
  const mitAlias = new Set(pr.data.filter((p) => p.anzeigename && p.rangliste_optin).map((p) => p.id));
  const heute = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  const evenings = ev.data.map((e) => ({
    id: e.id,
    date: e.datum,
    status: 'gewertet',
    matches: ma.data
      .filter((m) => m.evening_id === e.id && m.bestaetigt_von && m.legs_a !== null)
      .map((m) => ({ a: m.spieler_a, b: m.spieler_b, legsA: m.legs_a, legsB: m.legs_b })),
  }));
  const ergebnis = computeStandings({ evenings, optin: mitAlias, today: heute });
  return { ergebnis, namen };
}

function gesamtAnsicht(seite = 0) {
  const hülle = document.createElement('div');
  hülle.className = 'rangliste-leinwand liste-leinwand';
  if (!abschluss.gesamt) {
    hülle.append(absatz(abschluss.fehler ? `Gesamtrangliste nicht verfügbar: ${abschluss.fehler}` : 'Gesamtrangliste wird geladen …', 'hinweis'));
    return hülle;
  }
  const { ergebnis, namen } = abschluss.gesamt;
  const letzteSeite = (seite + 1) * PRO_SEITE >= ergebnis.ranking.length;
  if (ergebnis.ranking.length > 0) {
    hülle.append(tabelle(['Rang', 'Spieler', 'Legs gew.', 'Legs verl.', 'Legquote', 'Abende'],
      ergebnis.ranking.slice(seite * PRO_SEITE, (seite + 1) * PRO_SEITE).map((r) => [
        String(r.rank), namen.get(r.player) ?? 'Unbekannt', String(r.legsWon), String(r.legsLost),
        legquoteText(r.legquote), String(r.evenings),
      ])));
  } else {
    hülle.append(absatz('Die Gesamtrangliste zählt ab 4 gewerteten Abenden je Spieler.', 'gross'));
  }
  const unterwegs = ergebnis.unranked.filter((r) => r.evenings > 0);
  if (unterwegs.length > 0 && letzteSeite) {
    hülle.append(absatz(`Noch nicht genug Abende: ${unterwegs
      .map((r) => `${namen.get(r.player) ?? 'Unbekannt'} (${r.evenings})`).join(', ')}`, 'hinweis'));
  }
  return hülle;
}

function ergebnisseAnsicht(liste) {
  const mitBoard = liste.some((s) => s.board);
  const kopf = ['Runde', ...(mitBoard ? ['Board'] : []), 'Gruppe', 'Paarung', 'Ergebnis'];
  const hülle = document.createElement('div');
  hülle.className = 'spielplan-leinwand ergebnisse-leinwand liste-leinwand';
  hülle.append(faerbeGruppenSpalte(tabelle(kopf, liste.map((s) => [
    istKo(s.group_name) ? 'K.-o.' : s.group_name.startsWith('Finale Rang') ? `Finale ${s.runde}` : String(s.runde),
    ...(mitBoard ? [s.board ? String(s.board) : '–'] : []),
    istKo(s.group_name) ? koKurz(s.group_name) : s.group_name,
    `${s.spieler_a} – ${s.spieler_b}`,
    `${s.legs_a}:${s.legs_b}`,
  ])), mitBoard ? 2 : 1));
  return hülle;
}

function absatz(text, klasse = '') {
  const p = document.createElement('p');
  p.textContent = text;
  if (klasse) p.className = klasse;
  return p;
}

// Name einer Seite (Leinwand: Kennung = Spielername); offene K.-o.-Plätze als „Sieger VF2“.
const seiteA = (s) => s.spieler_a ?? quelleText(s.ko_quelle_a);
const seiteB = (s) => s.spieler_b ?? quelleText(s.ko_quelle_b);
const paarung = (s) => `${seiteA(s)} – ${seiteB(s)}`;
const titelVon = (s) => (istKo(s.group_name) ? koKurz(s.group_name) : s.group_name);

function uhrzeit(iso) {
  return new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });
}

function grundText(grund) {
  if (!grund) return '';
  if (grund.art === 'quelle') return `wartet auf ${grund.quellen.map(quelleText).join(' und ')}`;
  return `wartet auf ${grund.spieler.join(' und ')}`;
}

// Modus einer Partie (seit 1.4.2 je Spiel gespeichert, sonst nach der Regel des Abends).
// Angezeigt nur, wenn der Abend mehr als einen Modus hat.
function modusVonSpiel(s) {
  if (!finaleAbweichend(abendDaten) && !koAbweichend(abendDaten)) return '';
  return SPIELMODI[modusFuerSpiel(abendDaten, s)]?.kurz ?? '';
}

// Board-Streifen (seit 1.4.0): fest oben auf jeder Folie außer den Ranglisten.
function zeichneStreifen(folie) {
  const el = $('streifen');
  const offen = spiele.some((s) => s.legs_a === null || s.legs_a === undefined);
  const aus = !folie || abschluss || !offen || ['rangliste', 'gesamt'].includes(folie.typ);
  el.hidden = Boolean(aus);
  if (aus) {
    el.replaceChildren();
    return;
  }
  const zeilen = boardStreifen(spiele, { boards: boardAnzahl(spiele) });
  el.replaceChildren(...zeilen.map((z) => {
    const k = document.createElement('div');
    k.className = `board-karte ${z.zustand}`;
    const kopf = document.createElement('div');
    kopf.className = 'board-kopf';
    kopf.textContent = `Board ${z.board}`;
    const zustand = document.createElement('span');
    zustand.className = 'board-zustand';
    zustand.textContent = z.zustand === 'laeuft' ? `läuft seit ${uhrzeit(z.seit)}`
      : z.zustand === 'dran' ? 'jetzt dran' : 'frei';
    kopf.append(zustand);
    k.append(kopf);
    if (z.spiel) {
      const p = document.createElement('div');
      p.className = 'paarung board-jetzt';
      p.textContent = paarung(z.spiel);
      const info = document.createElement('div');
      info.className = 'board-info';
      // Gruppenname in der Gruppenfarbe wie in Tabellen und Spielplan (seit 1.4.3).
      const titel = document.createElement('span');
      titel.textContent = titelVon(z.spiel);
      const farbe = gruppenFarbe(z.spiel.group_name);
      if (farbe) titel.style.color = farbe;
      info.append(titel);
      const modus = modusVonSpiel(z.spiel);
      if (modus) info.append(` · ${modus}`);
      k.append(p, info);
    }
    if (z.danach) {
      const d = document.createElement('div');
      d.className = 'board-danach';
      const label = document.createElement('span');
      label.className = 'board-label';
      label.textContent = z.spiel ? 'danach' : 'als Nächstes';
      const n = document.createElement('span');
      n.className = 'paarung';
      n.textContent = paarung(z.danach);
      d.append(label, n);
      if (z.grund) d.append(Object.assign(document.createElement('span'), { className: 'board-grund', textContent: grundText(z.grund) }));
      k.append(d);
    }
    return k;
  }));
}

// Spielplan (seit 1.4.0 boardweise): Warteschlange in Spielreihenfolge und wer gerade Pause hat.
function spielplanAnsicht() {
  const hülle = document.createElement('div');
  hülle.className = 'spielplan-leinwand';
  const offen = spiele.filter((s) => s.legs_a === null || s.legs_a === undefined);
  if (offen.length === 0) {
    const gleich = offeneGleichstaende(spiele, bull);
    if (gleich.length > 0) {
      for (const g of gleich) hülle.append(absatz(`Gleichstand in ${g.gruppe}: ${g.ids.join(', ')}. Bitte ausbullen!`, 'gross'));
      return hülle;
    }
    const finaleFehlt = gruppen.length >= 2 && !spiele.some((s) => istFinale(s.group_name));
    hülle.append(absatz(finaleFehlt
      ? (abendDaten.turniermodus === 'ko' ? 'Vorrunde beendet. Der K.-o.-Baum wird gleich ausgelost.' : 'Vorrunde beendet. Das Finale wird gleich ausgelost.')
      : 'Alle Spiele sind gespielt.', 'gross'));
    return hülle;
  }
  const wartend = warteschlange(spiele).slice(0, 8);
  const belegt = belegteSpieler(spiele);
  if (wartend.length > 0) {
    const abschnitt = document.createElement('section');
    const h = document.createElement('h3');
    h.textContent = 'Als Nächstes';
    abschnitt.append(h, faerbeGruppenSpalte(tabelle(['Spiel', 'Paarung', ''], wartend.map((s) => {
      const fehlt = [s.spieler_a, s.spieler_b].filter((p) => p && belegt.has(p));
      const hinweis = !s.spieler_a || !s.spieler_b ? 'Paarung offen' : fehlt.length > 0 ? `wartet auf ${fehlt.join(' und ')}` : '';
      return [titelVon(s), paarung(s), hinweis];
    })), 0));
    hülle.append(abschnitt);
  }
  // Wer in dieser Phase gerade nicht am Board steht.
  const phase = spiele.filter((s) => istFinale(s.group_name) === offen.some((o) => istFinale(o.group_name)));
  const alle = new Set(phase.flatMap((s) => [s.spieler_a, s.spieler_b]).filter(Boolean));
  for (const p of belegt) alle.delete(p);
  if (alle.size > 0) hülle.append(absatz(`Pause: ${[...alle].join(', ')}`, 'hinweis'));
  return hülle;
}

// K.-o.-Modus (seit 1.4.0): links die Vorrundengruppen, rechts der Turnierbaum (vor der Auslosung: Vorschau).
function koAnsicht(breit = false) {
  const raster = document.createElement('div');
  raster.className = 'finale-leinwand ko-leinwand';
  const links = document.createElement('section');
  const vorrundeFertig = spiele.filter((s) => !istFinale(s.group_name)).every((s) => s.bestaetigt_von);
  links.append(Object.assign(document.createElement('h3'), { textContent: vorrundeFertig ? 'Vorrunde' : 'Vorrunde (Zwischenstand)' }));
  for (const g of gruppen) {
    const titel = document.createElement('h4');
    titel.textContent = g.gruppe;
    titel.style.color = gruppenFarbe(g.gruppe) ?? '';
    links.append(titel, faerbeKopf(tabelle(['Platz', 'Spieler'],
      g.tabelle.map((e) => [g.hatErgebnis ? String(e.rang) : '–', e.id])), gruppenFarbe(g.gruppe)));
    if (bullFuer(bull, g.gruppe)) links.append(absatz(AUSBULLEN_VERMERK, 'hinweis'));
  }
  const rechts = document.createElement('section');
  rechts.className = 'ko-baum';
  const ko = spiele.filter((s) => istKo(s.group_name));
  if (ko.length === 0) {
    rechts.append(Object.assign(document.createElement('h3'), { textContent: vorrundeFertig ? 'Viertelfinale' : 'Viertelfinale (vorläufig)' }));
    try {
      if (gruppen.length !== 2 || !gruppen.every((g) => g.hatErgebnis)) throw new Error('Die Paarungen stehen fest, sobald jede Gruppe Ergebnisse hat.');
      const [g1, g2] = gruppen.slice().sort((x, y) => y.tabelle.length - x.tabelle.length || x.gruppe.localeCompare(y.gruppe));
      const baum = koBaum({ A: g1.tabelle.map((e) => e.id), B: g2.tabelle.map((e) => e.id) });
      for (const m of baum) {
        if (m.group.includes('Viertelfinale')) rechts.append(absatz(`${koKurz(m.group)}: ${m.a} – ${m.b}`));
        else if (m.group.includes('Halbfinale') && m.a) rechts.append(absatz(`${m.a}: Freilos, direkt im Halbfinale`, 'hinweis'));
      }
    } catch (e) {
      rechts.append(absatz(e.message, 'hinweis'));
    }
  } else {
    const { runden, platzierung } = koSpalten(spiele);
    const box = (s) => {
      const k = document.createElement('div');
      k.className = 'ko-spiel';
      if ((s.legs_a === null || s.legs_a === undefined) && s.zugeordnet_am && s.board) k.classList.add('am-board');
      const t = document.createElement('div');
      t.className = 'ko-titel';
      const ort = (s.legs_a === null || s.legs_a === undefined) && s.zugeordnet_am && s.board ? ` · Board ${s.board}` : '';
      t.textContent = `${koKurz(s.group_name)}${ort}`;
      k.append(t);
      for (const seite of ['a', 'b']) {
        const z = document.createElement('div');
        z.className = 'ko-zeile';
        const n = document.createElement('div');
        n.className = (seite === 'a' ? s.spieler_a : s.spieler_b) ? 'name' : 'name offen';
        n.textContent = koSeite(s, seite);
        const l = document.createElement('strong');
        l.textContent = s.legs_a === null || s.legs_a === undefined ? '' : String(seite === 'a' ? s.legs_a : s.legs_b);
        if (s.legs_a !== null && s.legs_a !== undefined && (seite === 'a') === (s.legs_a > s.legs_b)) z.classList.add('sieger');
        z.append(n, l);
        k.append(z);
      }
      return k;
    };
    const spalten = document.createElement('div');
    spalten.className = 'ko-spalten';
    for (const r of runden) {
      if (r.spiele.length === 0) continue;
      const sp = document.createElement('div');
      sp.className = 'ko-spalte';
      sp.append(Object.assign(document.createElement('h4'), { textContent: r.titel }), ...r.spiele.map(box));
      spalten.append(sp);
    }
    rechts.append(spalten);
    for (const p of platzierung) {
      if (p.spiele.length === 0) continue;
      const reihe = document.createElement('div');
      reihe.className = 'ko-reihe';
      reihe.append(...p.spiele.map(box));
      rechts.append(Object.assign(document.createElement('h4'), { textContent: p.titel }), reihe);
    }
  }
  if (breit) raster.classList.add('breit');
  raster.append(...(breit ? [rechts] : [links, rechts]));
  return raster;
}

// Weg ins Finale: links die Vorrundengruppen, rechts die Finalgruppen mit den Plätzen.
function finaleAnsicht() {
  const u = finaleUebersicht(spiele, bull);
  const raster = document.createElement('div');
  raster.className = 'finale-leinwand';

  const links = document.createElement('section');
  const hl = document.createElement('h3');
  hl.textContent = u.vorrundeFertig ? 'Vorrunde' : 'Vorrunde (Zwischenstand)';
  links.append(hl);
  for (const g of u.gruppen) {
    const titel = document.createElement('h4');
    titel.textContent = g.gruppe;
    titel.style.color = gruppenFarbe(g.gruppe) ?? '';
    links.append(titel, faerbeKopf(tabelle(['Platz', 'Spieler'],
      g.tabelle.map((e) => [g.hatErgebnis ? String(e.rang) : '–', e.id])), gruppenFarbe(g.gruppe)));
    if (bullFuer(bull, g.gruppe)) links.append(absatz(AUSBULLEN_VERMERK, 'hinweis'));
  }

  const rechts = document.createElement('section');
  const hr = document.createElement('h3');
  hr.textContent = u.finaleAusgelost ? 'Finale' : (u.vorrundeFertig ? 'Finale (noch nicht ausgelost)' : 'Finale (vorläufig)');
  rechts.append(hr);
  if (u.finalgruppen.length === 0) {
    rechts.append(absatz('Die Finalgruppen stehen fest, sobald jede Gruppe Ergebnisse hat.', 'hinweis'));
  }
  for (const f of u.finalgruppen) {
    const titel = document.createElement('h4');
    titel.textContent = f.spieler.length > 1 ? `${f.name}: ${f.plaetze}` : `${f.name.replace('Finale ', '')}: ${f.plaetze}`;
    titel.style.color = gruppenFarbe('Finale');
    rechts.append(titel);
    if (f.spieler.length === 1) {
      rechts.append(absatz(`${f.spieler[0]} (kein Finalspiel nötig)`));
    } else if (f.spiele.length > 0) {
      // Alle Finalpaarungen mit Ergebnis, darunter der Stand der Finalgruppe.
      rechts.append(tabelle(['Runde', 'Paarung', 'Ergebnis'], f.spiele.map((s) => [
        String(s.slot ?? s.runde ?? ''),
        `${s.spieler_a} – ${s.spieler_b}`,
        s.legs_a === null || s.legs_a === undefined ? '–' : `${s.legs_a}:${s.legs_b}${s.bestaetigt_von ? '' : ' (unbest.)'}`,
      ])));
      if (f.tabelle && f.hatErgebnis) {
        rechts.append(absatz(`Stand: ${f.tabelle
          .map((e) => `${f.start + e.rang - 1}. ${e.id} (${e.legsGewonnen}:${e.legsVerloren})`).join(' · ')}`, 'hinweis'));
      }
      if (bullFuer(bull, f.name)) rechts.append(absatz(AUSBULLEN_VERMERK, 'hinweis'));
    } else {
      rechts.append(absatz(f.spieler.join(' – ')));
    }
  }
  raster.append(links, rechts);
  return raster;
}

// Finale mit Finalgruppen (seit 1.5.0): je Finalgruppe eine Karte mit Stand und Paarungen, ohne Vorrunde daneben.
function finalgruppenAnsicht() {
  const u = finaleUebersicht(spiele, bull);
  const hülle = document.createElement('div');
  if (u.finalgruppen.length === 0) {
    hülle.append(absatz('Die Finalgruppen stehen fest, sobald jede Gruppe Ergebnisse hat.', 'gross'));
    return hülle;
  }
  if (!u.finaleAusgelost) {
    hülle.append(absatz(u.vorrundeFertig
      ? 'Das Finale wird gleich ausgelost. So sind die Finalgruppen besetzt:'
      : 'Die Vorrunde läuft noch. So wären die Finalgruppen im Moment besetzt:', 'hinweis'));
  }
  const raster = document.createElement('div');
  raster.className = `finalgruppen ${u.finalgruppen.length > 4 ? 'viele' : u.finalgruppen.some((f) => f.spieler.length > 3) ? 'hoch' : ''}`;
  for (const f of u.finalgruppen) {
    const karte = document.createElement('section');
    karte.className = 'finalgruppe';
    const titel = document.createElement('h3');
    titel.textContent = `${f.name} · ${f.plaetze}`; // Name wie oben im Board-Streifen
    titel.style.color = gruppenFarbe('Finale');
    karte.append(titel);
    const stand = f.tabelle && f.hatErgebnis
      ? f.tabelle.map((e) => [String(f.start + e.rang - 1), e.id, `${e.legsGewonnen}:${e.legsVerloren}`])
      : f.spieler.map((id) => [f.spieler.length === 1 ? String(f.start) : '–', id, '']);
    karte.append(tabelle(['Platz', 'Spieler', 'Legs'], stand));
    if (f.spieler.length === 1) karte.append(absatz('kein Finalspiel nötig', 'hinweis'));
    if (bullFuer(bull, f.name)) karte.append(absatz(AUSBULLEN_VERMERK, 'hinweis'));
    for (const s of f.spiele) {
      const fertig = s.legs_a !== null && s.legs_a !== undefined;
      const zeile = document.createElement('div');
      zeile.className = 'finalspiel';
      if (!fertig && s.zugeordnet_am && s.board) zeile.classList.add('am-board');
      const wer = document.createElement('span');
      wer.className = 'paarung';
      wer.textContent = paarung(s);
      const erg = document.createElement('strong');
      erg.textContent = fertig ? `${s.legs_a}:${s.legs_b}${s.bestaetigt_von ? '' : ' (unbest.)'}`
        : s.zugeordnet_am && s.board ? `Board ${s.board}` : 'wartet';
      if (!fertig && !s.zugeordnet_am) erg.className = 'wartet';
      zeile.append(wer, erg);
      karte.append(zeile);
    }
    raster.append(karte);
  }
  hülle.append(raster);
  return hülle;
}

// Auf dem Beamer scrollt niemand (seit 1.5.0): Passt eine Seite nicht ins Bild, wird ihr Inhalt verkleinert.
const KLEINSTE_STUFE = 0.6;
function passeInsBild() {
  const el = $('bildschirm');
  el.style.zoom = '1';
  for (let stufe = 1; stufe > KLEINSTE_STUFE && document.documentElement.scrollHeight > window.innerHeight + 2;) {
    stufe = Math.round((stufe - 0.05) * 100) / 100;
    el.style.zoom = String(stufe);
  }
}
window.addEventListener('resize', () => { if (folien.length > 0) passeInsBild(); });

function zeigeFolie() {
  zeichneFolie();
  passeInsBild();
  // Profilbilder kommen erst nach dem Zeichnen dazu und machen Zeilen höher.
  requestAnimationFrame(() => requestAnimationFrame(passeInsBild));
}

function zeichneFolie() {
  if (!abendDaten) return;
  if (folien.length === 0) {
    zeichneStreifen(null);
    $('folie-titel').textContent = '';
    $('fortschritt').textContent = '';
    $('bildschirm').replaceChildren();
    return;
  }
  index = Math.min(index, folien.length - 1);
  const folie = folien[index];
  zeichneStreifen(folie);
  $('folie-titel').textContent = folie.titel;
  $('folie-titel').style.color = folie.typ === 'gruppe' ? (gruppenFarbe(folie.daten?.gruppe) ?? '') : '';
  $('fortschritt').textContent = folien.length > 1 ? `Seite ${index + 1} von ${folien.length}` : '';

  if (folie.typ === 'gesamt') {
    $('bildschirm').replaceChildren(gesamtAnsicht(folie.seite));
  } else if (folie.typ === 'ergebnisse') {
    $('bildschirm').replaceChildren(ergebnisseAnsicht(folie.daten));
  } else if (folie.typ === 'spielplan') {
    $('bildschirm').replaceChildren(spielplanAnsicht());
  } else if (folie.typ === 'finale') {
    $('bildschirm').replaceChildren(finaleAnsicht());
  } else if (folie.typ === 'finalgruppen') {
    $('bildschirm').replaceChildren(finalgruppenAnsicht());
  } else if (folie.typ === 'hinweis') {
    $('bildschirm').replaceChildren(absatz(folie.text, 'gross'));
  } else if (folie.typ === 'ko') {
    $('bildschirm').replaceChildren(koAnsicht(folie.breit));
  } else if (folie.typ === 'gruppe') {
    $('bildschirm').replaceChildren(gruppenTabelle(folie.daten));
  } else if (folie.typ === 'alle') {
    const raster = document.createElement('div');
    raster.className = 'gruppen-alle';
    for (const g of gruppen) {
      const block = document.createElement('section');
      const h = document.createElement('h3');
      h.textContent = g.gruppe;
      h.style.color = gruppenFarbe(g.gruppe) ?? '';
      block.append(h, gruppenTabelle(g));
      raster.append(block);
    }
    $('bildschirm').replaceChildren(raster);
  } else {
    const platz = abendPlaetze(spiele, bull);
    const zeilen = platz.zeilen.slice((folie.seite ?? 0) * PRO_SEITE, ((folie.seite ?? 0) + 1) * PRO_SEITE).map((z) => [
      String(z.rang), z.id, String(z.legsGewonnen), String(z.legsVerloren),
    ]);
    const hülle = document.createElement('div');
    hülle.className = 'rangliste-leinwand liste-leinwand';
    hülle.append(zeilen.length > 0
      ? tabelle(['Platz', 'Spieler', 'Legs gew.', 'Legs verl.'], zeilen)
      : Object.assign(document.createElement('p'), { textContent: 'Noch keine bestätigten Ergebnisse.' }));
    if (zeilen.length > 0 && !platz.endgueltig) {
      hülle.append(absatz(platz.art === 'legs'
        ? 'Vorläufig nach gewonnenen Legs. Die Plätze entscheidet das Finale.'
        : 'Vorläufig, noch nicht alle Spiele bestätigt.', 'hinweis'));
    }
    $('bildschirm').replaceChildren(hülle);
  }
}

function weiterschalten() {
  if (folien.length < 2) return;
  index = (index + 1) % folien.length;
  zeigeFolie();
}

function starteWechsel() {
  stoppeWechsel();
  wechselTimer = setInterval(weiterschalten, einstellung.sek * 1000);
}

function stoppeWechsel() {
  if (wechselTimer) clearInterval(wechselTimer);
  wechselTimer = null;
}

async function laden() {
  const { data, error } = await supabase.rpc('leinwand_daten');
  if (error) throw error;

  if (!data && (abschluss || (abendDaten && spiele.length > 0))) {
    // Abend vorbei: letzte Ansicht behalten, Gesamtrangliste dazu. Bleibt bis die Seite schließt.
    if (!abschluss) {
      abschluss = { gesamt: null, fehler: null };
      $('kopf').textContent = `${$('kopf').textContent} · Abend beendet`;
      $('hinweis').textContent = '';
      index = 0;
      baueFolien();
      zeigeFolie();
      starteWechsel();
    }
    if (!abschluss.gesamt) {
      try {
        abschluss.gesamt = await ladeGesamt();
        abschluss.fehler = null;
      } catch (e) {
        abschluss.fehler = e.message;
      }
      // Seitenzahl der Gesamtrangliste steht erst jetzt fest.
      baueFolien();
      if (folien[index]?.typ === 'gesamt') zeigeFolie();
    }
    return;
  }

  if (!data) {
    abendDaten = null;
    spiele = [];
    gruppen = [];
    folien = [];
    stoppeWechsel();
    $('kopf').textContent = 'Spielstand';
    $('folie-titel').textContent = '';
    $('fortschritt').textContent = '';
    $('bildschirm').replaceChildren();
    zeichneStreifen(null);
    const { data: sitzung } = await supabase.auth.getSession();
    $('hinweis').textContent = sitzung.session
      ? 'Kein laufender Abend für die Leinwand markiert (oder der Abend ist bereits gewertet).'
      : 'Bitte in der App als Admin anmelden und die Leinwand von dort öffnen.';
    return;
  }

  abschluss = null;
  abendDaten = data.abend;
  // Die Funktion liefert Aliase statt Kennungen, daher ist der Alias die Spielerkennung hier.
  spiele = data.spiele.map((m) => ({
    id: m.id,
    group_name: m.group_name,
    runde: m.runde,
    slot: m.slot,
    board: m.board ?? null,
    board_plan: m.board_plan ?? m.board ?? null,
    reihe: m.reihe ?? null,
    zugeordnet_am: m.zugeordnet_am ?? null,
    gestartet_am: m.gestartet_am ?? null,
    eingetragen_am: m.eingetragen_am ?? null,
    ko_quelle_a: m.ko_quelle_a ?? null,
    ko_quelle_b: m.ko_quelle_b ?? null,
    spieler_a: m.a,
    spieler_b: m.b,
    legs_a: m.legs_a,
    legs_b: m.legs_b,
    bestaetigt_von: m.bestaetigt ? 'x' : null,
    spielmodus: m.spielmodus ?? null,
  }));
  bull = (data.ausbullen ?? []).map((b) => ({ group_name: b.group_name, spieler: b.spieler, rang: b.rang }));
  gruppen = gruppenTabellen(spiele, bull);
  $('kopf').textContent = `${abendDaten.ort ?? 'Siedlerkeller'} · ${zeitText(abendDaten.beginn_at)}`
    + ` · ${finaleAbweichend(abendDaten) || koAbweichend(abendDaten)
      ? `${abendDaten.turniermodus === 'ko' && !koAbweichend(abendDaten) ? 'Vorrunde, Viertel-, Halbfinale ' : 'Vorrunde '}${modusKurz(abendDaten).replaceAll(' / ', ' · ')}`
      : SPIELMODI[modusVon(abendDaten)].label}`
    + `${abendDaten.vorzeitig_beendet ? ' · vorzeitig beendet' : ''}`;
  $('hinweis').textContent = spiele.length === 0 ? 'Für diesen Abend sind noch keine Spiele ausgelost.' : '';

  baueFolien();
  zeigeFolie();
  if (!wechselTimer) starteWechsel();
}

function ladenSicher() {
  laden().catch((e) => {
    $('hinweis').textContent = `Fehler beim Laden: ${e.message}`;
  });
}

// Bedienung: Auswahl sofort anwenden und merken.
$('ansicht').value = einstellung.ansicht;
$('wechsel').value = String(einstellung.sek);

$('ansicht').addEventListener('change', (e) => {
  einstellung.ansicht = e.target.value;
  speichereEinstellung();
  index = 0;
  baueFolien();
  zeigeFolie();
  starteWechsel();
});

$('wechsel').addEventListener('change', (e) => {
  einstellung.sek = Number(e.target.value);
  speichereEinstellung();
  starteWechsel();
});

// Profilbilder (seit 1.3.0): einmal laden und alle 5 Minuten erneuern, nicht bei jeder Aktualisierung.
// Am Abend vor Ort erscheinen alle Namen mit Bild; die Gesamtrangliste enthält ohnehin nur Spieler mit Zustimmung.
const leinwandBilder = new Map();
const leinwandSchmuck = starteAvatarSchmuck(document.body, (name) => leinwandBilder.get(name) ?? null);
async function ladeLeinwandBilder() {
  const { data, error } = await supabase.from('profiles').select('anzeigename, avatar').not('avatar', 'is', null);
  if (error) return;
  leinwandBilder.clear();
  for (const p of data) if (p.anzeigename && p.avatar) leinwandBilder.set(p.anzeigename, p.avatar);
  leinwandSchmuck();
  requestAnimationFrame(() => requestAnimationFrame(passeInsBild));
}
ladeLeinwandBilder().catch(() => {});
setInterval(() => ladeLeinwandBilder().catch(() => {}), 5 * 60 * 1000);

ladenSicher();
setInterval(ladenSicher, AKTUALISIEREN_SEKUNDEN * 1000);
