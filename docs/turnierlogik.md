# Turnierlogik (Entscheidungen, Stand 24.10.2026)

## Entschieden
- Anwesenheit ist variabel: 17 Mitglieder, nicht jeder ist bei jedem Abend da. Die Auslosung arbeitet mit den tatsächlich Zugesagten.
- Zielzeit 90 bis 150 Minuten, ±15 Minuten Toleranz (Entscheidung 17.12.2026). Minuten je Spielrunde (ein Match je Board): 301 SO 18 (gemessen), 301 DO 22, 501 SO 25 (beide geschätzt), 501 DO 30 (Premierenabend). Werte in `src/spielmodus.js`.
- Immer 3 Boards.
- **Boardverteilung (01.12.2026):** In der Vorrunde soll jeder möglichst auf jedem Board spielen. Die Auslosung legt die Spiele jeder Runde entsprechend auf die Boards; Paarungen und Runden ändern sich dadurch nicht. Nicht immer erreichbar: Wer weniger Spiele als Boards hat, kann nicht überall spielen, und bei manchen Gruppenformen (z. B. 2 Gruppen à 3) ist es rechnerisch für einen Spieler je Gruppe unmöglich. Das Finale behält seine Reihenfolge, das Spiel um Platz 1 läuft auf Board 1.
- **Gruppenphase:** Die Gruppenanzahl richtet sich nach einer fairen Spielverteilung (erste Priorität): gleich große Gruppen, sodass jeder gleich viele Spiele hat. Danach zählt eine Gruppengröße nahe 4, Gruppen zwischen 3 und 5 Spielern. Beispiele: 6 Spieler 2×3, 8 Spieler 2×4, 9 Spieler 3×3, 12 Spieler 3×4, 14 Spieler 4 Gruppen (3/3/4/4). Zeit ist zweitrangig. Jeder spielt gegen jeden in seiner Gruppe.
  - 6 Spieler: 2/2/2, 3 Spiele
  - 9 Spieler: 3/3/3, 9 Spiele, ca. 21 min
  - 12 Spieler: 4/4/4, 18 Spiele, ca. 42 min
  - 17 Spieler: 6/6/5, 40 Spiele, ca. 98 min
- **Rangfolge in der Gruppe** (in dieser Reihenfolge):
  1. gewonnene Legs (mehr ist besser)
  2. verlorene Legs (weniger ist besser)
  3. direkter Vergleich: dieselben Kriterien nur für die Spiele zwischen den punktgleichen Spielern
  Bleibt danach ein Gleichstand, teilen sich die Spieler den Rang (1, 1, 3, ...).
- **Finale:** je Rang eine Gruppe. Alle Ersten spielen gegeneinander, alle Zweiten, alle Dritten, und so weiter. Jede Finalgruppe spielt jeder gegen jeden.
  - Bei 9 Spielern: 3 Finalgruppen à 3, je 9 Spiele, ca. 21 min.
  - Die Platzierung ergibt sich aus der Finalgruppe: Erste Gruppe Plätze 1 bis 3, zweite Gruppe 4 bis 6, dritte Gruppe 7 bis 9.
- **Rangliste am Spielabend (Gruppe und Finale):** wie oben, also gewonnene Legs, verlorene Legs, direkter Vergleich.
- **Gesamtrangliste (über mehrere Abende, 12 Monate):**
  1. Summe der gewonnenen Legs (mehr ist besser)
  2. Summe der verlorenen Legs (weniger ist besser)
  Gleichstand bei beiden: gleicher Rang. Die Legquote wird angezeigt, sortiert aber nicht. Sie ist bei gleichen gewonnenen und verlorenen Legs automatisch gleich, also als Kriterium wirkungslos.
  Folge der Summenregel: Wer häufiger kommt, sammelt mehr Legs und steht höher. [Sicher]

## Boards und K.-o.-Baum (Entscheidungen 04.12.2026, umgesetzt in 1.4.0)
- **Nachrücken boardweise und automatisch:** Ein freies Board nimmt die erste Partie der ausgelosten Reihenfolge, deren Spieler gerade nicht an einem anderen Board stehen. Frei ist ein Board, sobald ein Ergebnis eingetragen ist (Bestätigung nicht nötig).
- **Pausenregel:** Wer in den letzten 5 Minuten ein Ergebnis eingetragen bekommen hat, kommt nur dran, wenn sonst keine Partie spielbar ist.
- **Notlösung:** „Vorziehen“ (auf ein Board) und „Zurückstellen“, nur Admins.
- **Startknopf „Spiel an Board X starten“** (bis 1.4.1 „Spiel läuft“): einer der beiden Spieler oder ein Admin, keine Bestätigung. Ohne Tipp gilt die Zuordnung als Start, die Dauer ist dann ungenau.
- **K.-o.-Baum** nur bei 7 oder 8 Spielern (bis 6 wie bisher, ab 9 drei Gruppen mit Finalgruppen). Zwei Gruppen in der Vorrunde, Viertelfinale überkreuz A1–B4, B2–A3, B1–A4, A2–B3, bei 7 Spielern Freilos für A1. Viertel-, Halbfinale und Plätze 5–8 im K.-o.-Modus (seit 1.4.2 eigene Wahl, sonst wie die Vorrunde), Finale im Finalmodus, Spiel um Platz 3 seit 1.9.0 mit eigener Wahl (`evenings.spielmodus_p3`, leer = wie Finale). Der Modus wird beim Start eines Spiels im Spiel gespeichert (`matches.spielmodus`); eine Änderung während des Abends gilt nur für noch nicht gestartete Spiele. Platzierung: Finale 1/2, Platz 3 3/4, Platz 5 5/6, Platz 7 7/8 (bei 7 Spielern ist der Verlierer des Platzierungsspiels 5–8 Siebter).

## Teilnahme und Absagen (Entscheidungen, 24.10.2026)
- **Nur Equipment:** öffnet eine Maske, in der der Spieler einträgt, welches Equipment er mitbringen kann.
- **Warteliste:** entfällt. Ziel ist, alle Angemeldeten spielen zu lassen.
- **Absage bleibt möglich**, auch nach der Auslosung. Der Button „Abgesagt“ bleibt erhalten.
- **Absage nach dem Anmeldeschluss** ist erlaubt, zeigt aber einen Hinweis: Damit wird eine neue Auslosung gemacht.
- Die Auslosung findet am Spielabend statt. Das Risiko einer Neuauslosung ist daher gering.

## Offen
- Die alte Regel in `src/legquote.js` (Legquote als Hauptsortierung) ist ersetzt. Die Regeln im Kopf der Datei sind aktualisiert.
- Rangliste-Oberfläche mit Opt-in-Schalter ist noch nicht gebaut.
- Zeitbedarf des Finales bei größeren Abenden (z. B. 17 Spieler) prüfen.
- Neuauslosung nach Absage, wenn bereits Ergebnisse eingetragen sind: Die Datenbank verhindert das bisher. Entscheidung offen.
- Mindestanzahl: 6 Spieler (zwei Gruppen à drei). Ob bei weniger ein Sonderfall gilt, ist offen.
