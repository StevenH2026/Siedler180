// Profilbilder (seit 1.3.0): klein gerechnetes JPEG als Data-URL in profiles.avatar.
// Die Bilder erscheinen automatisch überall, wo ein Spielername allein in einem Element steht
// (z. B. Tabellenzelle) oder als Paarung „Name – Name“. Gesteuert über einen MutationObserver,
// damit nicht jede Stelle im Code einzeln angepasst werden muss.

export const AVATAR_GROESSE = 160; // Pixel, quadratisch
export const AVATAR_MAX_ZEICHEN = 60000; // muss zur Datenbank-Regel profiles_avatar_check passen

// Zerlegt einen Text in Namensteile, wenn er genau ein bekannter Name oder eine Paarung ist.
// Rückgabe: null (nichts zu tun) oder Array aus {name} und {text}.
export function namensTeile(text, hatBild) {
  const t = (text ?? '').trim();
  if (!t) return null;
  if (hatBild(t)) return [{ name: t }];
  // Paarung, auch mit Vorsatz („VF1: “, „Danach: “) und Zusatz in Klammern („(wartet auf …)“), seit 1.4.4.
  const m = t.match(/^(?:(.+?: ))?(.+?) – (.+?)( \(.+\))?$/);
  if (m && (hatBild(m[2]) || hatBild(m[3]))) {
    return [
      ...(m[1] ? [{ text: m[1] }] : []),
      { name: m[2] }, { text: ' – ' }, { name: m[3] },
      ...(m[4] ? [{ text: m[4] }] : []),
    ];
  }
  return null;
}

const ZIELE = 'td, strong, .paarung, li, h3, h4, span, p, div.name';
const UEBERSPRINGEN = 'option, select, input, textarea, button, .avatar-name, .kein-avatar, title';

function schmuecke(el, bildFuer) {
  if (el.dataset.avatar === '1' || el.children.length > 0 || el.closest(UEBERSPRINGEN)) return;
  const teile = namensTeile(el.textContent, (n) => Boolean(bildFuer(n)));
  if (!teile) return;
  el.dataset.avatar = '1';
  el.textContent = '';
  for (const teil of teile) {
    if (teil.text) {
      el.append(teil.text);
      continue;
    }
    const chip = document.createElement('span');
    chip.className = 'avatar-name';
    const src = bildFuer(teil.name);
    if (src) {
      const img = document.createElement('img');
      img.className = 'avatar';
      img.alt = '';
      img.src = src;
      chip.append(img);
    }
    chip.append(teil.name);
    el.append(chip);
  }
}

function durchgehen(wurzel, bildFuer) {
  if (!(wurzel instanceof Element)) return;
  if (wurzel.matches(ZIELE)) schmuecke(wurzel, bildFuer);
  for (const el of wurzel.querySelectorAll(ZIELE)) schmuecke(el, bildFuer);
}

/**
 * Beobachtet `wurzel` und versieht neu gezeichnete Spielernamen mit Profilbild.
 * @param {Element} wurzel
 * @param {(name: string) => string|null} bildFuer  liefert die Data-URL zum Namen oder null
 * @returns {() => void} erneut durchgehen (z. B. nachdem neue Bilder geladen wurden)
 */
export function starteAvatarSchmuck(wurzel, bildFuer) {
  const beobachter = new MutationObserver((aenderungen) => {
    for (const a of aenderungen) {
      for (const n of a.addedNodes) {
        if (n.nodeType === Node.TEXT_NODE && n.parentElement) durchgehen(n.parentElement, bildFuer);
        else durchgehen(n, bildFuer);
      }
    }
  });
  beobachter.observe(wurzel, { childList: true, subtree: true });
  durchgehen(wurzel, bildFuer);
  return () => durchgehen(wurzel, bildFuer);
}

// Bild aus einer Datei laden, mittig quadratisch zuschneiden und als JPEG-Data-URL liefern.
export async function bildVerkleinern(datei, groesse = AVATAR_GROESSE) {
  const url = URL.createObjectURL(datei);
  try {
    const img = await new Promise((ok, fehler) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => fehler(new Error('Das Bild konnte nicht gelesen werden.'));
      i.src = url;
    });
    const seite = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = groesse;
    canvas.height = groesse;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, (img.naturalWidth - seite) / 2, (img.naturalHeight - seite) / 2, seite, seite, 0, 0, groesse, groesse);
    for (const qualitaet of [0.85, 0.7, 0.55]) {
      const daten = canvas.toDataURL('image/jpeg', qualitaet);
      if (daten.length <= AVATAR_MAX_ZEICHEN) return daten;
    }
    throw new Error('Das Bild ist zu groß. Bitte ein anderes wählen.');
  } finally {
    URL.revokeObjectURL(url);
  }
}
