import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config.js';
import { planEvening, planFinale, turnierModi, turnierModusMinuten, ZIELZEIT } from './src/draw.js?v=19';
import { gruppenTabelle, finaleRangGruppen } from './src/gruppen.js?v=1';
import { abendPlaetze, bullFuer, offeneGleichstaende, vorzeitigBeenden } from './src/abend.js?v=10';
import { boardStreifen, boardAnzahl, warteschlange } from './src/boards.js?v=1';
import { istKo, koBaum, koKurz, koSeite, koSpalten, quelleText, KO_SPIELER } from './src/ko.js?v=2';
import { SPIELMODI, modusVon, modusLabel, modusKurz, minutenProRunde, minutenFinale, finaleAbweichend, modusKoVon, koAbweichend, modusFuerSpiel, minutenKo, p3Abweichend, minutenP3, mehrereModi } from './src/spielmodus.js?v=6';
import { buildIcsKalender } from './src/ics.js?v=2';

import { berlinZuIso, isoZuBerlin } from './src/zeit.js?v=1';
import { APP_VERSION } from './src/version.js?v=37';
import { starteAvatarSchmuck, bildVerkleinern } from './src/avatar.js?v=2';
import { standVon, SPIEL_AUSWAHL, ABEND_AUSWAHL } from './src/stand.js?v=2';
import { fehlerText, zeitlimit } from './src/netz.js?v=1';
import { getraenkeSeiten } from './getraenke.js?v=1';
import { spielstaerkeAbschnitt } from './spielstaerke.js?v=1';
import { anzahlFaellig, spielerSeite } from './spieler.js?v=1';

const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

// Muss zur Datenbank-Regel profiles_anzeigename_check passen.
const ALIAS_REGEL = /^[\p{L}\p{N}_ .-]{2,20}$/u;

// Teilnahme-Status: Schlüssel wie in der Datenbank, Beschriftung für die Oberfläche.
const TEILNAHME = [
  ['zugesagt', 'Ich bin dabei'],
  ['nur_equipment', 'Nur Equipment'],
  ['abgesagt', 'Abgesagt'],
];

const $ = (id) => document.getElementById(id);
$('version').textContent = APP_VERSION;

let userId = null;
let adminModus = false;
let gewaehlterAbend = null;
let abgesagteZeigen = false; // Admin: abgesagte Abende standardmäßig ausgeblendet (seit 1.2.1)
let equipmentOffenFuer = null; // { id, schalter }: schalter=true bei "Nur Equipment", false bei "Mitbringen angeben"

const EQUIPMENT_ARTEN = [['board', 'Board'], ['surround', 'Surround'], ['beleuchtung', 'Beleuchtung'], ['teppich', 'Teppich']];
const EQUIPMENT_MAX = 4;

function equipmentText(items) {
  return items.map((i) => `${i.anzahl}× ${EQUIPMENT_ARTEN.find(([k]) => k === i.art)?.[1] ?? i.art}`).join(', ');
}

// Was jemand mitbringt, als Text: aus der Liste, sonst der alte Freitext.
function bringtText(t) {
  return t?.equipment_items?.length ? equipmentText(t.equipment_items) : (t?.equipment ?? '');
}

// Boards zählen nur bei zugesagten und "Nur Equipment"-Anmeldungen.
function boardsAusListe(liste) {
  return liste
    .filter((t) => ['zugesagt', 'nur_equipment'].includes(t.status))
    .reduce((summe, t) => summe + (t.equipment_items ?? [])
      .filter((i) => i.art === 'board')
      .reduce((s, i) => s + i.anzahl, 0), 0);
}

function boardsFuer(abendId, teilnahmen) {
  return boardsAusListe(teilnahmen.filter((t) => t.evening_id === abendId));
}

function zeige(abschnitt) {
  const eingeloggt = abschnitt === 'profile';
  $('login').hidden = eingeloggt;
  $('profile').hidden = !eingeloggt;
  // Termine, Profil und Schnellzugriff legt route() passend zur Adresse fest.
  // Hier nur ausblenden, damit beim Laden nichts kurz aufblitzt.
  $('abende').hidden = true;
  $('profil').hidden = true;
  $('logout').hidden = !eingeloggt;
  $('start-nav').hidden = true;
}

// Statusmeldungen erscheinen in der Terminliste und auf der Plan-/Verwaltungsseite.
// Vorher stand die Meldung nur in der Terminliste und war in der Verwaltung unsichtbar.
// Seit 1.4.7 übersteht sie das Neuzeichnen: Vorher löschte die nächste Änderung eines Mitspielers
// eine Fehlermeldung, bevor man sie lesen konnte.
const MELDUNG_MINDESTENS_MS = 8000;
let meldungSeit = 0;
let meldungAdresse = '';
function raeumeMeldungAuf() {
  if (meldungAdresse === window.location.hash && Date.now() - meldungSeit < MELDUNG_MINDESTENS_MS) return;
  $('plan-status').textContent = '';
}
const statusZeile = {
  set textContent(text) {
    meldungSeit = Date.now();
    meldungAdresse = window.location.hash;
    $('abend-status').textContent = text;
    const plan = $('plan-status');
    if (plan) plan.textContent = text;
  },
};

function fehler(text) {
  $('fehler').textContent = text;
  $('fehler').hidden = !text;
}

function zeitText(iso) {
  return new Date(iso).toLocaleString('de-DE', {
    weekday: 'short', day: '2-digit', month: '2-digit',
    hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin',
  });
}

async function ladeProfil(id) {
  const { data, error } = await supabase
    .from('profiles')
    .select('anzeigename, rangliste_optin')
    .eq('id', id)
    .single();
  if (error) throw error;
  return data;
}

async function istAdmin() {
  const { data, error } = await supabase.rpc('is_admin');
  if (error) throw error;
  return data === true;
}

// Zustimmung zur Rangliste (Entscheidung 01.12.2026): setzt nur der Spieler selbst, nie der Admin für alle.
let meinOptin = false;
let meinAlias = null;

// Profilbilder aller Spieler (Name -> Data-URL). Namen sind eindeutig.
const avatarNachName = new Map();
let meinAvatar = null;
let avatarSchmuckNeu = () => {};
let avatarNeu = null; // ausgewähltes, noch nicht gespeichertes Bild

async function ladeAvatare() {
  const { data, error } = await supabase.from('profiles').select('id, anzeigename, avatar').not('avatar', 'is', null);
  if (error) return; // Bilder sind Beiwerk: Fehler nicht anzeigen
  avatarNachName.clear();
  for (const p of data) if (p.anzeigename && p.avatar) avatarNachName.set(p.anzeigename, p.avatar);
  meinAvatar = data.find((p) => p.id === userId)?.avatar ?? null;
  zeigeMeinAvatar();
  avatarSchmuckNeu();
}

function zeigeMeinAvatar() {
  const bild = avatarNeu ?? meinAvatar;
  $('gruss-avatar').hidden = !meinAvatar;
  if (meinAvatar) $('gruss-avatar').src = meinAvatar;
  $('avatar-vorschau').hidden = !bild;
  if (bild) $('avatar-vorschau').src = bild;
  $('avatar-leer').hidden = Boolean(bild);
  $('avatar-entfernen').hidden = !meinAvatar || Boolean(avatarNeu);
  $('avatar-speichern').disabled = !avatarNeu;
}

function zeigeAlias(alias, optin = meinOptin) {
  meinAlias = alias ?? null;
  meinOptin = Boolean(optin);
  $('alias').value = alias ?? '';
  $('rangliste-optin').checked = meinOptin;
  $('gruss').textContent = alias ? `Hallo ${alias}` : 'Willkommen';
  $('ranglisten-hinweis').hidden = Boolean(alias) && meinOptin;
  // Hinweis auf der Startseite, solange die Zustimmung fehlt.
  $('optin-banner').hidden = meinOptin;
  // Ohne Spielernamen bleibt der Bereich offen, damit er nicht übersehen wird.
  $('profil').open = !alias;
}

// ---------- Teilnahme ----------

async function ladeAbende() {
  const signal = zeitlimit(); // ein hängendes Netz blockiert sonst die Anzeige (seit 1.4.7)
  const { data: abende, error } = await supabase
    .from('evenings')
    .select('id, datum, beginn, beginn_at, ort, boards, status, anmeldeschluss, zielzeit_min, auf_leinwand, spielmodus, spielmodus_finale, spielmodus_ko, spielmodus_p3, minuten_pro_runde, vorzeitig_beendet_am, ausgelost_am, spielbeginn_am, turniermodus')
    .in('status', adminModus ? ['offen', 'geplant', 'gewertet', 'abgesagt'] : ['offen', 'geplant', 'gewertet'])
    .order('beginn_at')
    .abortSignal(signal);
  if (error) throw error;

  const { data: teilnahmen, error: fehlerTeilnahmen } = await supabase
    .from('attendance')
    .select('evening_id, player_id, status, equipment, equipment_items, profiles(anzeigename)')
    .abortSignal(signal);
  if (fehlerTeilnahmen) throw fehlerTeilnahmen;

  const { data: spiele, error: fehlerSpiele } = await supabase
    .from('matches')
    .select('id, evening_id, group_name, runde, slot, board, board_plan, reihe, zugeordnet_am, gestartet_am, eingetragen_am, ko_quelle_a, ko_quelle_b, spieler_a, spieler_b, legs_a, legs_b, eingetragen_von, bestaetigt_von, spielmodus, a:profiles!matches_spieler_a_fkey(anzeigename), b:profiles!matches_spieler_b_fkey(anzeigename)')
    .abortSignal(signal);
  if (fehlerSpiele) throw fehlerSpiele;

  const { data: bull, error: fehlerBull } = await supabase
    .from('ausbullen')
    .select('evening_id, group_name, player_id, rang')
    .abortSignal(signal);
  if (fehlerBull) throw fehlerBull;

  return { abende, teilnahmen, spiele, bull };
}

// Ausbullen-Reihenfolge des gerade angezeigten Abends: Array<{group_name, spieler, rang}>.
let aktuellerBull = [];
// Turniermodus des gerade angezeigten Abends: 'ko' (K.-o.-Baum, seit 1.4.0) oder null (Finalgruppen).
let aktuellerTurniermodus = null;
let aktuellerAbend = null; // für die Anzeige des Modus je Spiel (seit 1.4.2)
// Eingaben „Boards am Abend“ und „Turniermodus“ je Abend merken (1.4.1). Sonst setzt jedes Neuzeichnen
// (z. B. „Modus speichern“) sie zurück und es wird versehentlich im falschen Modus ausgelost.
const auslosungsWahl = new Map();

// Setzliste für den K.-o.-Baum: größere Gruppe als „A“ (4 Spieler), die andere als „B“ (3 oder 4).
// tabellen: Array<{gruppe, tabelle}> in Gruppenreihenfolge.
function koSetzliste(tabellen) {
  const vorrunde = tabellen.filter((t) => !t.gruppe.startsWith('Finale') && !istKo(t.gruppe));
  if (vorrunde.length !== 2) throw new Error('Der K.-o.-Baum braucht genau zwei Vorrundengruppen.');
  const [g1, g2] = vorrunde.slice().sort((x, y) => y.tabelle.length - x.tabelle.length || x.gruppe.localeCompare(y.gruppe));
  return { A: g1.tabelle.map((e) => e.id), B: g2.tabelle.map((e) => e.id) };
}
// Alle Ausbullen-Einträge (Terminliste), wie aus der Datenbank: {evening_id, group_name, player_id, rang}.
let bullAlleAbende = [];

// „Dein Platz heute: x von n“, sobald alle Spiele des Abends bestätigt sind; sonst null.
function platzBox(spiele, bull) {
  const platz = abendPlaetze(spiele, bull);
  const mein = platz.endgueltig ? platz.zeilen.find((z) => z.id === userId) : null;
  if (!mein) return null;
  const box = document.createElement('section');
  box.className = 'finale-hervorgehoben';
  const h = document.createElement('h2');
  h.textContent = `Dein Platz heute: ${mein.rang} von ${platz.zeilen.length}`;
  const p = document.createElement('p');
  p.className = 'hinweis';
  p.textContent = `Legs: ${mein.legsGewonnen} gewonnen, ${mein.legsVerloren} verloren.`;
  box.append(h, p);
  return box;
}

// ---------- Spielplan und Ergebnisse ----------

// Finalspiele tragen den Gruppennamen „Finale Rang n“ oder „KO …“ (K.-o.-Baum, seit 1.4.0). Alles andere ist Gruppenphase.
const istFinale = (s) => s.group_name.startsWith('Finale Rang') || istKo(s.group_name);
const gruppenphase = (spiele) => spiele.filter((s) => !istFinale(s));

// Spielername einer Seite; im K.-o.-Baum vor der Entscheidung „Sieger VF2“ usw.
const nameA = (s) => (s.spieler_a ? (s.a?.anzeigename ?? 'Unbekannt') : quelleText(s.ko_quelle_a));
const nameB = (s) => (s.spieler_b ? (s.b?.anzeigename ?? 'Unbekannt') : quelleText(s.ko_quelle_b));
const paarungText = (s) => `${nameA(s)} – ${nameB(s)}`;
// Seit 1.4.2: Paarung als zwei Namens-Elemente, der eigene Name mit Klasse „ich“ (fett, unterstrichen).
// Jeder Name steht allein in seinem <span>, so greifen die Profilbilder weiterhin.
const istMeins = (s) => Boolean(userId) && (s.spieler_a === userId || s.spieler_b === userId);
function nameSpan(name, ich) {
  const el = document.createElement('span');
  el.textContent = name;
  if (ich) el.className = 'ich';
  return el;
}
function paarungKnoten(s) {
  const f = document.createDocumentFragment();
  f.append(nameSpan(nameA(s), Boolean(userId) && s.spieler_a === userId), ' – ', nameSpan(nameB(s), Boolean(userId) && s.spieler_b === userId));
  return f;
}
const reihenfolgeVon = (s) => s.reihe ?? (s.slot * 100 + (s.board_plan ?? s.board ?? 0));
const spielTitel = (s) => (istKo(s.group_name) ? koKurz(s.group_name) : s.group_name);
const amBoard = (s) => s.legs_a === null && Boolean(s.zugeordnet_am) && s.board !== null;

// Board-Zustand einer Partie (seit 1.4.0: Boards rücken einzeln nach).
function boardText(s) {
  if (s.legs_a !== null) return s.board ? `Board ${s.board}` : '';
  if (amBoard(s)) return s.gestartet_am ? `Board ${s.board} · läuft seit ${uhrzeit(s.gestartet_am)}` : `Board ${s.board} · jetzt dran`;
  if (!s.spieler_a || !s.spieler_b) return 'Paarung steht noch nicht fest';
  return 'wartet';
}

// Ergebnis eintragen (seit 1.4.2): erst „Wer hat gewonnen?“, dann 2:0 oder 2:1, dann ein Satz zum Prüfen.
// Vorher gab es vier Knöpfe 2:0/2:1/1:2/0:2, bei denen man wissen musste, wer „vorn“ steht.
// Die halb fertige Auswahl liegt hier, damit sie ein Neuzeichnen (Live-Aktualisierung) übersteht.
const ergebnisAuswahl = new Map(); // spielId -> { sieger: 'a' | 'b', verliererLegs: 0 | 1 | null }
const abschnittOffen = new Map(); // auf-/zugeklappte Abschnitte der Ergebnisliste, übersteht das Neuzeichnen

function ergebnisSatz(s, la = s.legs_a, lb = s.legs_b) {
  if (la === null || lb === null) return '';
  return la > lb
    ? `${nameA(s)} gewinnt ${la}:${lb} gegen ${nameB(s)}`
    : `${nameB(s)} gewinnt ${lb}:${la} gegen ${nameA(s)}`;
}

function siegerEingabe(spiel, speichern, { kompakt = false } = {}) {
  const bereich = document.createElement('div');
  bereich.className = kompakt ? 'sieger-eingabe kompakt' : 'sieger-eingabe';
  const wahl = ergebnisAuswahl.get(spiel.id) ?? { sieger: null, verliererLegs: null };
  const setze = (w) => {
    if (w) ergebnisAuswahl.set(spiel.id, w);
    else ergebnisAuswahl.delete(spiel.id);
    bereich.replaceWith(siegerEingabe(spiel, speichern, { kompakt }));
  };
  const knopf = (text, aktiv, klick) => {
    const k = document.createElement('button');
    k.type = 'button';
    k.textContent = text;
    if (aktiv) k.classList.add('aktiv');
    k.addEventListener('click', klick);
    return k;
  };

  const frage = document.createElement('p');
  frage.className = 'hinweis frage';
  frage.textContent = 'Wer hat gewonnen?';
  const siegerReihe = document.createElement('div');
  siegerReihe.className = 'sieger-wahl';
  for (const seite of ['a', 'b']) {
    siegerReihe.append(knopf(seite === 'a' ? nameA(spiel) : nameB(spiel), wahl.sieger === seite, () => setze({
      sieger: seite, verliererLegs: wahl.sieger === seite ? wahl.verliererLegs : null,
    })));
  }
  bereich.append(frage, siegerReihe);

  if (wahl.sieger) {
    const siegerName = wahl.sieger === 'a' ? nameA(spiel) : nameB(spiel);
    const frage2 = document.createElement('p');
    frage2.className = 'hinweis frage';
    frage2.textContent = `Wie ging es aus? (aus Sicht von ${siegerName})`;
    const legsReihe = document.createElement('div');
    legsReihe.className = 'legs-wahl';
    for (const v of [0, 1]) {
      legsReihe.append(knopf(`2:${v}`, wahl.verliererLegs === v, () => setze({ ...wahl, verliererLegs: v })));
    }
    bereich.append(frage2, legsReihe);
  }

  if (wahl.sieger && wahl.verliererLegs !== null) {
    const la = wahl.sieger === 'a' ? 2 : wahl.verliererLegs;
    const lb = wahl.sieger === 'a' ? wahl.verliererLegs : 2;
    const satz = document.createElement('p');
    satz.className = 'ergebnis-satz';
    satz.textContent = `${ergebnisSatz(spiel, la, lb)}. Stimmt das?`;
    const aktionen = document.createElement('div');
    aktionen.className = 'ergebnis-aktionen';
    const eintragen = knopf('Eintragen', false, () => {
      ergebnisAuswahl.delete(spiel.id);
      eintragen.disabled = true;
      speichern(la, lb);
    });
    eintragen.classList.add('eintragen');
    const abbrechen = knopf('Abbrechen', false, () => setze(null));
    abbrechen.classList.add('sekundaer');
    aktionen.append(eintragen, abbrechen);
    bereich.append(satz, aktionen);
  }
  return bereich;
}

// Reiter „Turnier“ (seit 1.4.2): Einzelspiele mit Eingabe und „Ergebnis zurücksetzen“ eingeklappt,
// eingetragen wird im Reiter „Spielbetrieb“. Der Auf-/Zu-Zustand übersteht das Neuzeichnen.
function eingeklappterSpielplan(spiele, boards, schluessel) {
  const d = document.createElement('details');
  d.className = 'spielplan-eingeklappt';
  d.open = abschnittOffen.get(schluessel) ?? false;
  d.addEventListener('toggle', () => abschnittOffen.set(schluessel, d.open));
  const sum = document.createElement('summary');
  sum.textContent = `Einzelne Spiele (${spiele.length}) · Ergebnis zurücksetzen`;
  d.append(sum, zeichneSpielplan(spiele, false, boards));
  return d;
}

function zeichneSpielplan(spiele, nurLesen = false, boards = null) {
  const bereich = document.createElement('div');
  bereich.className = 'spielplan';
  if (spiele.length === 0) return bereich;

  const titel = document.createElement('h3');
  titel.textContent = 'Spielplan';
  bereich.append(titel);

  const sortiert = spiele.slice().sort((x, y) => reihenfolgeVon(x) - reihenfolgeVon(y) || x.group_name.localeCompare(y.group_name));
  for (const spiel of sortiert) bereich.append(zeichneSpiel(spiel, nurLesen, boards));
  return bereich;
}

// Warum eine Partie noch wartet (Board-Streifen): offene K.-o.-Plätze oder Spieler an einem anderen Board.
function grundText(grund, spiele) {
  if (!grund) return '';
  if (grund.art === 'quelle') return `wartet auf ${grund.quellen.map(quelleText).join(' und ')}`;
  const namen = new Map();
  for (const s of spiele) {
    if (s.spieler_a) namen.set(s.spieler_a, s.a?.anzeigename ?? 'Unbekannt');
    if (s.spieler_b) namen.set(s.spieler_b, s.b?.anzeigename ?? 'Unbekannt');
  }
  return `wartet auf ${grund.spieler.map((id) => namen.get(id) ?? 'Unbekannt').join(' und ')}`;
}

// Verwaltung und Ergebnisse (seit 1.4.0): je Board die laufende Partie und die voraussichtlich nächste,
// darunter die Warteschlange mit „Vorziehen“ und „Zurückstellen“.
function zeichneBoardUebersicht(spiele) {
  const block = document.createElement('section');
  block.className = 'verwaltung-block boards-jetzt';
  if (!spiele.some((s) => s.legs_a === null)) return null;
  const boards = boardAnzahl(spiele);
  const titel = document.createElement('h3');
  titel.textContent = 'An den Boards';
  block.append(titel);
  for (const z of boardStreifen(spiele, { boards })) {
    const zeile = document.createElement('div');
    zeile.className = `board-zeile ${z.zustand}`;
    const kopf = document.createElement('p');
    kopf.className = 'hinweis';
    kopf.textContent = z.zustand === 'laeuft' ? `Board ${z.board} · läuft seit ${uhrzeit(z.seit)}`
      : z.zustand === 'dran' ? `Board ${z.board} · dran seit ${uhrzeit(z.seit)}, Start noch nicht getippt`
        : `Board ${z.board} · frei`;
    zeile.append(kopf);
    if (z.spiel) {
      const p = document.createElement('p');
      p.className = 'paarung';
      p.append(paarungKnoten(z.spiel));
      zeile.append(p);
      if (z.zustand === 'dran') zeile.append(spielLaeuftKnopf(z.spiel), boardAktionen(z.spiel, boards));
    }
    if (z.danach) {
      const d = document.createElement('p');
      d.className = 'hinweis';
      d.textContent = `${z.spiel ? 'Danach' : 'Als Nächstes'}: ${paarungText(z.danach)}${z.grund ? ` (${grundText(z.grund, spiele)})` : ''}`;
      zeile.append(d);
    }
    block.append(zeile);
  }
  const wartend = warteschlange(spiele);
  if (wartend.length > 0) {
    const details = document.createElement('details');
    details.className = 'warteschlange';
    const sum = document.createElement('summary');
    sum.textContent = `Warteschlange (${wartend.length}) · Vorziehen und Zurückstellen`;
    details.append(sum);
    for (const w of wartend) {
      const z = document.createElement('div');
      z.className = 'warte-zeile';
      const info = document.createElement('p');
      info.className = 'paarung';
      info.append(paarungKnoten(w));
      const art = document.createElement('p');
      art.className = 'hinweis';
      art.textContent = spielTitel(w);
      z.append(art, info, boardAktionen(w, boards));
      details.append(z);
    }
    block.append(details);
  }
  return block;
}

// Nach einer gespeicherten Aktion die geöffnete Seite neu laden (seit 1.4.7). Gespeichert ist gespeichert,
// auch wenn das Neuladen scheitert; das holt nachsehen() nach.
async function nachSpeichern(text) {
  try {
    await route();
    statusZeile.textContent = text;
  } catch {
    statusZeile.textContent = `${text} Die Anzeige wird gleich aktualisiert.`;
  }
}

// Startknopf (seit 1.4.0, Text seit 1.4.2 „Spiel an Board X starten“): einer der beiden Spieler
// oder ein Admin, keine Bestätigung. Die Board-Nummer kommt bei jedem Neuzeichnen frisch aus dem Spiel.
function spielLaeuftKnopf(spiel) {
  const knopf = document.createElement('button');
  knopf.type = 'button';
  knopf.className = 'spiel-laeuft';
  knopf.textContent = `Spiel an Board ${spiel.board} starten`;
  knopf.title = 'Am Board angekommen? Erst hier tippen, dann die Zähl-App starten.';
  knopf.addEventListener('click', async () => {
    const text = knopf.textContent;
    knopf.disabled = true;
    knopf.textContent = 'Wird gestartet …';
    const { error } = await supabase.rpc('spiel_laeuft', { p_match: spiel.id }).abortSignal(zeitlimit());
    if (error) {
      statusZeile.textContent = `Nicht gestartet: ${fehlerText(error)}`;
      knopf.disabled = false;
      knopf.textContent = text;
      return;
    }
    await nachSpeichern('Spiel läuft. Viel Erfolg!');
  });
  return knopf;
}

// Admin: wartende Partie auf ein Board vorziehen oder zurückstellen (Notlösung, seit 1.4.0).
function boardAktionen(spiel, boards) {
  const zeile = document.createElement('div');
  zeile.className = 'board-aktionen';
  if (spiel.legs_a !== null || spiel.gestartet_am || !spiel.spieler_a || !spiel.spieler_b) return zeile;
  const auswahl = document.createElement('select');
  auswahl.setAttribute('aria-label', 'Board');
  for (let b = 1; b <= Math.max(1, boards); b++) auswahl.append(new Option(`Board ${b}`, String(b)));
  if (spiel.board) auswahl.value = String(spiel.board);
  const vor = document.createElement('button');
  vor.type = 'button';
  vor.className = 'sekundaer';
  vor.textContent = 'Vorziehen';
  vor.addEventListener('click', async () => {
    const { error } = await supabase.rpc('partie_vorziehen', { p_match: spiel.id, p_board: Number(auswahl.value) });
    if (error) {
      statusZeile.textContent = `Vorziehen nicht möglich: ${error.message}`;
      return;
    }
    await route();
    statusZeile.textContent = `${paarungText(spiel)} ist jetzt an Board ${auswahl.value} dran.`;
  });
  const zurueck = document.createElement('button');
  zurueck.type = 'button';
  zurueck.className = 'sekundaer';
  zurueck.textContent = 'Zurückstellen';
  zurueck.addEventListener('click', async () => {
    const { error } = await supabase.rpc('partie_zurueckstellen', { p_match: spiel.id });
    if (error) {
      statusZeile.textContent = `Zurückstellen nicht möglich: ${error.message}`;
      return;
    }
    await route();
    statusZeile.textContent = `${paarungText(spiel)} zurückgestellt.`;
  });
  zeile.append(auswahl, vor, zurueck);
  return zeile;
}

// Seit 1.4.2: In der Spieleransicht sieht auch der Admin nur Spieler-Knöpfe. Admin-Aktionen gibt es in der Verwaltung.
let spielerAnsicht = false;

function zeichneSpiel(spiel, nurLesen = false, boards = null) {
  const alsAdmin = adminModus && !spielerAnsicht;
  const beteiligt = userId === spiel.spieler_a || userId === spiel.spieler_b;
  const steht = Boolean(spiel.spieler_a && spiel.spieler_b);
  const darfEintragen = !nurLesen && steht && (beteiligt || alsAdmin);
  const bestaetigt = Boolean(spiel.bestaetigt_von);

  const karte = document.createElement('div');
  karte.className = 'spiel';
  if (amBoard(spiel)) karte.classList.add('am-board');
  if (beteiligt) karte.classList.add('meins');

  const kopf = document.createElement('p');
  kopf.className = 'hinweis';
  const ort = boardText(spiel);
  const modusText = aktuellerAbend && mehrereModi(aktuellerAbend) ? ` · ${SPIELMODI[modusFuerSpiel(aktuellerAbend, spiel)].kurz}` : '';
  kopf.textContent = istKo(spiel.group_name)
    ? `${koKurz(spiel.group_name)}${ort ? ` · ${ort}` : ''}${modusText}`
    : `Runde ${spiel.runde} · ${spiel.group_name}${ort ? ` · ${ort}` : ''}${modusText}`;
  karte.append(kopf);

  const paarung = document.createElement('p');
  paarung.className = 'paarung';
  paarung.append(paarungKnoten(spiel));
  karte.append(paarung);

  const stand = document.createElement('p');
  stand.className = 'hinweis';
  if (!steht) {
    stand.textContent = 'Die Paarung steht fest, sobald die Spiele davor bestätigt sind.';
  } else if (spiel.legs_a === null) {
    stand.textContent = 'Noch kein Ergebnis';
  } else if (bestaetigt) {
    stand.textContent = `Bestätigt: ${ergebnisSatz(spiel)}`;
  } else {
    const wer = spiel.eingetragen_von === userId ? 'Von dir eingetragen' : 'Eingetragen';
    stand.textContent = `${wer}: ${ergebnisSatz(spiel)} · wartet auf Bestätigung`;
  }
  karte.append(stand);

  // Der Startknopf steht nicht in der Karte (1.4.1): Spieler haben ihn im Kasten „Du bist dran“,
  // Admins im Block „An den Boards“. Sonst erscheint er doppelt.

  // Der Gegner eines eingetragenen, unbestätigten Ergebnisses bestätigt per Knopf.
  // Ein abweichendes Ergebnis meldet er nur bewusst über den ausklappbaren Bereich.
  const wartetAufMich = darfEintragen && spiel.legs_a !== null && !bestaetigt && spiel.eingetragen_von !== userId;

  const reihe = siegerEingabe(spiel, (la, lb) => {
    // Ein bestätigtes Ergebnis zu ändern ist nur dem Admin erlaubt und braucht eine Rückfrage.
    if (bestaetigt && (spiel.legs_a !== la || spiel.legs_b !== lb)
      && !confirm(`Das bestätigte Ergebnis „${ergebnisSatz(spiel)}“ wirklich ändern in „${ergebnisSatz(spiel, la, lb)}“?`)) {
      route().catch(() => {});
      return;
    }
    ergebnisSetzen(spiel.id, la, lb);
  });
  // Aufgeklappt lassen, solange dort eine Auswahl läuft (übersteht das Neuzeichnen).
  const ausklappen = (titel) => {
    const d = document.createElement('details');
    d.className = 'hinweis';
    d.dataset.spielId = spiel.id;
    d.open = ergebnisAuswahl.has(spiel.id);
    const summe = document.createElement('summary');
    summe.textContent = titel;
    d.append(summe, reihe);
    return d;
  };

  if (wartetAufMich) {
    const bestaetigen = document.createElement('button');
    bestaetigen.type = 'button';
    bestaetigen.textContent = 'Stimmt – bestätigen';
    bestaetigen.addEventListener('click', () => ergebnisBestaetigen(spiel.id, bestaetigen));
    karte.append(bestaetigen, ausklappen('Anderes Ergebnis melden'));
  } else if (darfEintragen && bestaetigt && alsAdmin) {
    karte.append(ausklappen('Ergebnis ändern (Admin)'));
  } else if (darfEintragen && !bestaetigt) {
    karte.append(reihe);
  }

  if (alsAdmin && !nurLesen && spiel.legs_a === null && boards) karte.append(boardAktionen(spiel, boards));

  if (alsAdmin && !nurLesen && spiel.legs_a !== null) {
    const loeschen = document.createElement('button');
    loeschen.type = 'button';
    loeschen.className = 'sekundaer';
    loeschen.textContent = 'Ergebnis zurücksetzen';
    loeschen.addEventListener('click', () => ergebnisZuruecksetzen(spiel));
    karte.append(loeschen);
  }
  return karte;
}

async function ergebnisZuruecksetzen(spiel) {
  const frage = spiel.bestaetigt_von
    ? `Das bestätigte Ergebnis ${spiel.legs_a}:${spiel.legs_b} löschen? Das Spiel wird wieder offen.`
    : `Das eingetragene Ergebnis ${spiel.legs_a}:${spiel.legs_b} löschen?`;
  if (!confirm(frage)) return;

  const { error } = await supabase
    .from('matches')
    .update({ legs_a: null, legs_b: null, eingetragen_von: null, bestaetigt_von: null })
    .eq('id', spiel.id);
  if (error) {
    statusZeile.textContent = `Zurücksetzen fehlgeschlagen: ${error.message}`;
    return;
  }
  await nachSpeichern('Ergebnis zurückgesetzt.');
}

async function ergebnisSetzen(matchId, legsA, legsB) {
  statusZeile.textContent = '';
  const { error } = await supabase.rpc('set_match_result', {
    p_match: matchId, p_legs_a: legsA, p_legs_b: legsB,
  }).abortSignal(zeitlimit());
  if (error) {
    const text = `Ergebnis nicht gespeichert: ${fehlerText(error)}`;
    // Neu zeichnen, damit die Eingabe wieder bereitsteht.
    await route().catch(() => {});
    statusZeile.textContent = text;
    return;
  }
  await nachSpeichern('Ergebnis gespeichert, der Gegner muss es bestätigen.');
}

async function ergebnisBestaetigen(matchId, knopf) {
  statusZeile.textContent = '';
  const text = knopf.textContent;
  knopf.disabled = true;
  knopf.textContent = 'Wird bestätigt …';
  const { error } = await supabase.rpc('confirm_match_result', { p_match: matchId }).abortSignal(zeitlimit());
  if (error) {
    statusZeile.textContent = `Bestätigung fehlgeschlagen: ${fehlerText(error)}`;
    knopf.disabled = false;
    knopf.textContent = text;
    return;
  }
  // Bis 1.4.6 wurde hier die Terminliste statt des Spielplans neu geladen: Der Knopf blieb stehen.
  await nachSpeichern('Ergebnis bestätigt.');
}

// Gespielte oder abgesagte Abende kann jeder aus seiner Liste entfernen. Nur Anzeige, nur dieses Gerät:
// Ergebnisse und Ranglisten bleiben erhalten.
const AUSGEBLENDET_SCHLUESSEL = 'siedler180-ausgeblendet';
function ausgeblendeteAbende() {
  try {
    return new Set(JSON.parse(localStorage.getItem(AUSGEBLENDET_SCHLUESSEL) ?? '[]'));
  } catch {
    return new Set();
  }
}
function speichereAusgeblendete(ids) {
  try {
    localStorage.setItem(AUSGEBLENDET_SCHLUESSEL, JSON.stringify([...ids]));
  } catch {
    // Ohne Speicher (z. B. privates Fenster) bleibt der Abend eben sichtbar.
  }
}
function entfernenKnopf(abend) {
  const knopf = document.createElement('button');
  knopf.type = 'button';
  knopf.className = 'sekundaer';
  knopf.textContent = 'Aus meiner Liste entfernen';
  knopf.addEventListener('click', () => {
    const ids = ausgeblendeteAbende();
    ids.add(abend.id);
    speichereAusgeblendete(ids);
    zeichneAbende();
  });
  return knopf;
}

// Der eigene Status an einem Abend, als farbiges Kennzeichen.
function statusFuer(abend, teilnahmen, spiele) {
  if (abend.status === 'abgesagt') return { text: 'Abend abgesagt', klasse: 'badge-schlecht' };
  if (abend.status === 'gewertet') return { text: 'Gewertet · gespielt', klasse: 'badge-neutral' };
  const eigene = teilnahmen.find((t) => t.evening_id === abend.id && t.player_id === userId);
  if (eigene?.status === 'abgesagt') return { text: 'Du hast abgesagt', klasse: 'badge-schlecht' };
  const ausgelost = spiele.some((s) => s.evening_id === abend.id);
  const eingeplant = gruppenphase(spiele).find(
    (s) => s.evening_id === abend.id && (s.spieler_a === userId || s.spieler_b === userId),
  );
  if (ausgelost && eingeplant) return { text: `Eingeplant: ${eingeplant.group_name}`, klasse: 'badge-gut' };
  if (ausgelost) return { text: 'Ausgelost, nicht eingeplant', klasse: 'badge-neutral' };
  if (eigene?.status === 'zugesagt') return { text: 'Du bist dabei', klasse: 'badge-gut' };
  if (eigene?.status === 'nur_equipment') {
    return { text: bringtText(eigene) ? `Nur Equipment: ${bringtText(eigene)}` : 'Nur Equipment', klasse: 'badge-warn' };
  }
  return { text: 'Noch keine Antwort', klasse: 'badge-neutral' };
}

function badgeElement({ text, klasse }) {
  const b = document.createElement('p');
  b.className = `badge ${klasse}`;
  b.textContent = text;
  return b;
}

function zeichneAbend(abend, teilnahmen, spiele) {
  if (abend.status !== 'abgesagt' && spiele.some((s) => s.evening_id === abend.id)) {
    return zeichneAusgelost(abend, spiele, teilnahmen);
  }
  const eigene = teilnahmen.find((t) => t.evening_id === abend.id && t.player_id === userId);
  const zugesagt = teilnahmen.filter((t) => t.evening_id === abend.id && t.status === 'zugesagt');
  const offen = new Date(abend.anmeldeschluss) > new Date();

  const karte = document.createElement('article');
  karte.className = 'abend aktiv';

  const titel = document.createElement('h3');
  titel.textContent = zeitText(abend.beginn_at);
  karte.append(titel);

  const info = document.createElement('p');
  info.className = 'hinweis';
  info.textContent = `${abend.ort ?? 'Siedlerkeller'} · ${boardsFuer(abend.id, teilnahmen)} Boards gemeldet · Anmeldeschluss ${zeitText(abend.anmeldeschluss)}`;
  karte.append(info);

  karte.append(badgeElement(statusFuer(abend, teilnahmen, spiele)));

  if (abend.status === 'abgesagt') {
    const abgesagt = document.createElement('p');
    abgesagt.className = 'hinweis';
    abgesagt.textContent = 'Dieser Abend ist abgesagt.';
    karte.append(abgesagt);
    if (!adminModus) karte.append(entfernenKnopf(abend));
    if (adminModus) {
      const wieder = document.createElement('button');
      wieder.type = 'button';
      wieder.className = 'sekundaer';
      wieder.textContent = 'Wiederöffnen';
      wieder.addEventListener('click', () => abendWiederoeffnen(abend));
      karte.append(wieder);
      const verwaltung = document.createElement('button');
      verwaltung.type = 'button';
      verwaltung.className = 'sekundaer';
      verwaltung.textContent = 'Verwaltung';
      verwaltung.addEventListener('click', () => {
        window.location.hash = `verwaltung/${abend.id}`;
      });
      karte.append(verwaltung);
    }
    return karte;
  }

  const status = document.createElement('p');
  status.className = 'hinweis';
  status.textContent = `Zugesagt: ${zugesagt.length} · Spielmodus: ${modusLabel(abend)}`;
  karte.append(status);
  if (eigene?.status === 'abgesagt' && !adminModus) karte.append(entfernenKnopf(abend));

  if (eigene && bringtText(eigene)) {
    const bringt = document.createElement('p');
    bringt.className = 'hinweis';
    bringt.textContent = `Du bringst mit: ${bringtText(eigene)}`;
    karte.append(bringt);
  }

  const planVorhanden = spiele.some((s) => s.evening_id === abend.id);
  const hatErgebnis = spiele.some((s) => s.evening_id === abend.id && s.legs_a !== null);

  const knopfReihe = document.createElement('div');
  knopfReihe.className = 'knoepfe';
  for (const [schluessel, beschriftung] of TEILNAHME) {
    const knopf = document.createElement('button');
    knopf.type = 'button';
    knopf.textContent = beschriftung;
    // Absage bleibt auch nach dem Anmeldeschluss möglich, solange kein Ergebnis vorliegt.
    knopf.disabled = schluessel === 'abgesagt'
      ? hatErgebnis
      : !offen;
    knopf.setAttribute('aria-pressed', String(eigene?.status === schluessel));
    if (eigene?.status === schluessel) knopf.classList.add('aktiv');
    knopf.addEventListener('click', () => {
      if (schluessel === 'nur_equipment') {
        equipmentOffenFuer = { id: abend.id, schalter: true };
        zeichneAbende().catch(() => {});
        return;
      }
      // Nach dem Anmeldeschluss kann der Spieler nicht wieder zusagen, nur der Admin (Testabend 18.12.2026, 1.8.1).
      if (schluessel === 'abgesagt' && eigene?.status !== 'abgesagt' && (planVorhanden || !offen)) {
        const teile = [];
        if (!offen) teile.push('Nach dem Anmeldeschluss kannst du nicht wieder zusagen, das geht dann nur noch über den Admin.');
        if (planVorhanden) teile.push('Damit wird eine neue Auslosung nötig. Der Admin lost am Spielabend neu aus.');
        const ok = confirm(`${teile.join(' ')} Wirklich absagen?`);
        if (!ok) return;
      }
      setzeTeilnahme(abend.id, schluessel);
    });
    knopfReihe.append(knopf);
  }
  karte.append(knopfReihe);

  // Mitbringen angeben oder ändern: seit 1.4.2 auch nach dem Anmeldeschluss (Datenbankfunktion mitbringen_setzen).
  if (['zugesagt', 'nur_equipment'].includes(eigene?.status) && !['abgesagt', 'gewertet'].includes(abend.status) && !hatErgebnis) {
    const mit = document.createElement('button');
    mit.type = 'button';
    mit.className = 'sekundaer';
    mit.textContent = eigene.equipment_items?.length ? 'Mitbringen ändern' : 'Mitbringen angeben';
    mit.addEventListener('click', () => {
      equipmentOffenFuer = { id: abend.id, schalter: eigene.status === 'nur_equipment' };
      zeichneAbende().catch(() => {});
    });
    karte.append(mit);
  }

  if (equipmentOffenFuer?.id === abend.id) {
    karte.append(zeichneEquipmentMaske(abend, eigene, equipmentOffenFuer.schalter));
  }
  if (hatErgebnis) {
    const gesperrt = document.createElement('p');
    gesperrt.className = 'hinweis';
    gesperrt.textContent = 'Absage nicht mehr möglich, an diesem Abend liegen Ergebnisse vor.';
    karte.append(gesperrt);
  }

  if (!offen) {
    const zu = document.createElement('p');
    zu.className = 'hinweis';
    zu.textContent = 'Anmeldung geschlossen.';
    karte.append(zu);
  }

  if (spiele.some((s) => s.evening_id === abend.id)) {
    const plan = document.createElement('button');
    plan.type = 'button';
    plan.className = 'sekundaer';
    plan.textContent = 'Spielplan ansehen';
    plan.addEventListener('click', () => {
      window.location.hash = `plan/${abend.id}`;
    });
    karte.append(plan);
  }
  if (adminModus) {
    // Einziger Admin-Knopf der Terminkarte. Auslosen, Spielplan zurücksetzen
    // und Abend absagen stehen in der Verwaltung.
    const verwaltung = document.createElement('button');
    verwaltung.type = 'button';
    verwaltung.className = 'sekundaer';
    verwaltung.textContent = 'Verwaltung';
    verwaltung.addEventListener('click', () => {
      window.location.hash = `verwaltung/${abend.id}`;
    });
    karte.append(verwaltung);
  }
  return karte;
}

// Maske für „Nur Equipment“: der Spieler trägt ein, was er mitbringt.
function zeichneEquipmentMaske(abend, eigene, schalter) {
  const form = document.createElement('form');
  form.className = 'equipment';

  const frage = document.createElement('p');
  frage.className = 'hinweis';
  frage.textContent = schalter
    ? 'Was bringst du mit? Die Boards zählen für die Auslosung.'
    : 'Was bringst du mit? Optional, du spielst trotzdem mit. Die Boards zählen für die Auslosung.';

  let zustand = (eigene?.equipment_items ?? []).map((i) => ({ ...i }));
  if (zustand.length === 0) zustand = [{ art: 'board', anzahl: 1 }];

  const liste = document.createElement('div');
  liste.className = 'equipment-zeilen';
  const zeichneZeilen = () => {
    liste.replaceChildren(...zustand.map((eintrag, n) => {
      const reihe = document.createElement('div');
      reihe.className = 'equipment-zeile';
      const art = document.createElement('select');
      art.setAttribute('aria-label', 'Art des Equipments');
      for (const [wert, text] of EQUIPMENT_ARTEN) art.append(new Option(text, wert, false, wert === eintrag.art));
      art.addEventListener('change', () => { eintrag.art = art.value; });
      const anzahl = document.createElement('select');
      anzahl.setAttribute('aria-label', 'Anzahl');
      for (let k = 1; k <= EQUIPMENT_MAX; k++) anzahl.append(new Option(String(k), String(k), false, k === eintrag.anzahl));
      anzahl.addEventListener('change', () => { eintrag.anzahl = Number(anzahl.value); });
      const weg = document.createElement('button');
      weg.type = 'button';
      weg.className = 'sekundaer';
      weg.textContent = 'Entfernen';
      weg.addEventListener('click', () => {
        zustand.splice(n, 1);
        zeichneZeilen();
      });
      reihe.append(art, anzahl, weg);
      return reihe;
    }));
  };
  zeichneZeilen();

  const weitere = document.createElement('button');
  weitere.type = 'button';
  weitere.className = 'sekundaer';
  weitere.textContent = 'Weiteres Equipment';
  weitere.addEventListener('click', () => {
    const frei = EQUIPMENT_ARTEN.find(([k]) => !zustand.some((z) => z.art === k))?.[0] ?? 'board';
    zustand.push({ art: frei, anzahl: 1 });
    zeichneZeilen();
  });

  const speichern = document.createElement('button');
  speichern.type = 'submit';
  speichern.textContent = 'Speichern';
  const abbrechen = document.createElement('button');
  abbrechen.type = 'button';
  abbrechen.className = 'sekundaer';
  abbrechen.textContent = 'Abbrechen';
  abbrechen.addEventListener('click', () => {
    equipmentOffenFuer = null;
    zeichneAbende().catch(() => {});
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const summen = new Map();
    for (const z of zustand) summen.set(z.art, (summen.get(z.art) ?? 0) + z.anzahl);
    const items = [...summen].map(([art, anzahl]) => ({ art, anzahl }));
    if (schalter && items.length === 0) {
      statusZeile.textContent = 'Bitte wähl mindestens ein Equipment.';
      return;
    }
    // Wer schon „Nur Equipment“ ist, ändert nur das Mitbringen: geht auch nach dem Anmeldeschluss (seit 1.4.2).
    if (schalter && eigene?.status !== 'nur_equipment') {
      setzeTeilnahme(abend.id, 'nur_equipment', items);
    } else {
      speichereMitbringen(abend.id, items);
    }
  });
  form.append(frage, liste, weitere, speichern, abbrechen);
  return form;
}

// Kompakte Zeile für einen weiteren Abend; „Anzeigen“ macht ihn zur vollen Karte.
function zeichneKompakt(abend, teilnahmen, spiele) {
  const zugesagt = teilnahmen.filter((t) => t.evening_id === abend.id && t.status === 'zugesagt').length;

  const karte = document.createElement('div');
  karte.className = 'abend kompakt';

  const zeile = document.createElement('p');
  zeile.className = 'paarung';
  zeile.textContent = `${zeitText(abend.beginn_at)} · ${abend.ort ?? 'Siedlerkeller'}`;
  karte.append(zeile);

  karte.append(badgeElement(statusFuer(abend, teilnahmen, spiele)));
  const info = document.createElement('p');
  info.className = 'hinweis';
  info.textContent = `Zugesagt: ${zugesagt} · ${modusKurz(abend)}`;
  karte.append(info);

  const anzeigen = document.createElement('button');
  anzeigen.type = 'button';
  anzeigen.className = 'sekundaer';
  anzeigen.textContent = 'Anzeigen';
  anzeigen.addEventListener('click', () => {
    gewaehlterAbend = abend.id;
    zeichneAbende().catch(() => {});
  });
  karte.append(anzeigen);
  return karte;
}

async function zeichneAbende() {
  $('termin-anlegen-box').hidden = !adminModus;
  // Erst laden, dann leeren und befüllen ohne weiteres await dazwischen.
  // Sonst können zwei gleichzeitige Aufrufe die Karten doppelt anhängen.
  // Gewertete Abende stehen nicht mehr auf der Startseite, sind aber über Rangliste und Plan erreichbar.
  const { abende: alleAbende, teilnahmen, spiele, bull } = await ladeAbende();
  bullAlleAbende = bull;
  // Ein gewerteter Abend bleibt bis 18 Stunden nach Beginn sichtbar, damit jeder seinen Platz sieht.
  // Für Spieler verschwinden vergangene Abende danach ganz (Admin sieht ungewertete weiter, zum Werten).
  // Dazu kann jeder Spieler gespielte oder abgesagte Abende selbst aus seiner Liste entfernen (nur dieses Gerät).
  const grenze = Date.now() - 18 * 3600 * 1000;
  const ausgeblendet = ausgeblendeteAbende();
  const sichtbar = alleAbende.filter((a) => {
    const vorbei = new Date(a.beginn_at).getTime() <= grenze;
    if (a.status === 'gewertet' && vorbei) return false;
    if (vorbei && !adminModus) return false;
    return true;
  });
  // Admin: abgesagte Abende nur auf Wunsch (Spieler sehen sie wie bisher bis 18 Stunden nach Beginn).
  const abgesagteAdmin = adminModus ? sichtbar.filter((a) => a.status === 'abgesagt') : [];
  if (adminModus && !abgesagteZeigen) {
    for (const a of abgesagteAdmin) sichtbar.splice(sichtbar.indexOf(a), 1);
  }
  const abende = sichtbar.filter((a) => !ausgeblendet.has(a.id));
  const liste = $('abend-liste');
  // Geöffnete „Anderes Ergebnis melden“-Bereiche beim Neuzeichnen offen halten.
  const offeneBereiche = new Set(
    [...liste.querySelectorAll('details[open][data-spiel-id]')].map((d) => d.dataset.spielId),
  );
  liste.replaceChildren();
  $('abende-leer').hidden = abende.length > 0;
  const versteckt = sichtbar.filter((a) => ausgeblendet.has(a.id));
  if (versteckt.length > 0) {
    const zurueck = document.createElement('button');
    zurueck.type = 'button';
    zurueck.className = 'sekundaer';
    zurueck.textContent = `Entfernte Abende wieder anzeigen (${versteckt.length})`;
    zurueck.addEventListener('click', () => {
      speichereAusgeblendete(new Set());
      zeichneAbende();
    });
    liste.append(zurueck);
  }
  if (abgesagteAdmin.length > 0) {
    const umschalten = document.createElement('button');
    umschalten.type = 'button';
    umschalten.className = 'sekundaer';
    umschalten.textContent = abgesagteZeigen
      ? 'Abgesagte Abende ausblenden'
      : `Abgesagte Abende anzeigen (${abgesagteAdmin.length})`;
    umschalten.addEventListener('click', () => {
      abgesagteZeigen = !abgesagteZeigen;
      zeichneAbende();
    });
    liste.append(umschalten);
  }
  if (abende.length === 0) return;

  // Der gewählte Abend (standardmäßig der nächste) steht als volle Karte oben,
  // die weiteren Abende darunter als kompakte Zeilen.
  if (!abende.some((a) => a.id === gewaehlterAbend)) gewaehlterAbend = abende[0].id;
  const aktuell = abende.find((a) => a.id === gewaehlterAbend);
  liste.append(zeichneAbend(aktuell, teilnahmen, spiele));

  const weitere = abende.filter((a) => a.id !== aktuell.id);
  if (weitere.length > 0) {
    const titel = document.createElement('h3');
    titel.textContent = 'Weitere Abende';
    liste.append(titel);
    for (const abend of weitere) liste.append(zeichneKompakt(abend, teilnahmen, spiele));
  }
  for (const d of liste.querySelectorAll('details[data-spiel-id]')) {
    if (offeneBereiche.has(d.dataset.spielId)) d.open = true;
  }
}

// ---------- Ansichten: Abende und Gesamtplan ----------

// Startseite nach der Auslosung (Spieler): Gruppe, Spielplan und Absage.
function zeichneAusgelost(abend, spiele, teilnahmen) {
  const karte = document.createElement('article');
  karte.className = 'abend aktiv';

  const titel = document.createElement('h3');
  titel.textContent = zeitText(abend.beginn_at);
  karte.append(titel);

  const info = document.createElement('p');
  info.className = 'hinweis';
  info.textContent = `${abend.ort ?? 'Siedlerkeller'} · ${boardsFuer(abend.id, teilnahmen)} Boards gemeldet · ${modusLabel(abend)}`;
  karte.append(info);

  const eigene = gruppenphase(spiele).find((s) => s.evening_id === abend.id && (s.spieler_a === userId || s.spieler_b === userId));
  const eigeneTeilnahme = teilnahmen.find((t) => t.evening_id === abend.id && t.player_id === userId);
  const abgesagt = eigeneTeilnahme?.status === 'abgesagt';
  const gruppe = eigene?.group_name;

  if (abend.status === 'gewertet') karte.classList.add('gewertet');
  karte.append(badgeElement(statusFuer(abend, teilnahmen, spiele)));
  const platz = platzBox(
    spiele.filter((s) => s.evening_id === abend.id),
    bullAlleAbende.filter((b) => b.evening_id === abend.id)
      .map((b) => ({ group_name: b.group_name, spieler: b.player_id, rang: b.rang })),
  );
  if (platz) karte.append(platz);
  if ((abend.status === 'gewertet' || abgesagt) && !adminModus) karte.append(entfernenKnopf(abend));
  if (abgesagt) {
    const hinweis = document.createElement('p');
    hinweis.className = 'hinweis';
    hinweis.textContent = 'Der Admin lost am Spielabend neu aus.';
    karte.append(hinweis);
  }

  const plan = document.createElement('button');
  plan.type = 'button';
  plan.textContent = 'Dein Spielplan';
  plan.addEventListener('click', () => {
    window.location.hash = `plan/${abend.id}`;
  });
  karte.append(plan);

  if (adminModus) {
    const imPlan = new Set(spiele.filter((s) => s.evening_id === abend.id).flatMap((s) => [s.spieler_a, s.spieler_b]));
    const abgesagtImPlan = teilnahmen.filter(
      (t) => t.evening_id === abend.id && t.status === 'abgesagt' && imPlan.has(t.player_id),
    ).length;
    if (abgesagtImPlan > 0) {
      const warnung = document.createElement('p');
      warnung.className = 'hinweis';
      warnung.textContent = `Achtung: ${abgesagtImPlan} abgesagter Spieler steht noch im Spielplan. Bitte in der Verwaltung neu auslosen.`;
      karte.append(warnung);
    }
    const verwaltung = document.createElement('button');
    verwaltung.type = 'button';
    verwaltung.className = 'sekundaer';
    verwaltung.textContent = 'Verwaltung';
    verwaltung.addEventListener('click', () => {
      window.location.hash = `verwaltung/${abend.id}`;
    });
    karte.append(verwaltung);
  }

  if (!abgesagt && abend.status !== 'gewertet') {
    const hatErgebnis = spiele.some((s) => s.evening_id === abend.id && s.legs_a !== null);
    const absagen = document.createElement('button');
    absagen.type = 'button';
    absagen.className = 'sekundaer';
    absagen.textContent = 'Absagen';
    absagen.disabled = hatErgebnis;
    absagen.addEventListener('click', () => {
      const ok = confirm('Damit wird eine neue Auslosung nötig. Der Admin lost am Spielabend neu aus. Wirklich absagen?');
      if (ok) setzeTeilnahme(abend.id, 'abgesagt');
    });
    karte.append(absagen);
    if (hatErgebnis) {
      const gesperrt = document.createElement('p');
      gesperrt.className = 'hinweis';
      gesperrt.textContent = 'Absage nicht mehr möglich, an diesem Abend liegen Ergebnisse vor.';
      karte.append(gesperrt);
    }
  }
  return karte;
}

// Paarungen einer Gruppe: eigenes Spiel pro Runde, sonst „Du pausierst“.
function zeichnePaarungen(alle, gruppe, meine) {
  const elemente = [];
  const meinRunde = new Map(meine.map((s) => [s.runde, s]));
  const runden = [...new Set(alle.map((s) => s.runde))].sort((a, b) => a - b);
  for (const runde of runden) {
    const spiel = meinRunde.get(runde);
    if (spiel) {
      elemente.push(zeichneSpiel(spiel));
    } else {
      const frei = document.createElement('div');
      frei.className = 'spiel';
      const titel = document.createElement('p');
      titel.className = 'paarung';
      titel.textContent = 'Du pausierst';
      const info = document.createElement('p');
      info.className = 'hinweis';
      info.textContent = `Runde ${runde} · ${gruppe}`;
      frei.append(titel, info);
      elemente.push(frei);
    }
  }
  return elemente;
}

// K.-o.-Baum (seit 1.4.0): Spalten Viertelfinale, Halbfinale, Finale, darunter die Plätze 5–8.
function zeichneKoBaum(spiele) {
  const bereich = document.createElement('div');
  bereich.className = 'ko-baum';
  const { runden, platzierung } = koSpalten(spiele);
  const box = (s) => {
    const k = document.createElement('div');
    k.className = 'ko-spiel';
    if (s.spieler_a === userId || s.spieler_b === userId) k.classList.add('meins');
    const t = document.createElement('p');
    t.className = 'hinweis';
    t.textContent = `${koKurz(s.group_name)}${s.legs_a === null && amBoard(s) ? ` · Board ${s.board}` : ''}`;
    k.append(t);
    for (const seite of ['a', 'b']) {
      const z = document.createElement('div');
      z.className = 'ko-zeile';
      const n = document.createElement('span');
      const id = seite === 'a' ? s.spieler_a : s.spieler_b;
      n.textContent = id ? (seite === 'a' ? nameA(s) : nameB(s)) : koSeite(s, seite);
      if (!id) n.className = 'offen';
      else if (id === userId) n.className = 'ich';
      const legs = document.createElement('strong');
      legs.textContent = s.legs_a === null ? '' : String(seite === 'a' ? s.legs_a : s.legs_b);
      const sieg = s.legs_a !== null && ((seite === 'a') === (s.legs_a > s.legs_b));
      if (sieg) z.classList.add('sieger');
      z.append(n, legs);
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
    const h = document.createElement('h4');
    h.textContent = r.titel;
    sp.append(h, ...r.spiele.map(box));
    spalten.append(sp);
  }
  bereich.append(spalten);
  for (const p of platzierung) {
    if (p.spiele.length === 0) continue;
    const h = document.createElement('h4');
    h.textContent = p.titel;
    const reihe = document.createElement('div');
    reihe.className = 'ko-reihe';
    reihe.append(...p.spiele.map(box));
    bereich.append(h, reihe);
  }
  return bereich;
}

// „Du bist dran“ (seit 1.4.0): sobald eine eigene Partie einem Board zugeordnet ist.
function dranBox(spiele) {
  const mein = spiele.find((s) => amBoard(s) && (s.spieler_a === userId || s.spieler_b === userId));
  if (!mein) return null;
  const gegner = mein.spieler_a === userId ? nameB(mein) : nameA(mein);
  const box = document.createElement('section');
  box.className = 'finale-hervorgehoben dran-box';
  const h = document.createElement('h2');
  h.textContent = mein.gestartet_am ? `Du spielst: Board ${mein.board} gegen ${gegner}` : `Du bist dran: Board ${mein.board} gegen ${gegner}`;
  box.append(h);
  if (aktuellerAbend) {
    const modus = document.createElement('p');
    modus.className = 'dran-modus';
    modus.textContent = `Gespielt wird: ${SPIELMODI[modusFuerSpiel(aktuellerAbend, mein)].label}`;
    box.append(modus);
  }
  if (!mein.gestartet_am) {
    const p = document.createElement('p');
    p.className = 'hinweis';
    p.textContent = 'Am Board angekommen? Erst hier tippen, dann die Zähl-App starten.';
    box.append(p, spielLaeuftKnopf(mein));
  }
  return box;
}

// Spielplan für Spieler: eigene Paarungen in der Gruppenphase und im Finale,
// Tabellen, und andere Gruppen auf Knopfdruck.
function zeichneSpielerPlan(spiele) {
  const bereich = document.createElement('div');
  const meineGruppe = gruppenphase(spiele).filter((s) => s.spieler_a === userId || s.spieler_b === userId);
  const meineFinale = spiele.filter((s) => istFinale(s) && (s.spieler_a === userId || s.spieler_b === userId));
  const koModus = spiele.some((s) => istKo(s.group_name));
  const gruppe = meineGruppe[0]?.group_name ?? null;
  const finaleGruppe = koModus ? null : (meineFinale[0]?.group_name ?? null);

  const dran = dranBox(spiele);
  if (dran) bereich.append(dran);

  // Sind alle Spiele bestätigt, sieht jeder seinen Platz des Abends.
  const box = platzBox(spiele, aktuellerBull);
  if (box) bereich.append(box);

  if (!gruppe && !finaleGruppe && meineFinale.length === 0) {
    const leer = document.createElement('p');
    leer.className = 'hinweis';
    leer.textContent = 'Du bist an diesem Abend nicht eingeplant.';
    bereich.append(leer);
  }
  if (koModus) {
    const block = document.createElement('section');
    block.className = 'finale-hervorgehoben';
    const titel = document.createElement('h2');
    titel.textContent = 'K.-o.-Runde';
    block.append(titel);
    const meine = meineFinale.slice().sort((x, y) => reihenfolgeVon(x) - reihenfolgeVon(y));
    for (const s of meine) block.append(zeichneSpiel(s));
    block.append(zeichneKoBaum(spiele));
    bereich.append(block);
  }
  if (finaleGruppe) {
    const block = document.createElement('section');
    block.className = 'finale-hervorgehoben';
    const titel = document.createElement('h2');
    titel.textContent = `Du spielst im Finale: ${finaleGruppe}`;
    block.append(titel, ...zeichnePaarungen(spiele.filter((s) => s.group_name === finaleGruppe), finaleGruppe, meineFinale));
    block.append(zeichneTurnier(spiele, { nur: [finaleGruppe], finale: false }));
    bereich.append(block);
  }
  if (gruppe) {
    const titel = document.createElement('h3');
    titel.textContent = finaleGruppe || koModus ? 'Deine Vorrunde' : 'Deine Paarungen';
    bereich.append(titel, ...zeichnePaarungen(gruppenphase(spiele).filter((s) => s.group_name === gruppe), gruppe, meineGruppe));
    bereich.append(zeichneTurnier(spiele, { nur: [gruppe], finale: false }));
  }

  const anderes = document.createElement('div');
  anderes.hidden = true;
  anderes.append(zeichneTurnier(spiele, { ohne: [gruppe, finaleGruppe].filter(Boolean), finale: true }));

  const knopf = document.createElement('button');
  knopf.type = 'button';
  knopf.className = 'sekundaer';
  knopf.textContent = 'Andere Gruppen anzeigen';
  knopf.addEventListener('click', () => {
    anderes.hidden = !anderes.hidden;
    knopf.textContent = anderes.hidden ? 'Andere Gruppen anzeigen' : 'Andere Gruppen ausblenden';
  });
  bereich.append(knopf, anderes);
  return bereich;
}

// Spielplan-Seite. Alle sehen die Spieleransicht. Die Verwaltung (nur Admin) ist eine eigene Ebene.
// Überholen sich zwei Ladevorgänge, gewinnt der zuletzt gestartete (seit 1.4.7). Sonst konnte eine
// langsame, ältere Antwort den neueren Stand wieder überschreiben.
let planLauf = 0;
let planGezeichnet = 0;

async function zeichnePlan(abendId, ansicht = 'plan', reiter = null) {
  planLauf += 1;
  const lauf = planLauf;
  // Die frühere Seite „Ergebnisse“ ist seit 1.4.2 der Reiter „Spielbetrieb“ der Verwaltung.
  if (ansicht === 'ergebnisse' && adminModus) {
    history.replaceState(null, '', `#verwaltung/${abendId}/spielbetrieb`);
    ansicht = 'verwaltung';
    reiter = 'spielbetrieb';
  }
  const alsVerwaltung = ansicht === 'verwaltung' && adminModus;
  raeumeMeldungAuf();
  // Alles laden, bevor gezeichnet wird: kein weiteres await zwischen Leeren und Befüllen.
  const [{ abende, teilnahmen, spiele, bull }, profile] = await Promise.all([
    ladeAbende(),
    alsVerwaltung
      ? supabase.from('profiles').select('id, anzeigename').abortSignal(zeitlimit()).then(({ data }) => data ?? [])
      : [],
  ]);
  if (lauf < planGezeichnet) return;
  planGezeichnet = lauf;
  spielerAnsicht = !alsVerwaltung;
  const abend = abende.find((a) => a.id === abendId);
  aktuellerBull = bull
    .filter((b) => b.evening_id === abendId)
    .map((b) => ({ group_name: b.group_name, spieler: b.player_id, rang: b.rang }));
  aktuellerTurniermodus = abend?.turniermodus ?? null;
  aktuellerAbend = abend ?? null;
  letzterStand = standVon({
    abendId,
    abend,
    spiele: spiele.filter((s) => s.evening_id === abendId),
    bull: bull.filter((b) => b.evening_id === abendId),
  });
  const liste = $('plan-liste');
  liste.replaceChildren();

  if (!abend) {
    $('plan-titel').textContent = 'Abend nicht gefunden';
    $('plan-teilnehmer').textContent = '';
    return;
  }
  const vorsatz = alsVerwaltung ? 'Verwaltung · ' : '';
  $('plan-titel').textContent = `${vorsatz}${zeitText(abend.beginn_at)} · ${abend.ort ?? 'Siedlerkeller'} · ${modusKurz(abend)}`;

  const eigene = spiele.filter((s) => s.evening_id === abend.id);

  if (alsVerwaltung) {
    $('plan-teilnehmer').textContent = '';
    liste.append(zeichneVerwaltung(abend, eigene, teilnahmen, profile, reiter));
    return;
  }

  $('plan-teilnehmer').textContent = '';
  if (eigene.length === 0) {
    const leer = document.createElement('p');
    leer.className = 'hinweis';
    leer.textContent = 'Noch kein Spielplan ausgelost.';
    liste.append(leer);
    return;
  }
  if (adminModus) {
    const zurVerwaltung = document.createElement('button');
    zurVerwaltung.type = 'button';
    zurVerwaltung.className = 'sekundaer';
    zurVerwaltung.textContent = 'Verwaltung';
    zurVerwaltung.addEventListener('click', () => {
      window.location.hash = `verwaltung/${abend.id}`;
    });
    liste.append(zurVerwaltung);
  }
  if (getraenkeFrei) {
    const g = document.createElement('button');
    g.type = 'button';
    g.className = 'sekundaer';
    g.textContent = 'Theke';
    g.addEventListener('click', () => { window.location.hash = 'getraenke'; });
    liste.append(g);
  }
  liste.append(zeichneSpielerPlan(eigene));
}

// Verwaltung eines Abends (seit 1.4.2) mit vier Reitern statt einer langen Seite.
// Ohne Reiter in der Adresse springt sie auf den Reiter, der zum Stand des Abends passt.
const VERWALTUNG_REITER = [
  ['vorbereitung', 'Vorbereitung'],
  ['spielbetrieb', 'Spielbetrieb'],
  ['turnier', 'Turnier'],
  ['notfall', 'Notfall'],
];

function standardReiter(abend, spiele) {
  if (abend.status === 'abgesagt') return 'notfall';
  if (spiele.length === 0) return 'vorbereitung';
  if (abend.status === 'gewertet') return 'turnier';
  return 'spielbetrieb';
}

function zeichneVerwaltung(abend, eigene, teilnahmen, profile, reiter) {
  const aktiv = VERWALTUNG_REITER.some(([k]) => k === reiter) ? reiter : standardReiter(abend, eigene);
  const zugesagt = teilnahmen.filter((t) => t.evening_id === abend.id && t.status === 'zugesagt');
  const teile = adminTeile(abend, eigene, boardsFuer(abend.id, teilnahmen), zugesagt.length);
  const offen = eigene.filter((s) => !s.bestaetigt_von).length;

  const bereich = document.createElement('div');
  bereich.className = 'verwaltung';

  const leiste = document.createElement('nav');
  leiste.className = 'reiter-leiste';
  leiste.setAttribute('aria-label', 'Bereiche der Verwaltung');
  const zusatz = {
    vorbereitung: ` (${zugesagt.length})`,
    spielbetrieb: eigene.length > 0 && offen > 0 ? ` (${offen} offen)` : '',
    turnier: '',
    notfall: '',
  };
  for (const [key, label] of VERWALTUNG_REITER) {
    const k = document.createElement('button');
    k.type = 'button';
    k.textContent = label + zusatz[key];
    if (key === aktiv) {
      k.classList.add('aktiv');
      k.setAttribute('aria-current', 'page');
    }
    k.addEventListener('click', () => {
      window.location.hash = `verwaltung/${abend.id}/${key}`;
    });
    leiste.append(k);
  }
  bereich.append(leiste, teile.meldung);

  const leer = (text) => Object.assign(document.createElement('p'), { className: 'hinweis', textContent: text });
  const inhalt = document.createElement('div');
  inhalt.className = 'reiter-inhalt';

  if (aktiv === 'vorbereitung') {
    inhalt.append(zeichneTeilnehmer(abend, teilnahmen, profile, eigene.length === 0));
    if (abend.status === 'abgesagt') inhalt.append(leer('Der Abend ist abgesagt. Wiederöffnen unter „Notfall“.'));
    else inhalt.append(...teile.vorbereitung,
      leer('Abend absagen, Spielplan zurücksetzen oder Termin löschen: unter „Notfall“.'));
  } else if (aktiv === 'spielbetrieb') {
    if (eigene.length === 0) {
      inhalt.append(leer('Noch nicht ausgelost. Das geht unter „Vorbereitung“.'));
    } else {
      const boardsJetzt = zeichneBoardUebersicht(eigene);
      if (boardsJetzt) inhalt.append(boardsJetzt);
      inhalt.append(...teile.betrieb, zeichneErgebnisseite(abend, eigene));
      if (teile.betriebModus) inhalt.append(teile.betriebModus);
    }
  } else if (aktiv === 'turnier') {
    if (eigene.length === 0) {
      inhalt.append(leer('Noch nicht ausgelost. Das geht unter „Vorbereitung“.'));
    } else {
      // Mit nur einer Vorrundengruppe (3 bis 5 Spieler) gibt es kein Finale.
      const vorrunde = gruppenphase(eigene);
      const vorrundenGruppen = new Set(vorrunde.map((s) => s.group_name));
      const finaleBlock = vorrundenGruppen.size >= 2 ? zeichneFinaleVerwaltung(abend, eigene) : null;
      // Ist die Vorrunde fertig und das Finale noch nicht ausgelost, steht das Finale oben.
      const finaleSteht = finaleBlock && vorrunde.length > 0 && vorrunde.every((s) => s.bestaetigt_von)
        && !eigene.some(istFinale);
      if (finaleSteht) inhalt.append(finaleBlock, zeichneVorrundeVerwaltung(abend, eigene));
      else {
        inhalt.append(zeichneVorrundeVerwaltung(abend, eigene));
        if (finaleBlock) inhalt.append(finaleBlock);
      }
      const abschluss = document.createElement('section');
      abschluss.className = 'verwaltung-block';
      const h = document.createElement('h3');
      h.textContent = 'Abschluss';
      abschluss.append(h, ...teile.turnier);
      inhalt.append(abschluss);
    }
  } else {
    inhalt.append(leer('Diese Knöpfe ändern den Abend grundlegend. Jeder fragt vorher nach.'), ...teile.notfall);
  }
  bereich.append(inhalt);
  return bereich;
}

// Verwaltung, Teilnehmer im Überblick: Zusagen, nur Equipment, Warteliste, Absagen, ohne Antwort.
// Seit 1.4.2: vor der Auslosung Spieler hinzufügen und entfernen (nur Spieler mit Konto).
function zeichneTeilnehmer(abend, teilnahmen, profile, vorAuslosung = false) {
  const bearbeitbar = vorAuslosung && !['gewertet', 'abgesagt'].includes(abend.status);
  const eigene = teilnahmen.filter((t) => t.evening_id === abend.id);
  const reihenfolge = { zugesagt: 0, nur_equipment: 1, warteliste: 2, abgesagt: 3 };
  const statusText = { zugesagt: 'zugesagt', nur_equipment: 'nur Equipment', warteliste: 'Warteliste', abgesagt: 'abgesagt' };
  const anzahl = (st) => eigene.filter((t) => t.status === st).length;
  const geantwortet = new Set(eigene.map((t) => t.player_id));
  const ohneAntwort = profile
    .filter((p) => p.anzeigename && !geantwortet.has(p.id))
    .map((p) => p.anzeigename)
    .sort((x, y) => x.localeCompare(y, 'de'));

  const block = document.createElement('details');
  block.className = 'verwaltung-block teilnehmer';
  block.open = true;
  const summe = document.createElement('summary');
  summe.textContent = `Teilnehmer: ${anzahl('zugesagt')} zugesagt · ${anzahl('nur_equipment')} nur Equipment`
    + `${anzahl('warteliste') ? ` · ${anzahl('warteliste')} Warteliste` : ''} · ${anzahl('abgesagt')} abgesagt`
    + ` · ${ohneAntwort.length} ohne Antwort · Boards gemeldet: ${boardsFuer(abend.id, teilnahmen)}`;
  block.append(summe);

  if (eigene.length > 0) {
    const tab = document.createElement('table');
    tab.className = 'archiv-tabelle';
    const kopf = tab.createTHead().insertRow();
    for (const t of ['Spieler', 'Status', 'bringt mit']) {
      const th = document.createElement('th');
      th.textContent = t;
      kopf.append(th);
    }
    const body = tab.createTBody();
    const sortiert = eigene.slice().sort((x, y) => (reihenfolge[x.status] ?? 9) - (reihenfolge[y.status] ?? 9)
      || (x.profiles?.anzeigename ?? '').localeCompare(y.profiles?.anzeigename ?? '', 'de'));
    for (const t of sortiert) {
      const tr = body.insertRow();
      tr.className = `teilnehmer-${t.status}`;
      tr.insertCell().textContent = t.profiles?.anzeigename ?? 'Unbekannt';
      const statusZelle = tr.insertCell();
      statusZelle.textContent = statusText[t.status] ?? t.status;
      tr.insertCell().textContent = equipmentText(t.equipment_items) || (t.equipment ?? '');
      // Knopf in der Status-Spalte, damit die Tabelle auf dem Handy nicht breiter wird.
      if (bearbeitbar) {
        const name = t.profiles?.anzeigename ?? 'Unbekannt';
        const zelle = statusZelle;
        const k = document.createElement('button');
        k.type = 'button';
        k.className = 'sekundaer klein';
        if (t.status === 'zugesagt' || t.status === 'warteliste') {
          k.textContent = '✕ raus';
          k.title = `${name} vom Abend nehmen`;
          k.addEventListener('click', () => teilnahmeAendern(abend, t.player_id, 'abgesagt', name));
        } else {
          k.textContent = '+ dazu';
          k.title = `${name} für den Abend zusagen`;
          k.addEventListener('click', () => teilnahmeAendern(abend, t.player_id, 'zugesagt', name));
        }
        zelle.append(document.createElement('br'), k);
      }
    }
    const wrap = document.createElement('div');
    wrap.className = 'tabelle-wrap';
    wrap.append(tab);
    block.append(wrap);
  }
  if (ohneAntwort.length > 0) {
    const p = document.createElement('p');
    p.className = 'hinweis';
    p.textContent = `Ohne Antwort: ${ohneAntwort.join(', ')}`;
    block.append(p);
  }

  if (bearbeitbar) {
    const kandidaten = profile
      .filter((p) => p.anzeigename && !geantwortet.has(p.id))
      .sort((x, y) => x.anzeigename.localeCompare(y.anzeigename, 'de'));
    const zeile = document.createElement('div');
    zeile.className = 'spieler-hinzufuegen';
    const auswahl = document.createElement('select');
    auswahl.setAttribute('aria-label', 'Spieler hinzufügen');
    auswahl.append(new Option(kandidaten.length > 0 ? 'Spieler auswählen …' : 'Alle Spieler haben schon geantwortet', ''),
      ...kandidaten.map((p) => new Option(p.anzeigename, p.id)));
    const knopf = document.createElement('button');
    knopf.type = 'button';
    knopf.textContent = '+ Hinzufügen';
    knopf.disabled = true;
    auswahl.addEventListener('change', () => { knopf.disabled = !auswahl.value; });
    knopf.addEventListener('click', () => {
      const name = auswahl.selectedOptions[0]?.textContent ?? '';
      teilnahmeAendern(abend, auswahl.value, 'zugesagt', name);
    });
    zeile.append(auswahl, knopf);
    block.append(zeile);
    const ohneName = profile.filter((p) => !p.anzeigename).length;
    if (ohneName > 0) {
      block.append(Object.assign(document.createElement('p'), {
        className: 'hinweis',
        textContent: `${ohneName} registrierte(r) Spieler ohne Spielernamen fehlt in der Liste. Er muss erst in der App seinen Namen eintragen.`,
      }));
    }
    block.append(Object.assign(document.createElement('p'), {
      className: 'hinweis',
      textContent: '„✕ raus“ setzt auf „abgesagt“, nichts wird gelöscht. Nach der Auslosung geht das nur nach „Spielplan zurücksetzen“ (Reiter Notfall).',
    }));
  } else if (vorAuslosung === false && !['gewertet', 'abgesagt'].includes(abend.status)) {
    block.append(Object.assign(document.createElement('p'), {
      className: 'hinweis',
      textContent: 'Schon ausgelost: Teilnehmer ändern geht nur nach „Spielplan zurücksetzen“ (Reiter Notfall).',
    }));
  }
  return block;
}

// Admin: Teilnahme eines Spielers setzen (zugesagt oder abgesagt). Mitgebrachtes Equipment bleibt stehen.
async function teilnahmeAendern(abend, spielerId, status, name) {
  if (!spielerId) return;
  if (status === 'abgesagt' && !confirm(`${name} vom Abend nehmen? Er wird als „abgesagt“ geführt.`)) return;
  const { error } = await supabase
    .from('attendance')
    .upsert({ evening_id: abend.id, player_id: spielerId, status }, { onConflict: 'evening_id,player_id' });
  if (error) {
    statusZeile.textContent = `Nicht gespeichert: ${error.message}`;
    return;
  }
  await route();
  statusZeile.textContent = status === 'zugesagt' ? `${name} ist jetzt zugesagt.` : `${name} ist jetzt abgesagt.`;
}

// Eigene Seite für Ergebnisse (Admin): wartet auf Bestätigung, ohne Ergebnis, bestätigt.
// Ein vom Admin eingetragenes Ergebnis gilt sofort als bestätigt.
function zeichneErgebnisseite(abend, spiele) {
  const seite = document.createElement('div');
  seite.className = 'ergebnisseite';

  if (spiele.length === 0) {
    seite.append(Object.assign(document.createElement('p'), { className: 'hinweis', textContent: 'Noch kein Spielplan ausgelost.' }));
    return seite;
  }

  const reihenfolge = (x, y) => Number(istFinale(x)) - Number(istFinale(y)) || reihenfolgeVon(x) - reihenfolgeVon(y)
    || x.group_name.localeCompare(y.group_name);
  const wartet = spiele.filter((s) => s.legs_a !== null && !s.bestaetigt_von).sort(reihenfolge);
  // Zuerst die Spiele an den Boards, dann die Warteschlange.
  const ohne = spiele.filter((s) => s.legs_a === null)
    .sort((x, y) => Number(amBoard(y)) - Number(amBoard(x)) || (x.board ?? 0) - (y.board ?? 0) || reihenfolge(x, y));
  const fertig = spiele.filter((s) => s.bestaetigt_von).sort(reihenfolge);

  const nachAktion = async (fehlschlag, okText) => {
    if (fehlschlag) {
      await route().catch(() => {}); // Eingabe wieder bereitstellen
      statusZeile.textContent = fehlschlag;
      return;
    }
    await nachSpeichern(okText);
  };

  const zeile = (s) => {
    const z = document.createElement('div');
    z.className = 'erg-zeile';
    const info = document.createElement('div');
    info.className = 'erg-info';
    const kopf = document.createElement('span');
    kopf.className = 'hinweis';
    const ort = boardText(s);
    kopf.textContent = istKo(s.group_name)
      ? `K.-o. · ${koKurz(s.group_name)}${ort ? ` · ${ort}` : ''}`
      : `${istFinale(s) ? 'Finale · ' : ''}Runde ${s.runde} · ${s.group_name}${ort ? ` · ${ort}` : ''}`;
    const paarung = document.createElement('strong');
    paarung.append(paarungKnoten(s));
    if (istMeins(s)) z.classList.add('meins');
    info.append(kopf, paarung);
    if (s.legs_a !== null) {
      const stand = document.createElement('span');
      stand.className = s.bestaetigt_von ? 'erg-stand bestaetigt' : 'erg-stand offen';
      stand.textContent = s.bestaetigt_von ? `${ergebnisSatz(s)} · bestätigt` : `${ergebnisSatz(s)} · eingetragen`;
      info.append(stand);
    }
    z.append(info);

    const knoepfe = document.createElement('div');
    knoepfe.className = 'erg-knoepfe';
    if (!s.spieler_a || !s.spieler_b) {
      z.append(knoepfe);
      return z;
    }
    if (s.legs_a !== null && !s.bestaetigt_von && s.eingetragen_von !== userId) {
      const ok = document.createElement('button');
      ok.type = 'button';
      ok.className = 'erg-bestaetigen';
      ok.textContent = '✓ Stimmt – bestätigen';
      ok.title = 'Ergebnis bestätigen';
      ok.addEventListener('click', async () => {
        const { error } = await supabase.rpc('confirm_match_result', { p_match: s.id }).abortSignal(zeitlimit());
        await nachAktion(error && `Bestätigung fehlgeschlagen: ${fehlerText(error)}`, 'Ergebnis bestätigt.');
      });
      knoepfe.append(ok);
    } else if (s.legs_a !== null && !s.bestaetigt_von && s.eingetragen_von === userId) {
      // Seit 1.4.3: eigenen Eintrag (z. B. vom Handy als Spieler) als Admin bestätigen, wenn der Gegner nicht da ist.
      // Bewusst nur mit Rückfrage und Prüfsatz, nicht automatisch.
      const selbst = document.createElement('button');
      selbst.type = 'button';
      selbst.className = 'erg-bestaetigen-admin';
      selbst.textContent = 'Als Admin bestätigen (Gegner nicht da)';
      selbst.addEventListener('click', async () => {
        if (!confirm(`Du hast dieses Ergebnis selbst eingetragen:\n„${ergebnisSatz(s)}“\n\nOhne den Gegner als Admin bestätigen?`)) return;
        const { error } = await supabase.rpc('confirm_match_result', { p_match: s.id }).abortSignal(zeitlimit());
        await nachAktion(error && `Bestätigung fehlgeschlagen: ${fehlerText(error)}`, `Als Admin bestätigt: ${ergebnisSatz(s)}.`);
      });
      knoepfe.append(selbst);
    }
    const eingabe = siegerEingabe(s, async (la, lb) => {
      if (s.bestaetigt_von && (s.legs_a !== la || s.legs_b !== lb)
        && !confirm(`Das bestätigte Ergebnis „${ergebnisSatz(s)}“ wirklich ändern in „${ergebnisSatz(s, la, lb)}“?`)) {
        route().catch(() => {});
        return;
      }
      const { error } = await supabase.rpc('set_match_result', { p_match: s.id, p_legs_a: la, p_legs_b: lb }).abortSignal(zeitlimit());
      await nachAktion(error && `Ergebnis nicht gespeichert: ${fehlerText(error)}`, `Gespeichert und bestätigt: ${ergebnisSatz(s, la, lb)}.`);
    }, { kompakt: true });
    if (s.legs_a === null) {
      knoepfe.append(eingabe);
    } else {
      // Vorhandene Ergebnisse nur aufgeklappt ändern, damit die Liste übersichtlich bleibt.
      const d = document.createElement('details');
      d.className = 'hinweis erg-aendern';
      d.open = ergebnisAuswahl.has(s.id);
      const sum = document.createElement('summary');
      sum.textContent = 'Ergebnis ändern';
      d.append(sum, eingabe);
      knoepfe.append(d);
    }
    z.append(knoepfe);
    return z;
  };

  const abschnitt = (titel, liste, offen = true) => {
    const d = document.createElement('details');
    d.className = 'verwaltung-block erg-abschnitt';
    const schluessel = `${abend.id}|${titel}`;
    d.open = abschnittOffen.get(schluessel) ?? (offen || liste.some((s) => ergebnisAuswahl.has(s.id)));
    d.addEventListener('toggle', () => abschnittOffen.set(schluessel, d.open));
    const sum = document.createElement('summary');
    sum.textContent = `${titel} (${liste.length})`;
    d.append(sum);
    if (liste.length === 0) {
      d.append(Object.assign(document.createElement('p'), { className: 'hinweis', textContent: 'Keine.' }));
    }
    for (const s of liste) d.append(zeile(s));
    return d;
  };

  seite.append(
    abschnitt('Warten auf Bestätigung', wartet),
    abschnitt('Noch ohne Ergebnis', ohne),
    abschnitt('Bestätigt', fertig, false),
  );
  return seite;
}

// Verwaltung, Vorrunde: nur die Gruppenspiele.
function zeichneVorrundeVerwaltung(abend, spiele) {
  const vorrunde = gruppenphase(spiele);
  const block = document.createElement('section');
  block.className = 'verwaltung-block vorrunde';
  const titel = document.createElement('h3');
  titel.textContent = 'Vorrunde (Gruppenphase)';
  block.append(titel);
  if (vorrunde.length === 0) {
    const leer = document.createElement('p');
    leer.className = 'hinweis';
    leer.textContent = 'Noch keine Vorrunde ausgelost.';
    block.append(leer);
  } else {
    const ausbullen = zeichneAusbullen(abend, vorrunde);
    // Vorrunde fertig und Finale bzw. K.-o.-Baum ausgelost: Tabellen und Spiele eingeklappt (1.4.1).
    // Ausbullen bleibt sichtbar, falls dort noch etwas einzutragen ist.
    const fertig = vorrunde.every((s) => s.bestaetigt_von) && spiele.some((s) => istFinale(s));
    if (fertig) {
      titel.textContent = 'Vorrunde (Gruppenphase, abgeschlossen)';
      if (ausbullen) block.append(ausbullen);
      const details = document.createElement('details');
      details.className = 'vorrunde-eingeklappt';
      const summary = document.createElement('summary');
      summary.textContent = 'Tabellen und Ergebnisse der Vorrunde anzeigen';
      details.append(summary, zeichneTurnier(vorrunde, { finale: false }), zeichneSpielplan(vorrunde, false, boardAnzahl(spiele)));
      block.append(details);
    } else {
      block.append(zeichneTurnier(vorrunde, { finale: false }));
      if (ausbullen) block.append(ausbullen);
      block.append(eingeklappterSpielplan(vorrunde, boardAnzahl(spiele), `${abend.id}|vorrunde`));
    }
  }
  return block;
}

// Verwaltung, Ausbullen: Restgleichstände (nach Legs und direktem Vergleich) in fertigen Gruppen.
// Der Admin trägt die Reihenfolge des Ausbullens ein. Eingetragene Reihenfolgen lassen sich zurücksetzen.
function zeichneAusbullen(abend, spiele) {
  const offen = offeneGleichstaende(spiele, aktuellerBull);
  const gruppenHier = new Set(spiele.map((s) => s.group_name));
  const gesetzt = [...new Set(aktuellerBull.map((b) => b.group_name))].filter((g) => gruppenHier.has(g));
  if (offen.length === 0 && gesetzt.length === 0) return null;

  const namen = new Map();
  for (const s of spiele) {
    namen.set(s.spieler_a, s.a?.anzeigename ?? 'Unbekannt');
    namen.set(s.spieler_b, s.b?.anzeigename ?? 'Unbekannt');
  }
  const block = document.createElement('section');
  block.className = 'verwaltung-block ausbullen';
  const titel = document.createElement('h3');
  titel.textContent = 'Gleichstand: Ausbullen';
  block.append(titel);

  for (const g of offen) {
    const form = document.createElement('form');
    form.className = 'ausbullen-form';
    const kopf = document.createElement('p');
    kopf.textContent = `${g.gruppe}, Platz ${g.rang}: ${g.ids.map((id) => namen.get(id)).join(', ')} sind gleich. `
      + 'Ausbullen lassen und die Reihenfolge eintragen (1 = am nächsten am Bull).';
    form.append(kopf);
    const auswahl = g.ids.map((_, k) => {
      const label = document.createElement('label');
      label.textContent = `${k + 1}. `;
      const sel = document.createElement('select');
      sel.append(new Option('bitte wählen', ''), ...g.ids.map((id) => new Option(namen.get(id), id)));
      label.append(sel);
      form.append(label);
      return sel;
    });
    const knopf = document.createElement('button');
    knopf.type = 'submit';
    knopf.textContent = 'Reihenfolge speichern';
    form.append(knopf);
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const reihenfolge = auswahl.map((sel) => sel.value);
      if (reihenfolge.some((v) => !v) || new Set(reihenfolge).size !== reihenfolge.length) {
        statusZeile.textContent = 'Bitte jeden Spieler genau einmal wählen.';
        return;
      }
      // Bereits ausgebullte Spieler derselben Gruppe bleiben erhalten (andere Plätze), neue kommen dazu.
      const vorher = aktuellerBull.filter((b) => b.group_name === g.gruppe && !g.ids.includes(b.spieler))
        .sort((x, y) => x.rang - y.rang).map((b) => b.spieler);
      const { error } = await supabase.rpc('ausbullen_setzen', {
        p_evening: abend.id, p_group: g.gruppe, p_spieler: [...vorher, ...reihenfolge],
      });
      if (error) {
        statusZeile.textContent = `Speichern fehlgeschlagen: ${error.message}`;
        return;
      }
      await route();
      statusZeile.textContent = `Ausbullen in ${g.gruppe} gespeichert.`;
    });
    block.append(form);
  }

  for (const gruppe of gesetzt) {
    const reihe = aktuellerBull.filter((b) => b.group_name === gruppe).sort((x, y) => x.rang - y.rang);
    const zeile = document.createElement('p');
    zeile.className = 'hinweis';
    zeile.textContent = `Ausgebullt in ${gruppe}: ${reihe.map((b) => namen.get(b.spieler) ?? 'Unbekannt').join(' vor ')}. `;
    const zurueck = document.createElement('button');
    zurueck.type = 'button';
    zurueck.className = 'sekundaer';
    zurueck.textContent = 'Zurücksetzen';
    zurueck.addEventListener('click', async () => {
      const { error } = await supabase.rpc('ausbullen_setzen', { p_evening: abend.id, p_group: gruppe, p_spieler: [] });
      if (error) {
        statusZeile.textContent = `Zurücksetzen fehlgeschlagen: ${error.message}`;
        return;
      }
      await route();
    });
    zeile.append(zurueck);
    block.append(zeile);
  }
  return block;
}

// Verwaltung, K.-o.-Baum (seit 1.4.0): auslosen nach der Vorrunde, dann Baum und Spielplan.
function zeichneKoVerwaltung(abend, spiele) {
  const ko = spiele.filter((s) => istKo(s.group_name));
  const block = document.createElement('section');
  block.className = 'verwaltung-block finale';
  const titel = document.createElement('h3');
  titel.textContent = 'K.-o.-Runde';
  block.append(titel);
  const gruppen = gruppenphase(spiele);
  const gleichstand = offeneGleichstaende(gruppen, aktuellerBull);
  const anzahl = new Set(gruppen.flatMap((s) => [s.spieler_a, s.spieler_b])).size;
  const moeglich = !abend.vorzeitig_beendet_am && KO_SPIELER.includes(anzahl)
    && gruppen.every((s) => s.bestaetigt_von) && gleichstand.length === 0
    && !ko.some((s) => s.legs_a !== null);
  const knopf = document.createElement('button');
  knopf.type = 'button';
  knopf.textContent = ko.length > 0 ? 'K.-o.-Baum neu auslosen' : 'K.-o.-Baum auslosen';
  knopf.disabled = !moeglich;
  const boardsZeile = document.createElement('label');
  boardsZeile.className = 'boards-zeile';
  boardsZeile.textContent = 'Boards für die K.-o.-Runde';
  const boardsKo = document.createElement('input');
  boardsKo.type = 'number';
  boardsKo.min = '1';
  boardsKo.max = '20';
  boardsKo.step = '1';
  boardsKo.value = String(abend.boards ?? 3);
  boardsZeile.append(boardsKo);
  knopf.addEventListener('click', () => loseKo(abend, spiele, Number(boardsKo.value)));
  if (moeglich) block.append(boardsZeile);
  block.append(knopf);
  if (ko.length === 0) {
    const hinweis = document.createElement('p');
    hinweis.className = 'hinweis';
    hinweis.textContent = !KO_SPIELER.includes(anzahl)
      ? `Der K.-o.-Baum ist für 7 oder 8 Spieler gedacht, hier sind es ${anzahl}.`
      : gleichstand.length > 0
        ? 'Erst den Gleichstand in der Vorrunde ausbullen (bei den Gruppentabellen), dann den K.-o.-Baum auslosen.'
        : 'Auslosen, wenn alle Vorrunden-Ergebnisse bestätigt sind. Viertel-, Halbfinale und Plätze 5–8 im K.-o.-Modus (ohne eigene Wahl wie die Vorrunde), Finale und Spiel um Platz 3 im Finalmodus.';
    block.append(hinweis, zeichneTurnier(spiele, { nur: [], finale: true }));
  } else {
    block.append(zeichneKoBaum(spiele), eingeklappterSpielplan(ko, boardAnzahl(spiele), `${abend.id}|ko`));
  }
  return block;
}

// Verwaltung, Finale: nur die Finalspiele, mit eigenem Knopf zum Auslosen.
function zeichneFinaleVerwaltung(abend, spiele) {
  if (abend.turniermodus === 'ko') return zeichneKoVerwaltung(abend, spiele);
  const finale = spiele.filter(istFinale);
  const block = document.createElement('section');
  block.className = 'verwaltung-block finale';
  const titel = document.createElement('h3');
  titel.textContent = 'Finale';
  block.append(titel);

  const gruppen = gruppenphase(spiele);
  // Ein Finale gibt es nur mit mindestens zwei Vorrundengruppen.
  const mehrereGruppen = new Set(gruppen.map((s) => s.group_name)).size >= 2;
  const gleichstand = offeneGleichstaende(gruppen, aktuellerBull);
  // Nach „Abend vorzeitig beenden“ gibt es kein Finale mehr; Platz des Abends nach Legs.
  const finaleMoeglich = mehrereGruppen && !abend.vorzeitig_beendet_am
    && gruppen.every((s) => s.bestaetigt_von) && gleichstand.length === 0;
  const knopf = document.createElement('button');
  knopf.type = 'button';
  knopf.textContent = finale.length > 0 ? 'Finale neu auslosen' : 'Finale auslosen';
  knopf.disabled = !finaleMoeglich;
  // Boards fürs Finale entscheidet der Admin vor Ort (z. B. alles an einem Board).
  const boardsZeile = document.createElement('label');
  boardsZeile.className = 'boards-zeile';
  boardsZeile.textContent = 'Boards fürs Finale';
  const boardsFinale = document.createElement('input');
  boardsFinale.type = 'number';
  boardsFinale.min = '1';
  boardsFinale.max = '20';
  boardsFinale.step = '1';
  boardsFinale.value = String(abend.boards ?? 1);
  boardsZeile.append(boardsFinale);
  knopf.addEventListener('click', () => loseFinale(abend, spiele, Number(boardsFinale.value)));
  if (finale.length === 0 || finaleMoeglich) block.append(boardsZeile);
  block.append(knopf);

  if (finale.length === 0) {
    const hinweis = document.createElement('p');
    hinweis.className = 'hinweis';
    hinweis.textContent = finaleMoeglich
      ? 'Die Finalgruppen stehen fest, sobald du auslost.'
      : gleichstand.length > 0
        ? 'Erst den Gleichstand in der Vorrunde ausbullen (bei den Gruppentabellen), dann das Finale auslosen.'
        : 'Erst auslosen, wenn alle Vorrunden-Ergebnisse bestätigt sind.';
    block.append(hinweis);
    // Welche Vorrunden-Spiele noch fehlen, damit man sie am Abend nicht suchen muss.
    const offen = gruppen
      .filter((s) => !s.bestaetigt_von)
      .sort((x, y) => x.slot - y.slot || x.group_name.localeCompare(y.group_name));
    if (offen.length > 0) {
      const liste = document.createElement('ul');
      liste.className = 'offene-spiele';
      for (const s of offen) {
        const li = document.createElement('li');
        const stand = s.legs_a === null ? 'kein Ergebnis' : `${s.legs_a}:${s.legs_b}, nicht bestätigt`;
        li.textContent = `${s.group_name}, Slot ${s.slot}: ${s.a?.anzeigename ?? 'Unbekannt'} gegen ${s.b?.anzeigename ?? 'Unbekannt'} (${stand})`;
        liste.append(li);
      }
      const titelOffen = document.createElement('p');
      titelOffen.className = 'hinweis';
      titelOffen.textContent = `Noch offen (${offen.length}):`;
      block.append(titelOffen, liste);
    }
    block.append(zeichneTurnier(spiele, { nur: [], finale: true }));
  } else {
    const ausbullenFinale = zeichneAusbullen(abend, finale);
    block.append(zeichneTurnier(finale, { finale: false }));
    if (ausbullenFinale) block.append(ausbullenFinale);
    block.append(eingeklappterSpielplan(finale, boardAnzahl(spiele), `${abend.id}|finale`));
  }
  return block;
}

// Verwaltung (nur Admin): Auslosen, Zurücksetzen, Absagen. Ergebnisse für alle Gruppen stehen auf der Seite darunter.
// Löschen nur ohne Spielplan. Sonst bleibt die Absage.
function loeschenKnopf(abend, spiele, zugesagtAnzahl) {
  const knopf = document.createElement('button');
  knopf.type = 'button';
  knopf.className = 'sekundaer';
  knopf.textContent = 'Termin löschen';
  const hatPlan = spiele.length > 0;
  knopf.disabled = hatPlan;
  knopf.title = hatPlan ? 'Der Abend hat einen Spielplan. Bitte absagen.' : '';
  knopf.addEventListener('click', async () => {
    const ok = confirm(`Termin ${zeitText(abend.beginn_at)} endgültig löschen? ${zugesagtAnzahl} Zusagen gehen dabei verloren.`);
    if (!ok) return;
    const { error } = await supabase.rpc('termin_loeschen', { p_evening: abend.id });
    if (error) {
      statusZeile.textContent = `Nicht gelöscht: ${error.message}`;
      return;
    }
    window.location.hash = 'termine';
    await zeichneAbende();
    statusZeile.textContent = 'Termin gelöscht.';
  });
  return knopf;
}

// Anmeldeschluss pro Abend ändern (Standard: 48 Stunden vor Beginn, setzt die Datenbank).
// Für Abfragetermine bekommen alle Termine dieselbe Frist.
function anmeldeschlussZeile(abend) {
  const zeile = document.createElement('div');
  zeile.className = 'boards-zeile anmeldeschluss-zeile';
  const label = document.createElement('label');
  label.textContent = 'Anmeldeschluss';
  const eingabe = document.createElement('input');
  eingabe.type = 'datetime-local';
  eingabe.id = 'anmeldeschluss-eingabe';
  eingabe.value = isoZuBerlin(abend.anmeldeschluss);
  eingabe.max = isoZuBerlin(abend.beginn_at);
  label.append(eingabe);
  const speichern = document.createElement('button');
  speichern.type = 'button';
  speichern.className = 'sekundaer';
  speichern.textContent = 'Frist speichern';
  speichern.addEventListener('click', async () => {
    let iso;
    try {
      iso = berlinZuIso(eingabe.value);
    } catch {
      statusZeile.textContent = 'Bitte Datum und Uhrzeit für den Anmeldeschluss eingeben.';
      return;
    }
    if (new Date(iso) > new Date(abend.beginn_at)) {
      statusZeile.textContent = 'Der Anmeldeschluss muss vor Beginn des Abends liegen.';
      return;
    }
    const { error } = await supabase.rpc('anmeldeschluss_setzen', { p_evening: abend.id, p_schluss: iso });
    if (error) {
      statusZeile.textContent = `Frist nicht gespeichert: ${error.message}`;
      return;
    }
    abend.anmeldeschluss = iso;
    statusZeile.textContent = `Anmeldeschluss gespeichert: ${zeitText(iso)}.`;
  });
  zeile.append(label, speichern);
  return zeile;
}

// Spielmodus und Dauer je Spielrunde (Entscheidung 02.12.2026). Die Dauer steuert die Zeitschätzung beim Auslosen.
// Speichert Spielmodus und Dauer; minuten_pro_runde bleibt leer, wenn er der Vorgabe des Modus entspricht.
// spielmodus_finale bleibt leer, wenn das Finale wie die Vorrunde gespielt wird.
// spielmodus_p3 (seit 1.9.0) bleibt leer, wenn das Spiel um Platz 3 wie das Finale gespielt wird.
async function speichereModus(abend, spielmodus, minuten, finale = '', ko = '', p3 = '') {
  const vorgabe = SPIELMODI[spielmodus].minutenProRunde;
  const werte = {
    spielmodus,
    minuten_pro_runde: minuten === vorgabe ? null : minuten,
    spielmodus_finale: finale && finale !== spielmodus ? finale : null,
    spielmodus_ko: ko && ko !== spielmodus ? ko : null,
    spielmodus_p3: p3 && p3 !== (finale || spielmodus) ? p3 : null,
  };
  const { error } = await supabase.from('evenings').update(werte).eq('id', abend.id);
  if (!error) Object.assign(abend, werte);
  return error;
}

// Spielmodus und Minuten je Spielrunde. Jede Änderung aktualisiert sofort die Turniermodus-Vorschläge
// (Vorschau); gespeichert wird mit „Modus speichern“ oder automatisch beim Auslosen.
function spielmodusZeile(abend, beiAenderung = () => {}) {
  const zeile = document.createElement('div');
  zeile.className = 'boards-zeile spielmodus-zeile';
  const modusLabelEl = document.createElement('label');
  modusLabelEl.textContent = 'Spielmodus';
  const auswahl = document.createElement('select');
  auswahl.id = 'spielmodus-auswahl';
  for (const [wert, m] of Object.entries(SPIELMODI)) auswahl.append(new Option(m.label, wert));
  auswahl.value = modusVon(abend);
  modusLabelEl.append(auswahl);
  const dauerLabel = document.createElement('label');
  dauerLabel.textContent = 'Minuten je Spielrunde';
  const dauer = document.createElement('input');
  dauer.type = 'number';
  dauer.min = '5';
  dauer.max = '90';
  dauer.step = '1';
  dauer.id = 'minuten-eingabe';
  dauer.value = String(minutenProRunde(abend));
  dauerLabel.append(dauer);
  // Finale (nur bei mehreren Gruppen): z. B. Vorrunde Single Out, Finale Double Out (seit 1.2.4).
  // K.-o.-Runde (seit 1.4.2): Viertel-, Halbfinale, Platzierungsspiele; Finale und Platz 3 über „Finale“.
  const koLabel = document.createElement('label');
  koLabel.textContent = 'K.-o.-Runde (VF, HF, Plätze 5–8)';
  const koAuswahl = document.createElement('select');
  koAuswahl.append(new Option('wie Vorrunde', ''));
  for (const [wert, m] of Object.entries(SPIELMODI)) koAuswahl.append(new Option(m.label, wert));
  const gespeichertKo = koAbweichend(abend) ? abend.spielmodus_ko : '';
  koAuswahl.value = gespeichertKo;
  koLabel.append(koAuswahl);
  const finaleLabel = document.createElement('label');
  finaleLabel.textContent = 'Finale';
  const finaleAuswahl = document.createElement('select');
  finaleAuswahl.id = 'spielmodus-finale-auswahl';
  finaleAuswahl.append(new Option('wie Vorrunde', ''));
  for (const [wert, m] of Object.entries(SPIELMODI)) finaleAuswahl.append(new Option(m.label, wert));
  const gespeichertFinale = finaleAbweichend(abend) ? abend.spielmodus_finale : '';
  finaleAuswahl.value = gespeichertFinale;
  finaleLabel.append(finaleAuswahl);
  // Spiel um Platz 3 (seit 1.9.0, nur K.-o.-Baum): z. B. VF/HF/Platz 3 Single Out, nur großes Finale Double Out.
  const p3Label = document.createElement('label');
  p3Label.textContent = 'Spiel um Platz 3 (K.-o.-Baum)';
  const p3Auswahl = document.createElement('select');
  p3Auswahl.id = 'spielmodus-p3-auswahl';
  p3Auswahl.append(new Option('wie Finale', ''));
  for (const [wert, m] of Object.entries(SPIELMODI)) p3Auswahl.append(new Option(m.label, wert));
  const gespeichertP3 = p3Abweichend(abend) ? abend.spielmodus_p3 : '';
  p3Auswahl.value = gespeichertP3;
  p3Label.append(p3Auswahl);
  const hinweis = document.createElement('p');
  hinweis.className = 'hinweis';
  hinweis.hidden = true;
  hinweis.textContent = 'Vorschau, noch nicht gespeichert. Wird mit „Modus speichern“ oder beim Auslosen übernommen.';

  const minutenGueltig = () => {
    const m = Number(dauer.value);
    return Number.isInteger(m) && m >= 5 && m <= 90 ? m : null;
  };
  const finaleWert = () => (finaleAuswahl.value === auswahl.value ? '' : finaleAuswahl.value);
  const koWert = () => (koAuswahl.value === auswahl.value ? '' : koAuswahl.value);
  const p3Wert = () => (p3Auswahl.value === (finaleWert() || auswahl.value) ? '' : p3Auswahl.value);
  zeile.werte = () => {
    const minuten = minutenGueltig();
    const finale = finaleWert();
    const ko = koWert();
    const p3 = p3Wert();
    const minutenFinaleWert = finale ? SPIELMODI[finale].minutenProRunde : minuten;
    return {
      spielmodus: auswahl.value,
      minuten,
      finale,
      ko,
      p3,
      minutenFinale: minutenFinaleWert,
      minutenKo: ko ? SPIELMODI[ko].minutenProRunde : minuten,
      minutenP3: p3 ? SPIELMODI[p3].minutenProRunde : minutenFinaleWert,
    };
  };
  zeile.geaendert = () => auswahl.value !== modusVon(abend) || minutenGueltig() !== minutenProRunde(abend)
    || finaleWert() !== gespeichertFinale || koWert() !== gespeichertKo || p3Wert() !== gespeichertP3;
  const aktualisiere = () => {
    hinweis.hidden = !zeile.geaendert();
    beiAenderung();
  };
  // Beim Wechsel des Modus die Vorgabe des neuen Modus vorschlagen.
  auswahl.addEventListener('change', () => {
    dauer.value = String(SPIELMODI[auswahl.value].minutenProRunde);
    aktualisiere();
  });
  dauer.addEventListener('input', aktualisiere);
  finaleAuswahl.addEventListener('change', aktualisiere);
  koAuswahl.addEventListener('change', aktualisiere);
  p3Auswahl.addEventListener('change', aktualisiere);

  const speichern = document.createElement('button');
  speichern.type = 'button';
  speichern.className = 'sekundaer';
  speichern.textContent = 'Modus speichern';
  speichern.addEventListener('click', async () => {
    const minuten = minutenGueltig();
    if (minuten === null) {
      statusZeile.textContent = 'Minuten je Spielrunde: bitte eine ganze Zahl von 5 bis 90.';
      return;
    }
    const error = await speichereModus(abend, auswahl.value, minuten, finaleWert(), koWert(), p3Wert());
    if (error) {
      statusZeile.textContent = `Modus nicht gespeichert: ${error.message}`;
      return;
    }
    await route();
    statusZeile.textContent = `Spielmodus gespeichert: ${modusLabel(abend)}; ${minuten} min je Spielrunde`
      + (koAbweichend(abend) ? `, K.-o. ${minutenKo(abend)} min` : '')
      + (finaleAbweichend(abend) ? `, Finale ${minutenFinale(abend)} min` : '')
      + (p3Abweichend(abend) ? `, Platz 3 ${minutenP3(abend)} min` : '') + '.'
      + (aktuellerAbendHatSpiele(abend) ? ' Gilt für alle Spiele, die noch nicht gestartet sind.' : '');
  });
  zeile.append(modusLabelEl, dauerLabel, koLabel, finaleLabel, p3Label, speichern, hinweis);
  return zeile;
}

// Hat der Abend schon Spiele? (Für den Hinweis beim Speichern des Modus.)
function aktuellerAbendHatSpiele(abend) {
  return Boolean(aktuellerAbend && aktuellerAbend.id === abend.id && aktuellerAbend.ausgelost_am);
}

// Zeitmessung: Den Spielbeginn setzt die Datenbank beim ersten gestarteten Spiel (seit 1.4.7).
// Vorher musste der Admin „Spielbeginn“ drücken; am 15.12.2026 geschah das erst nach der Vorrunde.
function uhrzeit(iso) {
  return new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });
}

function spielbeginnZeile(abend) {
  const zeile = document.createElement('div');
  zeile.className = 'boards-zeile spielbeginn-zeile';
  const info = document.createElement('p');
  info.className = 'hinweis';
  if (abend.spielbeginn_am) info.textContent = `Spielbeginn: ${uhrzeit(abend.spielbeginn_am)} Uhr.`;
  else info.textContent = `${abend.ausgelost_am ? `Ausgelost um ${uhrzeit(abend.ausgelost_am)} Uhr. ` : ''}Der Spielbeginn wird mit dem ersten gestarteten Spiel gesetzt.`;
  zeile.append(info);
  return zeile;
}

// Abend vorzeitig beenden (Entscheidung 02.12.2026): nur vollständige Runden zählen, offene Paarungen fallen weg.
function vorzeitigKnopf(abend, spiele) {
  const knopf = document.createElement('button');
  knopf.type = 'button';
  knopf.className = 'sekundaer';
  if (abend.vorzeitig_beendet_am) {
    knopf.textContent = 'Vorzeitig beendet';
    knopf.disabled = true;
    knopf.title = 'Offene Paarungen sind entfernt. Jetzt „Abend werten“.';
    return knopf;
  }
  knopf.textContent = 'Abend vorzeitig beenden';
  const pruefung = vorzeitigBeenden(spiele);
  knopf.disabled = !pruefung.moeglich;
  if (pruefung.grund) knopf.title = pruefung.grund;
  knopf.addEventListener('click', async () => {
    if (!confirm(`Abend vorzeitig beenden? Es zählen die ${pruefung.bleibend} gespielten Spiele aus vollständigen Runden. `
      + `${pruefung.wegfallend} offene Paarungen werden gelöscht. Danach „Abend werten“.`)) return;
    const { data, error } = await supabase.rpc('abend_vorzeitig_beenden', { p_evening: abend.id });
    if (error) {
      statusZeile.textContent = `Beenden fehlgeschlagen: ${error.message}`;
      return;
    }
    await route();
    statusZeile.textContent = `Abend vorzeitig beendet, ${data} offene Paarungen entfernt. Jetzt „Abend werten“.`;
  });
  return knopf;
}

// Seit 1.4.2 in Teile für die Reiter der Verwaltung zerlegt (Vorbereitung, Spielbetrieb, Turnier, Notfall).
function adminTeile(abend, spiele, gemeldet, zugesagtAnzahl) {
  const teile = { meldung: null, vorbereitung: [], betrieb: [], betriebModus: null, turnier: [], notfall: [] };
  const meldung = document.createElement('p');
  meldung.className = 'hinweis';
  meldung.id = 'admin-meldung';
  meldung.setAttribute('role', 'status');
  teile.meldung = meldung;
  const boardsZeile = document.createElement('label');
  boardsZeile.className = 'boards-zeile';
  boardsZeile.textContent = `Boards am Abend (gemeldet: ${gemeldet})`;
  const boardsEingabe = document.createElement('input');
  boardsEingabe.type = 'number';
  boardsEingabe.min = '1';
  boardsEingabe.max = '20';
  boardsEingabe.step = '1';
  boardsEingabe.id = 'boards-eingabe';
  // Vorrang: gemerkte Eingabe, nach der Auslosung die tatsächlichen Boards, sonst die gemeldeten.
  const gemerkt = auslosungsWahl.get(abend.id) ?? {};
  const ausgelost0 = spiele.length > 0;
  boardsEingabe.value = String(gemerkt.boards ?? (ausgelost0 && abend.boards ? abend.boards : (gemeldet > 0 ? gemeldet : 1)));
  boardsZeile.append(boardsEingabe);

  const gruppenZeile = document.createElement('label');
  gruppenZeile.className = 'boards-zeile';
  gruppenZeile.textContent = `Turniermodus (Ziel ${ZIELZEIT.min}–${ZIELZEIT.max} min, ±${ZIELZEIT.toleranz})`;
  const gruppenAuswahl = document.createElement('select');
  gruppenAuswahl.id = 'gruppen-auswahl';
  gruppenAuswahl.className = 'gruppen-auswahl';
  // Spielmodus vor den Vorschlägen anlegen, damit seine Vorschau-Minuten die Schätzung steuern.
  const modusZeile = ['gewertet', 'abgesagt'].includes(abend.status) ? null : spielmodusZeile(abend, () => fuelleGruppen());
  const vorschauMinuten = () => modusZeile?.werte().minuten ?? minutenProRunde(abend);
  const vorschauFinale = () => modusZeile?.werte().minutenFinale ?? minutenFinale(abend);
  const vorschauKo = () => modusZeile?.werte().minutenKo ?? minutenKo(abend);
  const vorschauP3 = () => modusZeile?.werte().minutenP3 ?? minutenP3(abend);
  const fuelleGruppen = () => {
    let optionen = [];
    let fehler = null;
    try {
      optionen = turnierModi({ players: zugesagtAnzahl, boards: Number(boardsEingabe.value) || 1, minutesPerSlot: vorschauMinuten(), minutesPerSlotFinale: vorschauFinale(), minutesPerSlotKo: vorschauKo(), minutesPerSlotP3: vorschauP3() });
      if (optionen.length === 0) fehler = 'Für eine Auslosung braucht es mindestens 3 Zusagen.';
    } catch (e) {
      fehler = e.message;
    }
    const lageText = { ideal: '✓ passt gut', passt: 'passt', 'zu kurz': 'zu kurz', 'zu lang': 'zu lang' };
    const merke = gruppenAuswahl.value || (auslosungsWahl.get(abend.id)?.modus) || (ausgelost0 && abend.turniermodus === 'ko' ? 'ko' : '');
    gruppenAuswahl.replaceChildren(...optionen.map((o) => new Option(
      `${o.label} · ${o.spiele}${o.finaleSpiele ? ` + ${o.finaleSpiele} Finale` : ''} Spiele, ca. ${o.minuten} min · ${lageText[o.lage]}`,
      o.wert,
    )));
    if ([...gruppenAuswahl.options].some((o) => o.value === merke)) gruppenAuswahl.value = merke;
    gruppenZeile.hidden = optionen.length === 0;
    if (optionen.length > 0 && !optionen.some((o) => o.passt)) {
      // Vorschlag: mit wie vielen Boards ein Modus ins Zeitfenster passt (z. B. 4 Spieler an 1 Board).
      const jetzt = Number(boardsEingabe.value) || 1;
      const andere = [1, 2, 3, 4].filter((b) => b !== jetzt)
        .map((b) => ({ b, modus: turnierModi({ players: zugesagtAnzahl, boards: b, minutesPerSlot: vorschauMinuten(), minutesPerSlotFinale: vorschauFinale(), minutesPerSlotKo: vorschauKo() }).find((o) => o.passt) }))
        .filter((x) => x.modus);
      fehler = `Kein Modus passt in ${ZIELZEIT.min - ZIELZEIT.toleranz}–${ZIELZEIT.max + ZIELZEIT.toleranz} min.`
        + (andere.length > 0
          ? ` Mit ${andere[0].b} Board(s): ${andere[0].modus.label}, ca. ${andere[0].modus.minuten} min.`
          : '');
    }
    meldung.textContent = fehler ?? '';
  };
  gruppenZeile.append(gruppenAuswahl);
  const merkeWahl = () => auslosungsWahl.set(abend.id, { boards: boardsEingabe.value, modus: gruppenAuswahl.value });
  boardsEingabe.addEventListener('input', () => { fuelleGruppen(); merkeWahl(); });
  gruppenAuswahl.addEventListener('change', merkeWahl);
  fuelleGruppen();

  if (modusZeile) teile.vorbereitung.push(modusZeile);
  teile.vorbereitung.push(boardsZeile, gruppenZeile);
  if (['offen', 'geplant'].includes(abend.status)) teile.vorbereitung.push(anmeldeschlussZeile(abend));

  if (abend.status === 'abgesagt') {
    const wieder = document.createElement('button');
    wieder.type = 'button';
    wieder.className = 'sekundaer';
    wieder.textContent = 'Wiederöffnen';
    wieder.addEventListener('click', () => abendWiederoeffnen(abend));
    teile.notfall.push(wieder, loeschenKnopf(abend, spiele, zugesagtAnzahl));
    return teile;
  }

  const aus = document.createElement('button');
  aus.type = 'button';
  aus.textContent = 'Auslosen';
  // Ist ausgelost, bleibt der Knopf gesperrt. Neu auslosen nur nach „Spielplan zurücksetzen“.
  const ausgelost = spiele.length > 0;
  aus.disabled = ausgelost;
  if (ausgelost) aus.title = 'Schon ausgelost. Neu auslosen nur nach „Spielplan zurücksetzen“.';
  aus.addEventListener('click', async () => {
    // Ungespeicherte Änderung am Spielmodus vor dem Auslosen übernehmen.
    if (modusZeile?.geaendert()) {
      const { spielmodus, minuten, finale, ko } = modusZeile.werte();
      if (minuten === null) {
        statusZeile.textContent = 'Minuten je Spielrunde: bitte eine ganze Zahl von 5 bis 90.';
        return;
      }
      const error = await speichereModus(abend, spielmodus, minuten, finale, ko);
      if (error) {
        statusZeile.textContent = `Modus nicht gespeichert: ${error.message}`;
        return;
      }
    }
    // Wert des Turniermodus: "<Gruppen>-h" (Hinrunde), "<Gruppen>-hr" (Hin- und Rückrunde)
    // oder "ko" (zwei Gruppen + K.-o.-Baum, seit 1.4.0).
    if (gruppenAuswahl.value === 'ko') {
      loseAus(abend, Number(boardsEingabe.value), gemeldet, 2, false, 'ko');
      return;
    }
    const [g, runde] = (gruppenAuswahl.value || '').split('-');
    const gruppen = Number(g) || null;
    const rueckrunde = runde ? runde === 'hr' : null;
    loseAus(abend, Number(boardsEingabe.value), gemeldet, gruppen, rueckrunde);
  });

  if (abend.status !== 'gewertet') {
    const werten = document.createElement('button');
    werten.type = 'button';
    werten.className = 'sekundaer';
    werten.textContent = 'Abend werten';
    // Mit mehreren Vorrundengruppen gehört das Finale dazu: erst werten, wenn es ausgelost und gespielt ist.
    const mehrereGruppen = new Set(gruppenphase(spiele).map((s) => s.group_name)).size >= 2;
    const fertig = spiele.length > 0 && spiele.every((s) => s.bestaetigt_von)
      && (!mehrereGruppen || spiele.some(istFinale) || Boolean(abend.vorzeitig_beendet_am))
      && offeneGleichstaende(spiele, aktuellerBull).length === 0;
    werten.disabled = !fertig;
    werten.addEventListener('click', () => wertenAbend(abend));
    if (spiele.length > 0) {
      teile.betrieb.push(spielbeginnZeile(abend));
      teile.turnier.push(vorzeitigKnopf(abend, spiele));
    }
    teile.turnier.push(werten);
  }

  // Modus während des Abends ändern (seit 1.4.2): gilt nur für Spiele, die noch nicht gestartet sind.
  if (spiele.length > 0 && !['gewertet', 'abgesagt'].includes(abend.status)) {
    const d = document.createElement('details');
    d.className = 'verwaltung-block modus-betrieb';
    const schluessel = `${abend.id}|modus`;
    d.open = abschnittOffen.get(schluessel) ?? false;
    d.addEventListener('toggle', () => abschnittOffen.set(schluessel, d.open));
    const sum = document.createElement('summary');
    sum.textContent = `Spielmodus ändern · jetzt ${modusKurz(abend)}`;
    const hinweis = document.createElement('p');
    hinweis.className = 'hinweis';
    hinweis.textContent = 'Gilt nur für Spiele, die noch nicht gestartet sind. Gestartete und gespielte Spiele behalten ihren Modus.';
    d.append(sum, hinweis, spielmodusZeile(abend));
    teile.betriebModus = d;
  }

  // Leinwand (seit 1.4.2 in der Vorbereitung). Im Spielbetrieb nur als Warnung, wenn sie diesen Abend nicht zeigt.
  const leinwandKnopf = () => {
    const k = document.createElement('button');
    k.type = 'button';
    k.className = 'sekundaer';
    k.textContent = abend.auf_leinwand ? 'Auf der Leinwand (aktiv)' : 'Auf der Leinwand zeigen';
    k.disabled = abend.auf_leinwand;
    k.addEventListener('click', () => leinwandZeigen(abend));
    return k;
  };
  teile.vorbereitung.push(leinwandKnopf());
  if (!abend.auf_leinwand) {
    const warnung = document.createElement('p');
    warnung.className = 'hinweis leinwand-warnung';
    warnung.textContent = 'Die Leinwand zeigt gerade nicht diesen Abend.';
    teile.betrieb.push(warnung, leinwandKnopf());
  }

  const reihe = document.createElement('div');
  reihe.className = 'knoepfe';
  const zuruecksetzen = document.createElement('button');
  zuruecksetzen.type = 'button';
  zuruecksetzen.className = 'sekundaer';
  zuruecksetzen.textContent = 'Spielplan zurücksetzen';
  zuruecksetzen.addEventListener('click', () => spielplanZuruecksetzen(abend));
  const absagen = document.createElement('button');
  absagen.type = 'button';
  absagen.className = 'sekundaer';
  absagen.textContent = 'Abend absagen';
  absagen.addEventListener('click', () => abendAbsagen(abend));
  reihe.append(zuruecksetzen, absagen);

  teile.vorbereitung.push(aus);
  teile.notfall.push(reihe, loeschenKnopf(abend, spiele, zugesagtAnzahl));
  return teile;
}

// Turnierübersicht: Gruppentabellen aus bestätigten Ergebnissen.
// Optionen: nur (nur diese Gruppen), ohne (diese Gruppen ausblenden), finale (Finale-Vorschau zeigen).
// Die Finale-Vorschau erscheint erst, wenn alle Gruppenspiele bestätigt sind.
function zeichneTurnier(spiele, { nur = null, ohne = [], finale = true } = {}) {
  const bereich = document.createElement('div');
  bereich.className = 'turnier';
  if (spiele.length === 0) return bereich;

  const namen = new Map();
  for (const s of spiele) {
    namen.set(s.spieler_a, s.a?.anzeigename ?? 'Unbekannt');
    namen.set(s.spieler_b, s.b?.anzeigename ?? 'Unbekannt');
  }

  // Tabellen für alle Gruppen berechnen, auch für ausgeblendete: das Finale braucht sie.
  // Der K.-o.-Baum hat keine Tabellen (eigene Darstellung).
  const alleGruppen = [...new Set(spiele.filter((s) => !istKo(s.group_name)).map((s) => s.group_name))]
    .sort((a, b) => (a.startsWith('Finale') ? 1 : 0) - (b.startsWith('Finale') ? 1 : 0) || a.localeCompare(b));
  const berechnet = new Map();
  for (const gruppe of alleGruppen) {
    const gruppeSpiele = spiele.filter((s) => s.group_name === gruppe);
    const ids = [...new Set(gruppeSpiele.flatMap((s) => [s.spieler_a, s.spieler_b]))];
    const bestaetigt = gruppeSpiele
      .filter((s) => s.bestaetigt_von)
      .map((s) => ({ a: s.spieler_a, b: s.spieler_b, legsA: s.legs_a, legsB: s.legs_b }));
    berechnet.set(gruppe, {
      tabelle: gruppenTabelle(ids, bestaetigt, bullFuer(aktuellerBull, gruppe)),
      // Ohne ein bestätigtes Ergebnis in der Gruppe gibt es noch keinen Rang.
      hatErgebnis: bestaetigt.length > 0,
    });
  }

  // Im Finale: welche Plätze jede Finalgruppe belegt.
  const platzText = new Map();
  let platz = 1;
  for (const gruppe of alleGruppen.filter((g) => g.startsWith('Finale Rang'))) {
    const anzahl = berechnet.get(gruppe).tabelle.length;
    platzText.set(gruppe, anzahl === 1 ? `Platz ${platz}` : `Plätze ${platz}–${platz + anzahl - 1}`);
    platz += anzahl;
  }

  const gruppen = document.createElement('div');
  gruppen.className = 'gruppen';
  for (const gruppe of alleGruppen) {
    if ((nur && !nur.includes(gruppe)) || ohne.includes(gruppe)) continue;
    const { tabelle, hatErgebnis } = berechnet.get(gruppe);

    const block = document.createElement('div');
    block.className = 'gruppe';
    const titel = document.createElement('h3');
    titel.textContent = platzText.has(gruppe) ? `${gruppe} · ${platzText.get(gruppe)}` : gruppe;
    block.append(titel);

    const tabelleEl = document.createElement('table');
    const kopf = tabelleEl.createTHead().insertRow();
    for (const text of ['Platz', 'Spieler', 'Legs', 'Spiele']) {
      const th = document.createElement('th');
      th.textContent = text;
      kopf.append(th);
    }
    const body = tabelleEl.createTBody();
    for (const eintrag of tabelle) {
      const zeile = body.insertRow();
      if (eintrag.id === userId) zeile.className = 'ich-zeile';
      zeile.insertCell().textContent = hatErgebnis ? String(eintrag.rang) : '–';
      zeile.insertCell().textContent = namen.get(eintrag.id) ?? 'Unbekannt';
      zeile.insertCell().textContent = `${eintrag.legsGewonnen}:${eintrag.legsVerloren}`;
      zeile.insertCell().textContent = String(eintrag.spiele);
    }
    const wrap = document.createElement('div');
    wrap.className = 'tabelle-wrap';
    wrap.append(tabelleEl);
    block.append(wrap);
    if (bullFuer(aktuellerBull, gruppe)) {
      block.append(Object.assign(document.createElement('p'), {
        className: 'hinweis', textContent: 'Reihenfolge bei Gleichstand nach Ausbullen.',
      }));
    }
    gruppen.append(block);
  }
  bereich.append(gruppen);

  const alleBestaetigt = gruppenphase(spiele).every((s) => s.bestaetigt_von);
  const mehrereGruppen = new Set(gruppenphase(spiele).map((s) => s.group_name)).size >= 2;
  if (finale && mehrereGruppen && alleBestaetigt && !spiele.some(istFinale) && aktuellerTurniermodus === 'ko') {
    const finaleEl = document.createElement('div');
    finaleEl.className = 'finale';
    const titel = document.createElement('h3');
    titel.textContent = 'K.-o.-Baum (Vorschau)';
    finaleEl.append(titel);
    const liste = document.createElement('ul');
    try {
      for (const m of koBaum(koSetzliste(alleGruppen.map((g) => ({ gruppe: g, tabelle: berechnet.get(g).tabelle }))))) {
        if (!m.a || !m.b) continue;
        const li = document.createElement('li');
        li.textContent = `${koKurz(m.group)}: ${namen.get(m.a) ?? 'Unbekannt'} – ${namen.get(m.b) ?? 'Unbekannt'}`;
        liste.append(li);
      }
    } catch (e) {
      liste.append(Object.assign(document.createElement('li'), { textContent: e.message }));
    }
    finaleEl.append(liste);
    bereich.append(finaleEl);
  } else if (finale && mehrereGruppen && alleBestaetigt && !spiele.some(istFinale)) {
    const finaleEl = document.createElement('div');
    finaleEl.className = 'finale';
    const titel = document.createElement('h3');
    titel.textContent = 'Finale (Vorschau)';
    finaleEl.append(titel);
    const hinweis = document.createElement('p');
    hinweis.className = 'hinweis';
    hinweis.textContent = 'Alle Gruppenspiele sind bestätigt. Die Finalgruppen stehen fest, die Finalspiele sind noch nicht ausgelost.';
    finaleEl.append(hinweis);
    const liste = document.createElement('ul');
    const tabellen = alleGruppen.map((g) => berechnet.get(g).tabelle);
    finaleRangGruppen(tabellen).forEach((ids, index) => {
      const eintrag = document.createElement('li');
      const namenText = ids.map((id) => namen.get(id) ?? 'Unbekannt').join(', ');
      eintrag.textContent = `Finale Rang ${index + 1}: ${namenText || '–'}`;
      liste.append(eintrag);
    });
    finaleEl.append(liste);
    bereich.append(finaleEl);
  }
  return bereich;
}

// Welche Ansicht gilt, richtet sich nach der Adresse (#plan/<id> oder leer).
// Welche Seite gilt, richtet sich nach der Adresse:
// (leer) = Startseite, #termine = Terminseite, #plan/<id> und #verwaltung/<id> = Spielplan.
async function route() {
  if (!userId) return;
  const hash = window.location.hash;
  const plan = hash.match(/^#(plan|verwaltung|ergebnisse)\/([^/]+)(?:\/([a-z]+))?$/);
  const termine = hash === '#termine';
  const archiv = hash === '#archiv';
  const getraenke = hash === '#getraenke' || (hash === '#kasse' && adminModus);
  const spieler = hash === '#spieler' && adminModus;
  const startseite = !plan && !termine && !archiv && !getraenke && !spieler;

  $('profile').hidden = !startseite;
  $('profil').hidden = !startseite;
  $('start-nav').hidden = !startseite;
  $('abende').hidden = !termine;
  $('archiv').hidden = !archiv;
  $('getraenke').hidden = !getraenke;
  $('spieler').hidden = !spieler;
  $('plan').hidden = !plan;

  if (plan) {
    await zeichnePlan(plan[2], plan[1], plan[3] ?? null);
  } else if (termine) {
    await zeichneAbende();
  } else if (archiv) {
    await zeichneArchiv();
  } else if (spieler) {
    try {
      await spielerListe.zeichne();
    } catch (e) {
      $('spieler-status').textContent = fehlerText(e);
    }
  } else if (getraenke) {
    const kasse = hash === '#kasse';
    $('getraenke-titel').textContent = kasse ? 'Getränke-Kasse' : 'Theke';
    if (getraenkeAdresse !== hash) {
      getraenkeAdresse = hash;
      $('getraenke-inhalt').replaceChildren();
      getraenkeSeite.leereMeldung();
    }
    try {
      await getraenkeSeite.zeichne(kasse ? 'kasse' : 'mein');
    } catch (e) {
      $('getraenke-status').textContent = fehlerText(e);
    }
  }
}

// ---------- Spieler (Admin, seit 1.8.0) ----------
const spielerListe = spielerSeite({
  supabase, inhalt: $('spieler-inhalt'), fehlerText, zeitlimit,
  melde: (text) => { $('spieler-status').textContent = text; },
  // Fällige Löschungen stehen schon am Knopf auf der Startseite.
  beiAenderung: (d) => {
    const n = anzahlFaellig(d);
    $('nav-spieler').textContent = n > 0 ? `Spieler (${n} Löschung${n === 1 ? '' : 'en'} fällig)` : 'Spieler';
  },
});

// ---------- Getränke (seit 1.6.0) ----------
const getraenkeSeite = getraenkeSeiten({
  supabase, userId: () => userId, istAdmin: () => adminModus, inhalt: $('getraenke-inhalt'), status: $('getraenke-status'),
});
let getraenkeAdresse = '';
let getraenkeFrei = false;

// Knöpfe nur zeigen, wenn die Seite für dieses Konto freigeschaltet ist.
async function pruefeGetraenke() {
  const { data } = await supabase.rpc('getraenke_status').abortSignal(zeitlimit());
  getraenkeFrei = data?.frei === true;
  $('nav-getraenke').hidden = !getraenkeFrei;
  $('nav-kasse').hidden = !(getraenkeFrei && adminModus);
}

// Änderungen anderer Spieler live übernehmen (Supabase Realtime, RLS gilt weiterhin).
// Seit 1.4.2 abgesichert: Handys kappen die Verbindung im Ruhezustand. Darum
// (1) beim Aufwachen/Wiederkehren neu laden, (2) abgebrochene Verbindung neu aufbauen,
// (3) im Spielplan alle 20 s (bis 1.4.6: 60 s) nachsehen, ob sich etwas geändert hat (Sicherheitsnetz).
// Seit 1.4.7 vergleicht (3) mit dem gezeichneten Stand statt mit dem letzten Nachsehen.
let liveGestartet = false;
let liveKanal = null;
let liveNeuTimer = null;
let zeichneTimer = null;
let letzterStand = null;
const NACHSEHEN_SEKUNDEN = 20;

// Nicht neu zeichnen, während ein Finger auf dem Bildschirm liegt (seit 1.4.7): Sonst wird der Knopf
// unter dem Finger ausgetauscht und der Tipp geht verloren.
let fingerSeit = 0;
document.addEventListener('pointerdown', () => { fingerSeit = Date.now(); }, true);
for (const ende of ['pointerup', 'pointercancel']) {
  document.addEventListener(ende, () => { fingerSeit = 0; }, true);
}

function neuZeichnen() {
  clearTimeout(zeichneTimer);
  zeichneTimer = setTimeout(() => {
    if (fingerSeit && Date.now() - fingerSeit < 2000) {
      neuZeichnen();
      return;
    }
    // Die Kasse hat Eingabefelder und hängt nicht an diesen Tabellen: nicht mitten im Tippen neu zeichnen.
    if (userId && window.location.hash !== '#kasse') route().catch(() => {});
  }, 300);
}

function liveVerbinden() {
  clearTimeout(liveNeuTimer);
  if (liveKanal) {
    const alt = liveKanal;
    liveKanal = null;
    supabase.removeChannel(alt).catch(() => {});
  }
  const kanal = supabase
    .channel(`spielabend-${Date.now()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'matches' }, neuZeichnen)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'attendance' }, neuZeichnen)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'evenings' }, neuZeichnen)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'ausbullen' }, neuZeichnen);
  liveKanal = kanal;
  kanal.subscribe((status) => {
    if (kanal !== liveKanal) return; // alter Kanal, wurde bewusst ersetzt
    if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
      clearTimeout(liveNeuTimer);
      liveNeuTimer = setTimeout(liveVerbinden, 5000);
    }
  });
}

// Spielplan offen? Dann die ID des Abends aus der Adresse.
function offenerAbend() {
  const treffer = window.location.hash.match(/^#(plan|verwaltung|ergebnisse)\/([^/]+)/);
  return treffer ? treffer[2] : null;
}

// Sicherheitsnetz: kleiner Abruf, neu gezeichnet wird nur bei einer Änderung,
// damit aufgeklappte Bereiche und Eingaben nicht ohne Grund zurückspringen.
async function nachsehen() {
  if (!userId || document.visibilityState !== 'visible') return;
  const abendId = offenerAbend();
  if (!abendId) return;
  const signal = zeitlimit();
  const [spiele, abend, bull] = await Promise.all([
    supabase.from('matches')
      .select(SPIEL_AUSWAHL).eq('evening_id', abendId).abortSignal(signal),
    supabase.from('evenings').select(ABEND_AUSWAHL).eq('id', abendId).abortSignal(signal),
    supabase.from('ausbullen').select('group_name, player_id, rang').eq('evening_id', abendId).abortSignal(signal),
  ]);
  if (spiele.error || abend.error || bull.error) return;
  // letzterStand setzt zeichnePlan(). Scheitert das Neuzeichnen, fällt der Unterschied beim nächsten Mal wieder auf.
  if (standVon({ abendId, abend: abend.data[0] ?? null, spiele: spiele.data, bull: bull.data }) !== letzterStand) neuZeichnen();
}

function wiederDa() {
  if (!userId || document.visibilityState !== 'visible') return;
  if (!liveKanal || liveKanal.state !== 'joined') liveVerbinden();
  neuZeichnen();
}

function starteLiveAktualisierung() {
  if (liveGestartet) return;
  liveGestartet = true;
  liveVerbinden();
  document.addEventListener('visibilitychange', wiederDa);
  window.addEventListener('online', wiederDa);
  window.addEventListener('pageshow', (e) => { if (e.persisted) wiederDa(); });
  setInterval(() => { nachsehen().catch(() => {}); }, NACHSEHEN_SEKUNDEN * 1000);
}

// ---------- Auslosung (Admin) ----------

async function loseAus(abend, boards, gemeldet, gruppenWahl = null, rueckrunde = null, turniermodus = null) {
  if (!Number.isInteger(boards) || boards < 1) {
    statusZeile.textContent = 'Bitte eine Boards-Anzahl von mindestens 1 eintragen.';
    return;
  }
  statusZeile.textContent = 'Lose aus …';

  const { data: zusagen, error } = await supabase
    .from('attendance')
    .select('player_id, profiles(anzeigename)')
    .eq('evening_id', abend.id)
    .eq('status', 'zugesagt');
  if (error) {
    statusZeile.textContent = `Laden fehlgeschlagen: ${error.message}`;
    return;
  }

  const namen = new Map(zusagen.map((z) => [z.player_id, z.profiles?.anzeigename ?? 'Unbekannt']));

  let plan;
  try {
    plan = planEvening({ players: [...namen.keys()], boards, gruppen: gruppenWahl, rueckrunde, minutesPerSlot: minutenProRunde(abend) });
  } catch (e) {
    statusZeile.textContent = `Auslosung nicht möglich: ${e.message}`;
    return;
  }

  const frage = new Date(abend.anmeldeschluss) > new Date()
    ? `Die Anmeldung läuft noch bis ${zeitText(abend.anmeldeschluss)}. Trotzdem jetzt auslosen? Ein vorhandener Spielplan wird ersetzt.`
    : `Jetzt für ${namen.size} Spieler auslosen? Ein vorhandener Spielplan wird ersetzt.`;
  if (turniermodus === 'ko' && !KO_SPIELER.includes(namen.size)) {
    statusZeile.textContent = `Der K.-o.-Baum ist für 7 oder 8 Spieler gedacht, zugesagt haben ${namen.size}.`;
    return;
  }
  const gruppenText = plan.groups.map((g) => g.players.length).join('/') + (plan.rueckrunde ? ', Hin- und Rückrunde' : '')
    + (turniermodus === 'ko' ? ', danach K.-o.-Baum' : '');
  const dauerText = dauerTextAuslosung(abend, plan, namen.size, boards, turniermodus);
  if (!confirm(`Mit ${boards} Boards auslosen (gemeldet: ${gemeldet}). Gruppen ${gruppenText}, ${dauerText}.\n\n${frage}`)) {
    statusZeile.textContent = '';
    return;
  }

  const { error: fehlerBoards } = await supabase.from('evenings').update({ boards }).eq('id', abend.id);
  if (fehlerBoards) {
    statusZeile.textContent = `Boards nicht gespeichert: ${fehlerBoards.message}`;
    return;
  }

  const matches = plan.slots.flatMap((slot, i) =>
    slot.map((m, j) => ({ group: m.group, runde: m.round, slot: i + 1, board: m.board ?? j + 1, a: m.a, b: m.b })),
  );

  const { error: fehlerRpc } = await supabase.rpc('auslosen', { p_evening: abend.id, p_matches: matches, p_turniermodus: turniermodus });
  if (fehlerRpc) {
    statusZeile.textContent = `Auslosung fehlgeschlagen: ${fehlerRpc.message}`;
    return;
  }

  const gruppen = plan.groups
    .map((g) => `${g.name}: ${g.players.map((p) => namen.get(p)).join(', ')}`)
    .join(' · ');
  const hinweise = plan.warnings.join(' ');
  await zeichneAbende();
  $('abend-status').textContent =
    `Ausgelost: ${plan.matchCount} Spiele in ${plan.slots.length} Runden, ${dauerText}. ${gruppen}. ${hinweise}`.trim();
}

// Dauer für Rückfrage und Meldung beim Auslosen (seit 1.8.1): mit Finale bzw. K.-o.-Baum dieselbe
// Gesamtzahl wie in der Auswahlliste, dazu die Vorrunde allein.
function dauerTextAuslosung(abend, plan, spielerAnzahl, boards, turniermodus) {
  const wert = turniermodus === 'ko' ? 'ko' : `${plan.groups.length}-${plan.rueckrunde ? 'hr' : 'h'}`;
  let gesamt = null;
  try {
    gesamt = turnierModusMinuten({
      wert, players: spielerAnzahl, boards,
      minutesPerSlot: minutenProRunde(abend), minutesPerSlotFinale: minutenFinale(abend), minutesPerSlotKo: minutenKo(abend),
      minutesPerSlotP3: minutenP3(abend),
    });
  } catch {
    gesamt = null;
  }
  return gesamt && gesamt > plan.estimatedMinutes
    ? `Vorrunde ca. ${plan.estimatedMinutes} min, gesamt ca. ${gesamt} min`
    : `ca. ${plan.estimatedMinutes} min`;
}

// Markiert diesen Abend für die Leinwand. Ein anderer markierter Abend wird dabei abgelöst.
async function leinwandZeigen(abend) {
  const { error } = await supabase.rpc('leinwand_setzen', { p_evening: abend.id });
  if (error) {
    $('admin-meldung').textContent = `Markieren fehlgeschlagen: ${error.message}`;
    return;
  }
  await route();
  const ziel = document.getElementById('admin-meldung');
  if (ziel) ziel.textContent = 'Abend auf der Leinwand markiert. Die Leinwand zeigt ihn beim nächsten Aktualisieren (max. 8 s).';
}

// Abend werten: zählt für die Gesamtrangliste. Erst möglich, wenn alle Spiele bestätigt sind.
async function wertenAbend(abend) {
  if (!confirm('Abend werten? Er zählt dann für die Gesamtrangliste und verschwindet von der Startseite.')) return;
  const { error } = await supabase.from('evenings').update({ status: 'gewertet' }).eq('id', abend.id);
  if (error) {
    statusZeile.textContent = `Werten fehlgeschlagen: ${error.message}`;
    return;
  }
  await route();
  statusZeile.textContent = 'Abend gewertet.';
}

// Finale auslosen: je Rang eine Gruppe aus den Ergebnissen der Gruppenphase.
async function loseFinale(abend, spiele, boardsWahl = null) {
  const gruppenSpiele = gruppenphase(spiele);
  const tabellen = [...new Set(gruppenSpiele.map((s) => s.group_name))].sort().map((gruppe) => {
    const gs = gruppenSpiele.filter((s) => s.group_name === gruppe);
    const ids = [...new Set(gs.flatMap((s) => [s.spieler_a, s.spieler_b]))];
    return gruppenTabelle(ids, gs.map((s) => ({ a: s.spieler_a, b: s.spieler_b, legsA: s.legs_a, legsB: s.legs_b })),
      bullFuer(aktuellerBull, gruppe));
  });
  if (offeneGleichstaende(gruppenSpiele, aktuellerBull).length > 0) {
    statusZeile.textContent = 'Erst den Gleichstand in der Vorrunde ausbullen, dann das Finale auslosen.';
    return;
  }

  const { data: frisch, error: fehlerBoards } = await supabase
    .from('evenings')
    .select('boards')
    .eq('id', abend.id)
    .single();
  if (fehlerBoards) {
    statusZeile.textContent = `Laden fehlgeschlagen: ${fehlerBoards.message}`;
    return;
  }
  const boards = Number.isInteger(boardsWahl) && boardsWahl >= 1 ? boardsWahl : frisch.boards;
  if (!boards || boards < 1) {
    statusZeile.textContent = 'Die Boards sind nicht bestätigt. Erst am Abend auslosen, dann das Finale.';
    return;
  }

  let plan;
  try {
    plan = planFinale({ rankGroups: finaleRangGruppen(tabellen), boards, minutesPerSlot: minutenFinale(abend) });
  } catch (e) {
    statusZeile.textContent = `Finale nicht möglich: ${e.message}`;
    return;
  }
  if (plan.matchCount === 0) {
    statusZeile.textContent = 'Kein Finale nötig: Es gibt keine Finalgruppe mit mindestens zwei Spielern.';
    return;
  }

  const frage = spiele.some(istFinale)
    ? 'Das bestehende Finale wird ersetzt. Fortfahren?'
    : `Finale jetzt auslosen? ${plan.groups.length} Finalgruppen, ${plan.matchCount} Spiele an ${boards} Board(s), `
      + `${plan.slots.length} Runden. Das Spiel um Platz 1 kommt zum Schluss.`;
  if (!confirm(frage)) return;

  const matches = plan.slots.flatMap((slot, i) =>
    slot.map((m, j) => ({ group: m.group, runde: m.round, slot: i + 1, board: j + 1, a: m.a, b: m.b })),
  );
  const { error } = await supabase.rpc('finale_auslosen', { p_evening: abend.id, p_matches: matches });
  if (error) {
    statusZeile.textContent = `Finale-Auslosung fehlgeschlagen: ${error.message}`;
    return;
  }
  await route();
  statusZeile.textContent = `Finale ausgelost: ${plan.matchCount} Spiele in ${plan.slots.length} Runden.`;
}

// K.-o.-Baum auslosen (seit 1.4.0): Setzliste aus den beiden Vorrundentabellen, Viertelfinale überkreuz.
async function loseKo(abend, spiele, boards) {
  const gruppenSpiele = gruppenphase(spiele);
  if (offeneGleichstaende(gruppenSpiele, aktuellerBull).length > 0) {
    statusZeile.textContent = 'Erst den Gleichstand in der Vorrunde ausbullen, dann den K.-o.-Baum auslosen.';
    return;
  }
  if (!Number.isInteger(boards) || boards < 1) {
    statusZeile.textContent = 'Bitte eine Boards-Anzahl von mindestens 1 eintragen.';
    return;
  }
  const namen = new Map();
  for (const s of gruppenSpiele) {
    namen.set(s.spieler_a, s.a?.anzeigename ?? 'Unbekannt');
    namen.set(s.spieler_b, s.b?.anzeigename ?? 'Unbekannt');
  }
  const tabellen = [...new Set(gruppenSpiele.map((s) => s.group_name))].sort().map((gruppe) => {
    const gs = gruppenSpiele.filter((s) => s.group_name === gruppe);
    const ids = [...new Set(gs.flatMap((s) => [s.spieler_a, s.spieler_b]))];
    return {
      gruppe,
      tabelle: gruppenTabelle(ids, gs.map((s) => ({ a: s.spieler_a, b: s.spieler_b, legsA: s.legs_a, legsB: s.legs_b })),
        bullFuer(aktuellerBull, gruppe)),
    };
  });
  let baum;
  try {
    baum = koBaum(koSetzliste(tabellen), boards);
  } catch (e) {
    statusZeile.textContent = `K.-o.-Baum nicht möglich: ${e.message}`;
    return;
  }
  const vf = baum.filter((m) => m.a && m.b && m.group.includes('Viertelfinale'))
    .map((m) => `${koKurz(m.group)}: ${namen.get(m.a)} – ${namen.get(m.b)}`).join('\n');
  const freilos = baum.find((m) => m.group.includes('Halbfinale') && m.a);
  const frage = `K.-o.-Baum jetzt auslosen? ${baum.length} Spiele an ${boards} Board(s).\n\n${vf}`
    + (freilos ? `\n${namen.get(freilos.a)}: Freilos, direkt im Halbfinale.` : '');
  if (!confirm(frage)) return;
  const { error } = await supabase.rpc('ko_auslosen', {
    p_evening: abend.id,
    p_matches: baum.map((m) => ({ group: m.group, reihe: m.reihe, board: m.board, a: m.a, b: m.b, quelle_a: m.quelle_a, quelle_b: m.quelle_b })),
  });
  if (error) {
    statusZeile.textContent = `K.-o.-Auslosung fehlgeschlagen: ${error.message}`;
    return;
  }
  await route();
  statusZeile.textContent = `K.-o.-Baum ausgelost: ${baum.length} Spiele.`;
}

// ---------- Termine als Kalenderdatei ----------
// Lädt alle künftigen Termine, für die der Spieler zugesagt hat, als eine .ics-Datei.
async function ladeKalender() {
  const hinweis = $('kalender-hinweis');
  hinweis.textContent = '';
  try {
    const { abende, teilnahmen } = await ladeAbende();
    const zugesagt = new Set(
      teilnahmen.filter((t) => t.player_id === userId && t.status === 'zugesagt').map((t) => t.evening_id),
    );
    const termine = abende.filter((a) =>
      zugesagt.has(a.id) && a.status !== 'abgesagt' && a.status !== 'gewertet' && new Date(a.beginn_at) > new Date(),
    );
    if (termine.length === 0) {
      hinweis.textContent = 'Du hast gerade keine zugesagten Termine.';
      return;
    }
    const ics = buildIcsKalender(termine.map((a) => ({
      uid: `${a.id}@siedler180`,
      localDate: a.datum,
      localTime: a.beginn.slice(0, 5),
      durationMinutes: a.zielzeit_min ?? 120,
      summary: 'Siedler180',
      location: a.ort ?? 'Siedlerkeller',
      description: 'Spielabend',
    })));
    const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'siedler180-termine.ics';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    hinweis.textContent = `${termine.length} Termin(e) als Kalenderdatei geladen.`;
  } catch (e) {
    hinweis.textContent = `Kalenderdatei nicht möglich: ${e.message}`;
  }
}
$('termine-kalender').addEventListener('click', ladeKalender);

$('termin-anlegen').addEventListener('submit', async (e) => {
  e.preventDefault();
  const daten = {
    p_datum: $('t-datum').value,
    p_beginn: $('t-beginn').value,
    p_ort: $('t-ort').value,
    p_boards: Number($('t-boards').value),
  };
  const { error } = await supabase.rpc('termin_anlegen', daten);
  if (error) {
    statusZeile.textContent = `Termin nicht angelegt: ${error.message}`;
    return;
  }
  e.target.reset();
  $('t-beginn').value = '19:30';
  $('t-ort').value = 'Siedlerkeller';
  $('t-boards').value = '3';
  await zeichneAbende();
  statusZeile.textContent = 'Termin angelegt.';
});

// ---------- Archiv: eigene gewertete Abende ----------
// Leg-Quote (seit 1.4.7): gewonnene durch gespielte Legs in ganzen Prozent.
function quoteText(gewonnen, verloren) {
  const gespielt = gewonnen + verloren;
  return gespielt > 0 ? `${Math.round((gewonnen / gespielt) * 100)} %` : '–';
}

const zeichneSpielstaerke = spielstaerkeAbschnitt({ supabase, userId: () => userId, fehlerText, zeitlimit });

async function zeichneArchiv() {
  // Die Spielstärke (seit 1.7.0) darf das Archiv nicht aufhalten: Sie meldet Fehler im eigenen Abschnitt.
  const [{ abende, spiele, bull }, staerke] = await Promise.all([ladeAbende(), zeichneSpielstaerke()]);
  const zeilen = [];
  let summeGew = 0;
  let summeVerl = 0;
  for (const abend of abende.filter((a) => a.status === 'gewertet').sort((a, b) => b.beginn_at.localeCompare(a.beginn_at))) {
    const eigene = spiele.filter((s) => s.evening_id === abend.id);
    if (!eigene.some((s) => s.spieler_a === userId || s.spieler_b === userId)) continue;
    const platz = abendPlaetze(eigene, bull
      .filter((b) => b.evening_id === abend.id)
      .map((b) => ({ group_name: b.group_name, spieler: b.player_id, rang: b.rang })));
    const ich = platz.zeilen.find((z) => z.id === userId);
    if (!ich) continue;
    summeGew += ich.legsGewonnen;
    summeVerl += ich.legsVerloren;
    zeilen.push([
      new Date(abend.beginn_at).toLocaleDateString('de-DE', {
        weekday: 'short', day: '2-digit', month: '2-digit', year: '2-digit', timeZone: 'Europe/Berlin',
      }),
      `${ich.rang}. von ${platz.zeilen.length}`,
      `${ich.legsGewonnen}:${ich.legsVerloren}`,
      String(ich.spiele),
      quoteText(ich.legsGewonnen, ich.legsVerloren),
    ]);
  }
  const liste = $('archiv-liste');
  if (zeilen.length === 0) {
    liste.replaceChildren(Object.assign(document.createElement('p'), {
      className: 'hinweis', textContent: 'Noch keine gewerteten Abende mit dir.',
    }));
    return;
  }
  const tabelleEl = document.createElement('table');
  tabelleEl.className = 'archiv-tabelle';
  const kopf = tabelleEl.createTHead().insertRow();
  ['Abend', 'Platz', 'Legs', 'Spiele', 'Quote'].forEach((text, i) => {
    const th = document.createElement('th');
    th.textContent = text;
    if (i > 0) th.className = 'zahl';
    kopf.append(th);
  });
  const body = tabelleEl.createTBody();
  for (const z of zeilen) {
    const tr = body.insertRow();
    z.forEach((wert, i) => {
      const td = tr.insertCell();
      td.textContent = wert;
      if (i > 0) td.className = 'zahl';
      if (i === 1) td.classList.add('platz');
    });
  }
  const wrap = document.createElement('div');
  wrap.className = 'tabelle-wrap';
  wrap.append(tabelleEl);
  const summe = document.createElement('p');
  summe.className = 'hinweis';
  summe.textContent = `${zeilen.length === 1 ? '1 Abend' : `${zeilen.length} Abende`}, insgesamt ${summeGew} von ${summeGew + summeVerl} Legs gewonnen · Quote ${quoteText(summeGew, summeVerl)}.`;
  liste.replaceChildren(wrap, summe, staerke);
}

// ---------- Schnellzugriff auf der Startseite ----------
$('nav-archiv').addEventListener('click', () => {
  window.location.hash = 'archiv';
});
$('archiv-zurueck').addEventListener('click', () => {
  history.pushState('', document.title, window.location.pathname + window.location.search);
  route().catch(() => {});
});
$('nav-termine').addEventListener('click', () => {
  window.location.hash = 'termine';
});
$('termine-zurueck').addEventListener('click', () => {
  history.pushState('', document.title, window.location.pathname + window.location.search);
  route().catch(() => {});
});
$('nav-getraenke').addEventListener('click', () => { window.location.hash = 'getraenke'; });
$('nav-kasse').addEventListener('click', () => { window.location.hash = 'kasse'; });
$('nav-spieler').addEventListener('click', () => { window.location.hash = 'spieler'; });
$('spieler-zurueck').addEventListener('click', () => {
  $('spieler-status').textContent = '';
  history.pushState('', document.title, window.location.pathname + window.location.search);
  route().catch(() => {});
});
$('getraenke-zurueck').addEventListener('click', () => {
  getraenkeAdresse = '';
  history.pushState('', document.title, window.location.pathname + window.location.search);
  route().catch(() => {});
  pruefeGetraenke().catch(() => {});
});
$('nav-profil').addEventListener('click', () => {
  $('profil').open = true;
  $('profil').scrollIntoView({ behavior: 'smooth' });
});

// ---------- Leinwand in eigenem Fenster ----------
$('leinwand-knopf').addEventListener('click', () => {
  window.open('leinwand.html?v=65', 'siedler180-leinwand');
});

// ---------- Ranglisten in eigenem Fenster ----------
$('rangliste-knopf').addEventListener('click', () => {
  window.open('rangliste.html?v=63', 'siedler180-rangliste');
});

// ---------- Admin: zurücksetzen und absagen ----------

async function spielplanZuruecksetzen(abend) {
  const { count, error: fehlerZaehlen } = await supabase
    .from('matches')
    .select('id', { count: 'exact', head: true })
    .eq('evening_id', abend.id)
    .not('legs_a', 'is', null);
  if (fehlerZaehlen) {
    statusZeile.textContent = `Prüfen fehlgeschlagen: ${fehlerZaehlen.message}`;
    return;
  }

  const frage = count > 0
    ? `Achtung: ${count} eingetragene Ergebnisse werden mit dem Spielplan gelöscht. Wirklich zurücksetzen?`
    : 'Spielplan dieses Abends löschen? Danach kannst du neu auslosen.';
  if (!confirm(frage)) return;

  const { error } = await supabase.from('matches').delete().eq('evening_id', abend.id);
  if (error) {
    statusZeile.textContent = `Zurücksetzen fehlgeschlagen: ${error.message}`;
    return;
  }
  // Mit dem Spielplan fallen auch vorzeitiges Ende und die Startzeiten der Zeitmessung weg.
  await supabase.from('evenings')
    .update({ vorzeitig_beendet_am: null, ausgelost_am: null, spielbeginn_am: null })
    .eq('id', abend.id);
  await zeichneAbende();
  statusZeile.textContent = 'Spielplan gelöscht.';
}

async function abendAbsagen(abend) {
  if (!confirm('Abend absagen? Er verschwindet für alle aus der Liste. Teilnahmen bleiben gespeichert.')) return;

  const { error } = await supabase
    .from('evenings')
    .update({ status: 'abgesagt' })
    .eq('id', abend.id);
  if (error) {
    statusZeile.textContent = `Absagen fehlgeschlagen: ${error.message}`;
    return;
  }
  await zeichneAbende();
  statusZeile.textContent = 'Abend abgesagt.';
}

async function abendWiederoeffnen(abend) {
  const { error } = await supabase
    .from('evenings')
    .update({ status: 'offen' })
    .eq('id', abend.id);
  if (error) {
    statusZeile.textContent = `Wiederöffnen fehlgeschlagen: ${error.message}`;
    return;
  }
  await zeichneAbende();
  statusZeile.textContent = 'Abend wieder geöffnet.';
}

async function setzeTeilnahme(evening_id, status, items = null) {
  statusZeile.textContent = '';
  // Equipment wird nur mit "Nur Equipment" gesetzt. Bei anderen Statuswechseln bleibt die Liste erhalten.
  const daten = { evening_id, player_id: userId, status, updated_at: new Date().toISOString() };
  if (status === 'nur_equipment') {
    daten.equipment_items = items;
    daten.equipment = equipmentText(items);
  }
  const { error } = await supabase
    .from('attendance')
    .upsert(daten, { onConflict: 'evening_id,player_id' });
  if (error) {
    if (error.message.includes('row-level security')) {
      statusZeile.textContent = 'Die Anmeldung ist für diesen Abend geschlossen.';
    } else if (error.message.includes('Absage nicht mehr möglich')) {
      statusZeile.textContent = 'Absage nicht mehr möglich: an diesem Abend liegen bereits Ergebnisse vor.';
    } else {
      statusZeile.textContent = `Speichern fehlgeschlagen: ${error.message}`;
    }
    return;
  }
  equipmentOffenFuer = null;
  await zeichneAbende();
  statusZeile.textContent = 'Gespeichert.';
}

// Seit 1.4.2 über die Datenbankfunktion mitbringen_setzen: geht auch nach dem Anmeldeschluss
// und ändert nur das Mitbringen, nie die Zu- oder Absage. Ihre Fehlermeldungen sind deutsch.
async function speichereMitbringen(evening_id, items) {
  const { error } = await supabase.rpc('mitbringen_setzen', {
    p_evening: evening_id, p_items: items, p_text: equipmentText(items) || null,
  });
  if (error) {
    statusZeile.textContent = /row-level security|permission denied/i.test(error.message)
      ? 'Speichern nicht möglich: keine Berechtigung. Bitte neu anmelden.'
      : `Nicht gespeichert: ${error.message}`;
    return;
  }
  equipmentOffenFuer = null;
  await zeichneAbende();
  statusZeile.textContent = 'Gespeichert.';
}

// ---------- Oberfläche ----------

async function aktualisiereOberflaeche(session) {
  fehler('');
  if (!session) {
    userId = null;
    zeige('login');
    return;
  }
  userId = session.user.id;
  zeige('profile');
  try {
    const profil = await ladeProfil(userId);
    zeigeAlias(profil.anzeigename, profil.rangliste_optin);
    ladeAvatare().catch(() => {});
    adminModus = await istAdmin();
    $('admin-hinweis').hidden = !adminModus;
    pruefeGetraenke().catch(() => {});
    $('nav-spieler').hidden = !adminModus;
    if (adminModus) spielerListe.lade().catch(() => {});
    await route();
    starteLiveAktualisierung();
  } catch (e) {
    fehler(`Daten konnten nicht geladen werden: ${e.message}`);
  }
}

// Anmeldung: Die Mail enthält einen Code und einen Link. Der Code funktioniert in jedem Fenster und
// auch in der App auf dem iPhone-Home-Bildschirm, der Link öffnet dagegen den Standardbrowser.
let anmeldeEmail = '';

$('login-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const email = $('email').value.trim();
  $('login-status').textContent = 'Sende Code …';
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: window.location.href.split('#')[0] },
  });
  if (error) {
    $('login-status').textContent = `Fehler: ${error.message}`;
    return;
  }
  anmeldeEmail = email;
  $('code-form').hidden = false;
  $('code').value = '';
  $('code').focus();
  $('login-status').textContent =
    `Code an ${email} geschickt. Keine Mail? Spam-Ordner prüfen oder in einer Minute erneut senden.`;
});

$('code-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const token = $('code').value.replace(/\s+/g, '');
  if (!/^[0-9]{6,10}$/.test(token)) {
    $('login-status').textContent = 'Bitte den Code aus der E-Mail eingeben (nur Ziffern).';
    return;
  }
  $('login-status').textContent = 'Prüfe Code …';
  const { error } = await supabase.auth.verifyOtp({ email: anmeldeEmail, token, type: 'email' });
  if (error) {
    $('login-status').textContent = 'Der Code stimmt nicht oder ist abgelaufen. Bitte neu senden.';
    return;
  }
  $('login-status').textContent = '';
  $('code-form').hidden = true;
});

$('alias-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const alias = $('alias').value.trim().replace(/\s+/g, ' ');
  $('alias-status').textContent = '';

  if (!ALIAS_REGEL.test(alias)) {
    $('alias-status').textContent = 'Der Name passt nicht: 2 bis 20 Zeichen, nur Buchstaben, Ziffern, Leerzeichen, Punkt, Bindestrich oder Unterstrich.';
    return;
  }

  const optin = $('rangliste-optin').checked;
  const werte = { anzeigename: alias, rangliste_optin: optin };
  // Zeitpunkt der Zustimmung festhalten; beim Zurücknehmen löschen.
  if (optin && !meinOptin) werte.einwilligung_am = new Date().toISOString();
  if (!optin) werte.einwilligung_am = null;
  const { error } = await supabase
    .from('profiles')
    .update(werte)
    .eq('id', userId);

  if (error) {
    $('alias-status').textContent = error.code === '23505'
      ? 'Dieser Name ist schon vergeben. Bitte wähle einen anderen.'
      : `Speichern fehlgeschlagen: ${error.message}`;
    return;
  }
  zeigeAlias(alias, optin);
  $('alias-status').textContent = 'Gespeichert.';
});

avatarSchmuckNeu = starteAvatarSchmuck($('app'), (name) => avatarNachName.get(name) ?? null);

$('avatar-datei').addEventListener('change', async (ev) => {
  const datei = ev.target.files?.[0];
  $('avatar-status').textContent = '';
  if (!datei) return;
  try {
    avatarNeu = await bildVerkleinern(datei);
    $('avatar-status').textContent = 'Vorschau. Mit „Bild speichern“ übernehmen.';
  } catch (e) {
    avatarNeu = null;
    $('avatar-status').textContent = e.message;
  }
  zeigeMeinAvatar();
});

$('avatar-speichern').addEventListener('click', async () => {
  if (!avatarNeu) return;
  if (!meinAlias) {
    $('avatar-status').textContent = 'Bitte zuerst einen Spielernamen speichern.';
    return;
  }
  const { error } = await supabase.from('profiles').update({ avatar: avatarNeu }).eq('id', userId);
  if (error) {
    $('avatar-status').textContent = `Bild nicht gespeichert: ${error.message}`;
    return;
  }
  avatarNeu = null;
  $('avatar-datei').value = '';
  $('avatar-status').textContent = 'Bild gespeichert.';
  await ladeAvatare();
});

$('avatar-entfernen').addEventListener('click', async () => {
  if (!confirm('Profilbild entfernen?')) return;
  const { error } = await supabase.from('profiles').update({ avatar: null }).eq('id', userId);
  if (error) {
    $('avatar-status').textContent = `Entfernen fehlgeschlagen: ${error.message}`;
    return;
  }
  $('avatar-status').textContent = 'Bild entfernt.';
  // Schon gezeichnete Bilder verschwinden beim nächsten Neuzeichnen.
  await ladeAvatare();
  await route();
});

$('optin-ja').addEventListener('click', async () => {
  // Ohne Spielernamen erst den Namen wählen lassen; das Häkchen ist dort schon gesetzt.
  if (!meinAlias) {
    $('profil').open = true;
    $('rangliste-optin').checked = true;
    $('alias').focus();
    $('alias-status').textContent = 'Bitte zuerst einen Spielernamen wählen und speichern.';
    return;
  }
  const { error } = await supabase
    .from('profiles')
    .update({ rangliste_optin: true, einwilligung_am: new Date().toISOString() })
    .eq('id', userId);
  if (error) {
    $('optin-status').textContent = `Zustimmung nicht gespeichert: ${error.message}`;
    return;
  }
  zeigeAlias(meinAlias, true);
  $('optin-status').textContent = 'Danke! Du erscheinst jetzt mit deinem Spielernamen in der Rangliste. Ändern kannst du das unter „Profil und Spielername“.';
});

$('logout').addEventListener('click', async () => {
  await supabase.auth.signOut();
});

supabase.auth.onAuthStateChange((_event, session) => {
  aktualisiereOberflaeche(session);
});

$('plan-zurueck').addEventListener('click', () => {
  history.pushState('', document.title, window.location.pathname + window.location.search);
  if (userId) route().catch(() => {});
});

window.addEventListener('hashchange', () => {
  if (userId) route().catch(() => {});
});

const { data: { session } } = await supabase.auth.getSession();
aktualisiereOberflaeche(session);
