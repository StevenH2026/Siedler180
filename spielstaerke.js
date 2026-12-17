// Abschnitt „Spielstärke“ in „Mein Archiv“ (seit 1.7.0). Sichtbar nur für den Spieler selbst, abschaltbar.
import { SICHER_AB, auswertung, linie, mitVorzeichen } from './src/spielstaerke.js?v=1';

const el = (tag, klasse = '', text = null) => {
  const e = document.createElement(tag);
  if (klasse) e.className = klasse;
  if (text !== null) e.textContent = text;
  return e;
};
const svg = (tag, werte, text = null) => {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, w] of Object.entries(werte)) e.setAttribute(k, w);
  if (text !== null) e.textContent = text;
  return e;
};
const tag = (iso) => new Date(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit', timeZone: 'Europe/Berlin' });

function bild(verlauf) {
  const breite = 320;
  const hoehe = 150;
  const l = linie(verlauf, { breite, hoehe, links: 34, rand: 10 });
  const s = svg('svg', { viewBox: `0 0 ${breite} ${hoehe}`, class: 'staerke-bild', role: 'img', 'aria-label': `Verlauf der Spielstärke über ${verlauf.length} Spiele, von 1000 auf ${verlauf.at(-1).wert}` });
  s.append(svg('line', { x1: 34, x2: breite, y1: l.startY, y2: l.startY, class: 'start' }));
  // Beschriftung: Start, höchster und niedrigster Wert, ohne Überlappung.
  const marken = [1000];
  for (const w of [l.max, l.min]) if (marken.every((x) => Math.abs(l.y(x) - l.y(w)) >= 13)) marken.push(w);
  for (const w of marken) s.append(svg('text', { x: 0, y: l.y(w) + 4 }, String(w)));
  // Trennlinie zwischen den Abenden
  l.punkte.forEach((p, i) => {
    const vor = l.punkte[i - 1];
    if (i > 1 && p.abend !== vor.abend) s.append(svg('line', { x1: (p.x + vor.x) / 2, x2: (p.x + vor.x) / 2, y1: 4, y2: hoehe - 4, class: 'abend' }));
  });
  s.append(svg('polyline', { points: l.punkte.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ') }));
  const r = verlauf.length > 60 ? 2 : 4;
  for (const p of l.punkte.slice(1)) s.append(svg('circle', { cx: p.x.toFixed(1), cy: p.y.toFixed(1), r, class: p.sieg ? 'sieg' : 'niederlage' }));
  return s;
}

// Erklärung ohne Formeln. Die Zahlen im Beispiel sind mit den Regeln der Datenbankfunktion gerechnet.
function erklaerung(offen, merke) {
  const d = el('details', 'staerke-erklaerung');
  d.open = offen;
  d.addEventListener('toggle', () => merke(d.open));
  d.append(el('summary', '', 'Was bedeutet die Zahl?'));
  const liste = el('ul');
  for (const [fett, text] of [
    ['Alle starten bei 1000.', ' Gewinnst du, steigt deine Zahl. Verlierst du, sinkt sie.'],
    ['Der Gegner zählt mit.', ' Ein Sieg gegen einen Stärkeren bringt viel, gegen einen Schwächeren wenig. Eine Niederlage gegen einen Stärkeren kostet dafür nur wenig.'],
    ['Deutlich zählt mehr.', ' Ein 2:0 bewegt die Zahl etwas mehr als ein 2:1, nach oben wie nach unten.'],
    ['Am Anfang springt sie.', ' In deinen ersten 10 Spielen ändert sich die Zahl stärker, damit sie schnell zu dir passt. Danach wird sie ruhiger.'],
    ['Jedes Spiel zählt gleich,', ' egal ob Vorrunde, K.-o.-Runde oder Finale.'],
    ['Pausen kosten nichts.', ' Wenn du fehlst, bleibt deine Zahl stehen.'],
  ]) {
    const li = el('li');
    li.append(el('strong', '', fett), text);
    liste.append(li);
  }
  d.append(liste, el('p', '', 'Beispiel: Du stehst bei 1000, hast noch keine 10 Spiele, und es geht 2:1 aus.'));
  const t = el('table', 'archiv-tabelle');
  const k = t.createTHead().insertRow();
  ['Dein Gegner', 'Sieg', 'Niederlage'].forEach((x, i) => k.append(el('th', i ? 'zahl' : '', x)));
  const b = t.createTBody();
  for (const z of [['stärker (1200)', '+30', '−10'], ['gleich stark (1000)', '+20', '−20'], ['schwächer (800)', '+10', '−30']]) {
    const r = b.insertRow();
    z.forEach((x, i) => { const c = r.insertCell(); c.textContent = x; if (i) c.className = 'zahl'; });
  }
  d.append(t, el('p', '', 'Zum Einordnen: Liegt jemand 100 Punkte vor dir, gewinnt er ungefähr 6 von 10 Spielen gegen dich. Bei 200 Punkten sind es 7 bis 8 von 10.'),
    el('p', '', 'Eine Zahl unter 1000 ist völlig normal. Es können nicht alle darüber liegen.'));
  return d;
}

/**
 * @param {{supabase, userId: () => string|null, fehlerText: Function, zeitlimit: Function}} o
 * @returns {() => Promise<HTMLElement>} lädt und zeichnet den Abschnitt; tauscht sich beim Ein- und Abschalten selbst aus
 */
export function spielstaerkeAbschnitt({ supabase, userId, fehlerText, zeitlimit }) {
  let erklaerungOffen = false;

  async function zeichne() {
    const s = el('section', 'abend staerke');
    s.append(el('h3', '', 'Spielstärke'));
    const { data, error } = await supabase.rpc('spielstaerke_mein').abortSignal(zeitlimit());
    if (error) {
      s.append(el('p', 'hinweis', `Gerade nicht verfügbar. ${fehlerText(error)}`));
      return s;
    }
    const meldung = el('p', 'hinweis');
    meldung.setAttribute('role', 'status');
    const schalter = (text, aktion) => {
      const k = el('button', 'sekundaer', text);
      k.type = 'button';
      k.addEventListener('click', async () => {
        k.disabled = true;
        const { error: f } = await aktion();
        if (f && f.code !== '23505') { // 23505: war schon abgeschaltet (anderes Gerät)
          meldung.textContent = `Nicht gespeichert: ${fehlerText(f)}`;
          k.disabled = false;
          return;
        }
        s.replaceWith(await zeichne());
      });
      return k;
    };

    if (data.aus) {
      s.append(el('p', 'hinweis', 'Du hast die Spielstärke abgeschaltet. Für dich wird keine Zahl berechnet. Schaltest du sie wieder ein, ist sie sofort vollständig da.'),
        schalter('Spielstärke wieder einschalten', () => supabase.from('spielstaerke_aus').delete().eq('user_id', userId()).abortSignal(zeitlimit())), meldung);
      return s;
    }

    const a = auswertung(data.verlauf);
    if (!a) {
      s.append(el('p', 'hinweis', 'Deine Spielstärke erscheint nach deinem ersten gewerteten Abend.'));
    } else {
      const letzter = a.abende.at(-1);
      s.append(el('p', 'staerke-wert', String(a.wert)),
        el('p', '', `Letzter Abend (${tag(letzter.beginn_at)}): ${mitVorzeichen(letzter.aenderung)}`));
      if (a.spiele < SICHER_AB) {
        s.append(el('p', 'staerke-vorlaeufig', `Noch wacklig: Das beruht auf ${a.spiele} ${a.spiele === 1 ? 'Spiel' : 'Spielen'}. Aussagekräftig wird die Zahl ab etwa ${SICHER_AB}.`));
      }
      s.append(bild(data.verlauf));
      const legende = el('p', 'hinweis staerke-legende');
      legende.append(el('span', 'punkt sieg'), 'Sieg ', el('span', 'punkt niederlage'), 'Niederlage · gestrichelt: Start bei 1000');
      s.append(legende);
      const t = el('table', 'archiv-tabelle');
      const k = t.createTHead().insertRow();
      ['Abend', 'Siege', 'Änderung', 'Stand'].forEach((x, i) => k.append(el('th', i ? 'zahl' : '', x)));
      const b = t.createTBody();
      for (const z of a.abende.slice().reverse()) {
        const r = b.insertRow();
        [tag(z.beginn_at), `${z.siege} von ${z.spiele}`, mitVorzeichen(z.aenderung), String(z.wert)].forEach((x, i) => { const c = r.insertCell(); c.textContent = x; if (i) c.className = 'zahl'; });
      }
      s.append(t);
    }
    s.append(erklaerung(erklaerungOffen, (o) => { erklaerungOffen = o; }),
      el('p', 'hinweis', 'Deine Zahl siehst nur du. Sie steht in keiner Rangliste und nicht auf der Leinwand. Schaltest du sie ab, wird für dich nichts mehr berechnet. Deine Ergebnisse zählen für deine Gegner weiter.'),
      schalter('Spielstärke abschalten', () => supabase.from('spielstaerke_aus').insert({ user_id: userId() }).abortSignal(zeitlimit())), meldung);
    return s;
  }
  return zeichne;
}
