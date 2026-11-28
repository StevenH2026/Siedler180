// Umrechnung zwischen Ortszeit Berlin (Eingabefeld datetime-local, "JJJJ-MM-TTTHH:MM") und ISO-Zeitpunkt (UTC).
// Reine Funktionen, unabhängig von der Zeitzone des Geräts.

const format = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Europe/Berlin', hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
});

function teile(datum) {
  const t = Object.fromEntries(format.formatToParts(datum).map((p) => [p.type, p.value]));
  return { j: Number(t.year), m: Number(t.month), d: Number(t.day), h: Number(t.hour), min: Number(t.minute), s: Number(t.second) };
}

// Abstand Berlin zu UTC in Minuten für einen Zeitpunkt (60 im Winter, 120 im Sommer).
function versatzMin(datum) {
  const t = teile(datum);
  return (Date.UTC(t.j, t.m - 1, t.d, t.h, t.min, t.s) - datum.getTime()) / 60000;
}

// "2026-12-06T19:00" (Berlin) -> "2026-12-06T18:00:00.000Z"
export function berlinZuIso(lokal) {
  const treffer = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(lokal ?? '');
  if (!treffer) throw new Error('Ungültige Zeitangabe');
  const [, j, m, d, h, min] = treffer.map(Number);
  const naiv = Date.UTC(j, m - 1, d, h, min);
  let zeit = new Date(naiv - versatzMin(new Date(naiv)) * 60000);
  zeit = new Date(naiv - versatzMin(zeit) * 60000);
  return zeit.toISOString();
}

// ISO-Zeitpunkt -> "2026-12-06T19:00" (Berlin), passend für ein Eingabefeld datetime-local.
export function isoZuBerlin(iso) {
  const t = teile(new Date(iso));
  const z = (n) => String(n).padStart(2, '0');
  return `${t.j}-${z(t.m)}-${z(t.d)}T${z(t.h)}:${z(t.min)}`;
}
