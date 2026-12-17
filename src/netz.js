// Anfragen mit Zeitlimit und verständliche Fehlertexte (seit 1.4.7). Ohne Limit blieb ein Knopf im
// Funkloch des Kellers grau stehen, ohne jede Meldung.
export const ZEITLIMIT_MS = 10000;

/** Abbruchsignal nach ms Millisekunden. Eigene Fassung, weil ältere iPhones AbortSignal.timeout nicht kennen. */
export function zeitlimit(ms = ZEITLIMIT_MS) {
  const abbruch = new AbortController();
  setTimeout(() => abbruch.abort(), ms);
  return abbruch.signal;
}

/** Text für eine fehlgeschlagene Anfrage. */
export function fehlerText(error) {
  const text = String(error?.message ?? error ?? '');
  if (/abort|timeout|timed out|failed to fetch|networkerror|network request failed|load failed/i.test(text)) {
    return 'Keine Verbindung. Bitte WLAN oder Mobilfunk prüfen und noch einmal tippen.';
  }
  if (/nicht angemeldet|jwt/i.test(text)) return 'Deine Anmeldung ist abgelaufen. Bitte Seite neu laden und neu anmelden.';
  return text || 'Unbekannter Fehler.';
}
