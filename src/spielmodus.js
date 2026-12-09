// Spielmodus eines Abends und geschätzte Dauer einer Spielrunde (ein Match Best of 3 je Board).
// Entscheidung 02.12.2026 nach dem ersten Spielabend: gemessen ca. 30 min je Spielrunde bei 501 Double Out
// (inkl. Premieren-Aufwand). Startwerte unten; nach 2–3 Abenden mit den gespeicherten Uhrzeiten nachstellen.
// Seit 1.2.4 kann das Finale (bei mehreren Gruppen) in einem anderen Modus gespielt werden als die Vorrunde.
export const SPIELMODI = {
  '501do': { label: '501 Double Out', kurz: '501 DO', minutenProRunde: 25 },
  '301do': { label: '301 Double Out', kurz: '301 DO', minutenProRunde: 20 },
  '501so': { label: '501 Single Out', kurz: '501 SO', minutenProRunde: 15 },
  '301so': { label: '301 Single Out', kurz: '301 SO', minutenProRunde: 12 },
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

// Modus eines einzelnen Spiels (seit 1.4.2): gespeichert ab dem Start, sonst nach der Regel des Abends.
// Gleiche Regel wie die Datenbankfunktion public.spielmodus_fuer.
export function modusFuerSpiel(abend, spiel) {
  if (SPIELMODI[spiel?.spielmodus]) return spiel.spielmodus;
  const g = spiel?.group_name ?? '';
  if (g === 'KO Finale' || g === 'KO Spiel um Platz 3' || g.startsWith('Finale Rang ')) return modusFinaleVon(abend);
  if (g.startsWith('KO ')) return modusKoVon(abend);
  return modusVon(abend);
}

export function modusLabel(abend) {
  const vor = SPIELMODI[modusVon(abend)].label;
  if (!finaleAbweichend(abend) && !koAbweichend(abend)) return `${vor}, Best of 3 Legs`;
  const teile = [`Vorrunde ${vor}`];
  if (koAbweichend(abend)) teile.push(`K.-o.-Runde ${SPIELMODI[modusKoVon(abend)].label}`);
  if (finaleAbweichend(abend)) teile.push(`Finale ${SPIELMODI[modusFinaleVon(abend)].label}`);
  return `${teile.join(', ')}, Best of 3 Legs`;
}

export function modusKurz(abend) {
  const teile = [SPIELMODI[modusVon(abend)].kurz];
  if (koAbweichend(abend)) teile.push(`K.-o. ${SPIELMODI[modusKoVon(abend)].kurz}`);
  if (finaleAbweichend(abend)) teile.push(`Finale ${SPIELMODI[modusFinaleVon(abend)].kurz}`);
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
