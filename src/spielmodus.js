// Spielmodus eines Abends und geschätzte Dauer einer Spielrunde (ein Match Best of 3 je Board).
// Nachgestellt am 17.12.2026 (Version 1.4.7) mit den Uhrzeiten vom 08.12. und 15.12.2026:
//   301 SO: gemessen, 47 Spiele, ein Spiel belegt das Board im Mittel 18 min (inkl. Einwerfen, Ausbullen, Wechsel).
//   501 DO: ca. 30 min am Premierenabend 01.12.2026 (mit der Uhr, nicht je Spiel gemessen).
//   301 DO und 501 SO: geschätzt (301 DO nur 2 Spiele), nach den nächsten Abenden prüfen.
// Seit 1.2.4 kann das Finale (bei mehreren Gruppen) in einem anderen Modus gespielt werden als die Vorrunde.
export const SPIELMODI = {
  '501do': { label: '501 Double Out', kurz: '501 DO', minutenProRunde: 30 },
  '301do': { label: '301 Double Out', kurz: '301 DO', minutenProRunde: 22 },
  '501so': { label: '501 Single Out', kurz: '501 SO', minutenProRunde: 25 },
  '301so': { label: '301 Single Out', kurz: '301 SO', minutenProRunde: 18 },
};

export const STANDARD_MODUS = '501do';

export function modusVon(abend) {
  return SPIELMODI[abend?.spielmodus] ? abend.spielmodus : STANDARD_MODUS;
}

// Modus des Finales: eigener Wert, sonst wie die Vorrunde.
export function modusFinaleVon(abend) {
  return SPIELMODI[abend?.spielmodus_finale] ? abend.spielmodus_finale : modusVon(abend);
}

export const finaleAbweichend = (abend) => modusFinaleVon(abend) !== modusVon(abend);

// K.-o.-Runde (seit 1.4.2): Viertel-, Halbfinale und Platzierungsspiele. Leer = wie Vorrunde.
export function modusKoVon(abend) {
  return SPIELMODI[abend?.spielmodus_ko] ? abend.spielmodus_ko : modusVon(abend);
}

export const koAbweichend = (abend) => modusKoVon(abend) !== modusVon(abend);

// Spiel um Platz 3 im K.-o.-Baum (seit 1.9.0): eigener Wert, sonst wie das Finale.
export function modusP3Von(abend) {
  return SPIELMODI[abend?.spielmodus_p3] ? abend.spielmodus_p3 : modusFinaleVon(abend);
}

export const p3Abweichend = (abend) => modusP3Von(abend) !== modusFinaleVon(abend);

// Hat der Abend mehr als einen Spielmodus? (Dann wird der Modus je Spiel angezeigt.)
export const mehrereModi = (abend) => finaleAbweichend(abend) || koAbweichend(abend) || p3Abweichend(abend);

// Modus eines einzelnen Spiels (seit 1.4.2): gespeichert ab dem Start, sonst nach der Regel des Abends.
// Gleiche Regel wie die Datenbankfunktion public.spielmodus_fuer.
export function modusFuerSpiel(abend, spiel) {
  if (SPIELMODI[spiel?.spielmodus]) return spiel.spielmodus;
  const g = spiel?.group_name ?? '';
  if (g === 'KO Spiel um Platz 3') return modusP3Von(abend);
  if (g === 'KO Finale' || g.startsWith('Finale Rang ')) return modusFinaleVon(abend);
  if (g.startsWith('KO ')) return modusKoVon(abend);
  return modusVon(abend);
}

export function modusLabel(abend) {
  const vor = SPIELMODI[modusVon(abend)].label;
  if (!mehrereModi(abend)) return `${vor}, Best of 3 Legs`;
  const teile = [`Vorrunde ${vor}`];
  if (koAbweichend(abend)) teile.push(`K.-o.-Runde ${SPIELMODI[modusKoVon(abend)].label}`);
  if (finaleAbweichend(abend)) teile.push(`Finale ${SPIELMODI[modusFinaleVon(abend)].label}`);
  if (p3Abweichend(abend)) teile.push(`Platz 3 ${SPIELMODI[modusP3Von(abend)].label}`);
  return `${teile.join(', ')}, Best of 3 Legs`;
}

export function modusKurz(abend) {
  const teile = [SPIELMODI[modusVon(abend)].kurz];
  if (koAbweichend(abend)) teile.push(`K.-o. ${SPIELMODI[modusKoVon(abend)].kurz}`);
  if (finaleAbweichend(abend)) teile.push(`Finale ${SPIELMODI[modusFinaleVon(abend)].kurz}`);
  if (p3Abweichend(abend)) teile.push(`Platz 3 ${SPIELMODI[modusP3Von(abend)].kurz}`);
  return teile.join(' / ');
}

// Eingestellte Dauer des Abends, sonst die Vorgabe des Spielmodus.
export function minutenProRunde(abend) {
  const eigen = Number(abend?.minuten_pro_runde);
  return Number.isInteger(eigen) && eigen >= 5 && eigen <= 90 ? eigen : SPIELMODI[modusVon(abend)].minutenProRunde;
}

// Dauer einer Finalrunde: bei eigenem Finalmodus dessen Vorgabe, sonst wie die Vorrunde.
export function minutenFinale(abend) {
  return finaleAbweichend(abend) ? SPIELMODI[modusFinaleVon(abend)].minutenProRunde : minutenProRunde(abend);
}

// Dauer einer K.-o.-Runde (seit 1.4.2): bei eigenem K.-o.-Modus dessen Vorgabe, sonst wie die Vorrunde.
export function minutenKo(abend) {
  return koAbweichend(abend) ? SPIELMODI[modusKoVon(abend)].minutenProRunde : minutenProRunde(abend);
}

// Dauer des Spiels um Platz 3 (seit 1.9.0): bei eigenem Modus dessen Vorgabe, sonst wie das Finale.
export function minutenP3(abend) {
  return p3Abweichend(abend) ? SPIELMODI[modusP3Von(abend)].minutenProRunde : minutenFinale(abend);
}
