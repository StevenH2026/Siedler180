// Datensicherung vor einer Löschung (seit 1.8.0). Reine Funktionen.
export const SICHERUNG_GILT_MS = 30 * 60 * 1000;

const TABELLEN = ['auth_users', 'profiles', 'contacts', 'admins', 'evenings', 'attendance', 'matches', 'ausbullen',
  'getraenke', 'getraenk_buchungen', 'getraenk_zahlungen', 'getraenke_einstellung', 'spielstaerke_aus'];

const teile = (d) => d.toLocaleString('sv-SE', { timeZone: 'Europe/Berlin' }); // JJJJ-MM-TT HH:MM:SS

/** sicherung-2028-01-05-1830-vor-Loeschung.json: mit Uhrzeit, damit keine Sicherung des Tages überschrieben wird. */
export function dateiname(d) {
  const [tag, zeit] = teile(d).split(' ');
  return `sicherung-${tag}-${zeit.slice(0, 5).replace(':', '')}-vor-Loeschung.json`;
}

/** Sicherungen werden laut Datenschutzerklärung nach 6 Monaten gelöscht: TT.MM.JJJJ. */
export function loeschenBis(d) {
  const [j, m, t] = teile(d).slice(0, 10).split('-').map(Number);
  const letzter = new Date(Date.UTC(j, m + 6, 0)).getUTCDate(); // 31.08. + 6 Monate = 28./29.02.
  const ziel = new Date(Date.UTC(j, m - 1 + 6, Math.min(t, letzter)));
  return ziel.toISOString().slice(0, 10).split('-').reverse().join('.');
}

/** Lässt sich der Text lesen und sind alle Tabellen drin, mindestens ein Konto eingeschlossen? */
export function vollstaendig(text) {
  try {
    const d = JSON.parse(text);
    return TABELLEN.every((t) => Array.isArray(d[t])) && d.profiles.length > 0 && d.auth_users.length >= d.profiles.length;
  } catch {
    return false;
  }
}
