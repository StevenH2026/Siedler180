# Changelog Siedler180

## 2.0 · 18.12.2026
Abschluss der Reihe 1.4.7 bis 1.9.0 nach dem Spielabend 15.12. und dem Testabend 18.12.2026. Ohne weitere Datenbankänderung.
- Theke für alle Spieler freigeschaltet (in der Getränke-Kasse). Am ersten Januar-Abend läuft die Strichliste zum Abgleich mit.
- Rechteprüfung der Datenbank abgeschlossen (siehe Eintrag „Datenbank · 18.12.2026“).
- Dokumentation auf den Endstand gebracht; Spieler-Anleitung ergänzt (Absage nach dem Anmeldeschluss, Bestätigung durch den Admin, Konto löschen lassen).
- Neuer Flyer mit QR-Code zur App liegt außerhalb des Repositorys im Projektordner.

## Datenbank · 18.12.2026 (ohne App-Version)
Rechteprüfung auf dem Weg zu 2.0, Migration `20261222_rechte_aufraeumen.sql` ist eingespielt (Rückweg in `supabase/rueckweg/`).
- `leinwand_daten` ohne Anmeldung nicht mehr aufrufbar (lieferte ohne Admin ohnehin nichts).
- Trigger-Funktionen `matches_nach_ergebnis`, `absage_nach_ergebnis_sperren`, `matches_zeitstempel`, `set_anmeldeschluss` nicht mehr freigegeben; die Trigger laufen weiter.
- Ohne Anmeldung aufrufbar bleibt nur `keepalive` (GitHub-Workflow).
- Entscheidung: Selbstregistrierung bleibt offen; fremde Konten löscht der Admin auf der Seite „Spieler“.

## 1.9.0 · 18.12.2026
Eigener Spielmodus für das Spiel um Platz 3. Braucht die Migration `20261221_spielmodus_platz3.sql` (neue Spalte `spielmodus_p3`, Rückweg in `supabase/rueckweg/`), **vor** dem Livegang einspielen – die App liest die neue Spalte.
- Verwaltung, Spielmodus: neue Auswahl „Spiel um Platz 3 (K.-o.-Baum)“, Standard „wie Finale“ (bisheriges Verhalten). Damit geht z. B. Viertel-, Halbfinale und Platz 3 Single Out, nur das große Finale Double Out. Die Auswahl „Finale und Platz 3“ heißt jetzt „Finale“.
- Modus je Spiel, Leinwand, Zeitschätzung und Modusanzeige beim Termin berücksichtigen Platz 3.
- Spieler-Anleitung und Turnierlogik angepasst.

## 1.8.1 · 18.12.2026
Befunde aus dem Testabend 18.12.2026. Ohne Datenbankänderung.
- Absage nach dem Anmeldeschluss: Die App fragt vorher nach, denn danach kann der Spieler nicht wieder zusagen, nur noch der Admin über „+ dazu“. Bisher ging die Absage ohne Rückfrage durch.
- Verwaltung, Unterseite „Vorbereitung“: Hinweis, dass Abend absagen, Spielplan zurücksetzen und Termin löschen unter „Notfall“ liegen.
- Auslosen: Rückfrage und Meldung nennen bei Finale bzw. K.-o.-Baum jetzt die Gesamtdauer wie die Auswahlliste („Vorrunde ca. 72 min, gesamt ca. 162 min“). Bisher stand dort nur die Vorrunde.

## 1.8.0 · 17.12.2026
Seite „Spieler“ für Admins. Braucht die Migration `20261220_spieler.sql` (nur Funktionen, Rückweg in `supabase/rueckweg/`), vor dem Livegang einspielen.
- Alle Konten mit Spielername, Zustimmung zur Rangliste, letzter Teilnahme, E-Mail-Adresse und offenen Getränken.
- Erinnerung an die Löschfristen der Datenschutzerklärung: Konten 24 Monate nach der letzten Teilnahme, Ergebnisse 12 Monate nach Ende des Kalenderjahres. Fälliges steht am Knopf auf der Startseite und oben auf der Seite.
- Gelöscht wird nur vom Admin in zwei Schritten: erst eine vollständige Sicherung speichern (am PC wählt man den Ordner, die App liest die Datei zur Kontrolle zurück), dann Name bzw. Jahr eintippen. Ohne Sicherung bleibt das Löschen gesperrt; sie gilt 30 Minuten für mehrere Löschungen. Admin-Konten und Konten mit Ergebnissen oder offenen Getränken sind geschützt, Ergebnisse vor Ablauf der Frist ebenfalls.

## 1.7.0 · 17.12.2026
Spielstärke in „Mein Archiv“. Braucht die Migration `20261219_spielstaerke.sql` (Rückweg in `supabase/rueckweg/`), vor dem Livegang einspielen.
- Jeder Spieler sieht für sich eine Zahl, die die Stärke der Gegner berücksichtigt: aktueller Wert, Veränderung am letzten Abend, Verlauf je Spiel und Tabelle je Abend.
- Regeln: Start bei 1000; die ersten 10 Spiele zählen stärker (Faktor 40, danach 24); 2:0 zählt 1,25-fach; Vorrunde, K.-o.-Runde und Finale zählen gleich; Pausen ändern nichts; bei vorzeitig beendeten Abenden zählen die gewerteten Spiele.
- Erklärung ohne Formeln mit Beispiel direkt auf der Seite und in der Spieler-Anleitung (Kapitel 6). Unter 15 Spielen steht ein Hinweis, dass die Zahl noch wacklig ist.
- Abschalten: Jeder kann die Spielstärke für sich ab- und wieder einschalten, gilt auf allen Geräten. Abgeschaltet wird für ihn nichts berechnet, seine Gegner rechnen gegen ihn mit 1000.
- Der Wert wird bei jedem Aufruf neu berechnet und nicht gespeichert. Datenschutzerklärung ergänzt.

## 1.6.0 · 17.12.2026
„Theke“ und „Getränke-Kasse“. Braucht die Migration `20261218_getraenke.sql` (Rückweg in `supabase/rueckweg/`, löscht auch alle Getränkedaten), vor dem Livegang einspielen.
- Testbetrieb: Zuerst sehen die Seite nur Admins und das Testkonto. Der Admin schaltet sie in der Kasse für alle frei.
- Spieler: Getränk mit „+1“ buchen (am Spielabend, ab 3 Stunden vor Beginn), mit „−1“ am selben Abend zurücknehmen, offener Betrag, Bezahltes mit Datum und Zahlart. Getränke für die Begleitung bucht der Spieler bei sich mit. Nach einem Funkloch noch einmal tippen zählt nicht doppelt.
- Kasse (Admin): offene Beträge, Zahlung vermerken (bar, Karte, Überweisung) und zurücknehmen, Übersicht je Abend (Abgleich mit der Strichliste) und je Monat, nachtragen, Buchung löschen, Kassensumme je Tag und Zahlart, Preisliste.
- Eine Zahlung begleicht immer den ganzen offenen Betrag. Der Preis wird bei der Buchung festgehalten.
- Bezahltes wird 12 Monate nach der Abrechnung automatisch gelöscht.
- Datenschutzerklärung: Getränke ergänzt, Abschnitt 6 „Dienstleister und Übermittlung in Drittländer“ neu (vom Vorstand genehmigt).
- Spieler-Anleitung: Kapitel 8 „Theke (Getränke)“.

## 1.5.0 · 17.12.2026
Leinwand übersichtlicher (Anlass: Spielabend 15.12.2026). Ohne Datenbankänderung.
- Neue Ansicht „Automatisch“, ab jetzt Standard: in der Vorrunde Spielplan und alle Gruppen auf einer Seite, nach der Auslosung nur noch Finalgruppen bzw. Turnierbaum, am Ende Platzierung und alle Ergebnisse, nach dem Werten dazu die Gesamtrangliste. Sie schaltet von selbst um. Eine früher gemerkte Ansicht wird einmalig auf „Automatisch“ gesetzt, die Wechselzeit bleibt.
- Feste Ansichten: nur Spielplan, nur Vorrunde, nur Finale, nur Turnierbaum. Sie bleiben stehen, bis eine andere gewählt wird. Passt die Wahl nicht zum Abend, erscheint ein Hinweis.
- Die bisherigen Durchläufe bleiben auswählbar.
- Finale mit Finalgruppen: neue Seite mit einer Karte je Finalgruppe (Stand, Paarungen, Board).
- Turnierbaum nach der Auslosung über die ganze Breite, ohne die Vorrundentabellen daneben.
- Alles passt ohne Scrollen ins Bild: schmalerer Kopf, Größen nach Bildhöhe, notfalls wird der Inhalt verkleinert. Vorher war bei vielen Spielern der untere Teil abgeschnitten.
- Die Namen unter „Danach“ im Board-Streifen sind jetzt gut lesbar (vorher viel zu klein) und stehen in jedem Feld in einer eigenen Zeile.

## 1.4.7 · 17.12.2026
Verbesserungen nach dem Spielabend 15.12.2026. Braucht die Migration `20261217_zeitmessung.sql` (Rückweg in `supabase/rueckweg/`), vor dem Livegang einspielen.
- Bestätigen: Nach „Stimmt – bestätigen“ lädt die App den Spielplan neu. Bisher wurde die Terminliste geladen, der Knopf blieb stehen, bis die Live-Verbindung griff. Dasselbe gilt fürs Eintragen und Zurücksetzen.
- Schlechtes Netz: „Spiel starten“, „Eintragen“ und „Bestätigen“ brechen nach 10 Sekunden ab, melden „Keine Verbindung …“ und lassen sich erneut tippen. Bisher blieb der Startknopf ohne Meldung grau. Während des Speicherns steht „Wird gestartet …“ bzw. „Wird bestätigt …“ auf dem Knopf.
- Meldungen bleiben mindestens 8 Sekunden stehen; bisher löschte sie die nächste Änderung eines Mitspielers.
- „Du bist dran“ kommt auch ohne Live-Verbindung: Die App vergleicht alle 20 Sekunden (bisher 60) mit dem angezeigten Stand. Bisher ging eine Änderung kurz nach dem Öffnen oder Aufwecken verloren.
- Neuzeichnen wartet, solange ein Finger auf dem Bildschirm liegt; eine ältere, langsame Antwort überschreibt keinen neueren Stand mehr.
- Zeitvorgaben je Spielrunde aus 47 gemessenen Spielen: 301 SO 18 min (bisher 12). Dazu 501 DO 30 (25), 301 DO 22 (20), 501 SO 25 (15). Zielzeit 90 bis 150 Minuten (bisher 60 bis 90), Kalendereintrag offener Termine 150 Minuten.
- Spielbeginn setzt die Datenbank beim ersten gestarteten Spiel, der Knopf „Spielbeginn“ entfällt. Eine spätere Korrektur des Ergebnisses verändert die gemessene Endzeit nicht mehr.
- Mein Archiv: Leg-Quote je Abend und gesamt. Die Tabelle passt jetzt auf schmale Handys (Legs als „4:1“).
- Spieler-Anleitung Kapitel 4 und 6 angepasst.

## 1.4.6 · 11.12.2026
Spieler-Anleitung: neue Anwurfregel, Termine und Getränke (ohne Datenbankänderung, ohne Änderung der Programmlogik).
- Wer das Ausbullen gewinnt, beginnt Leg 1 und ein eventuelles Leg 3; Leg 2 beginnt der andere. Ein Entscheidungsleg wird nicht mehr neu ausgebullt.
- Hinweis: Die Zähl-App Darteer kann das Ausbullen mit erfassen.
- Termine: Teilnahme freiwillig, Termine sind Vorschläge; ein Abend findet nur ab 4 Zusagen statt (sonst Absage, auch kurzfristig). Tabelle der Abläufe: eine Gruppe als einziger Ablauf bei 4 oder 5 Spielern (vorher 3 bis 5).
- Spielregeln: zwei Handys mit Darteer liegen am Abend bereit.
- Gut zu wissen: Getränke werden monatlich am letzten Spielabend des Monats abgerechnet (bar oder Karte; wer fehlt, zahlt beim nächsten Mal oder überweist an den Verein).

## 1.4.5 · 10.12.2026
Spieler-Anleitung auf Stand 1.4.4 (ohne Datenbankänderung, ohne Änderung der Programmlogik).
- Kapitel 4 neu: welche Abläufe es je nach Spielerzahl gibt (eine Gruppe immer, Gruppen + Finalgruppen ab 6, K.-o.-Baum nur bei 7 oder 8 Spielern), K.-o.-Baum mit Freilos bei 7 Spielern, Boards rücken einzeln nach (mit 5-Minuten-Pause). Die Beschreibung fester Runden ist entfernt.
- Spielmodus in drei Stufen (Vorrunde, K.-o.-Runde, Finale), festgehalten beim Start des Spiels.
- Mitbringen auch nach dem Anmeldeschluss, bis zum ersten Ergebnis.
- Platz des Abends mit K.-o.-Baum, Auslosung des Baums erst nach bestätigter Vorrunde, Beamer mit Board-Streifen und Turnierbaum.

## 1.4.4 · 09.12.2026
Korrekturen aus dem Probeabend 09.12.2026 (ohne Datenbankänderung).
- Gruppentabellen (Verwaltung und Spielplan): gleichmäßig über die Breite verteilt, so viele nebeneinander wie Platz ist. Vorher waren ab Tablet-Breite immer drei Spalten reserviert; mit zwei Gruppen blieb ein Drittel leer und die Tabellen wurden abgeschnitten.
- Profilbilder auch bei Paarungen mit Vorsatz oder Zusatz, z. B. „VF1: GarNELE – Zorro“ auf der Leinwand oder „Danach: … (wartet auf …)“. Vorher fehlte dort das Bild des ersten Spielers.

## 1.4.3 · 09.12.2026
Korrektur nach dem Probeabend 09.12.2026. Braucht die Migration `20261209c_admin_bestaetigt_eigenen_eintrag.sql` (Rückweg in `supabase/rueckweg/`).
- Admin, der selbst mitspielt: Ein selbst eingetragenes Ergebnis (z. B. vom Handy) lässt sich in der Verwaltung mit „Als Admin bestätigen (Gegner nicht da)“ bestätigen, mit Rückfrage und Prüfsatz. Seit 1.4.2 war das gesperrt; ohne den Gegner blieb das Spiel offen und der K.-o.-Baum ließ sich nicht auslosen. Automatisch bestätigt wird weiterhin nichts.
- Leinwand: Im Board-Streifen steht der Gruppenname in der Gruppenfarbe wie in Tabellen und Spielplan.

## 1.4.2 · 09.12.2026
Verbesserungen nach dem Spielabend 08.12.2026. Braucht die Migrationen `20261209_modus_je_spiel.sql` und `20261209b_mitbringen_nach_anmeldeschluss.sql` (beide am 09.12. eingespielt, Rückwege in `supabase/rueckweg/`).
- Live-Anzeige zuverlässiger: Die App lädt neu, wenn das Handy aufwacht oder das Netz zurück ist, baut eine abgebrochene Live-Verbindung neu auf und schaut im Spielplan alle 60 Sekunden nach (neu gezeichnet wird nur bei einer Änderung). Die Ranglisten-Seite lädt beim Wiedersichtbarwerden und alle 5 Minuten neu, die Auswahl des Abends bleibt.
- Startknopf heißt „Spiel an Board X starten“ (mit der aktuellen Board-Nummer, auch nach „Vorziehen“). Hinweis: „Am Board angekommen? Erst hier tippen, dann die Zähl-App starten.“
- Spielplan: eigener Name fett und unterstrichen, eigene Spiele hellgrün hinterlegt, eigene Zeile in der Gruppentabelle hervorgehoben.
- Ergebnis eintragen: erst „Wer hat gewonnen?“, dann 2:0 oder 2:1, dann ein Satz zum Prüfen („… gewinnt 2:0 gegen …“) und „Eintragen“. Gilt auch in der Ergebnisliste der Verwaltung. Bestätigen heißt „Stimmt – bestätigen“. Anlass: vertauschtes Ergebnis am 08.12. (Reihenfolge der Spieler).
- Verwaltung mit vier Reitern: Vorbereitung (Teilnehmer, Spieler hinzufügen und entfernen vor der Auslosung, Modus, Boards, Turniermodus, Anmeldeschluss, Leinwand, Auslosen), Spielbetrieb (An den Boards, Warteschlange, Spielbeginn, Ergebnisse, Spielmodus ändern), Turnier (Tabellen, Ausbullen, Finale bzw. K.-o.-Baum, Abschluss), Notfall (zurücksetzen, absagen, löschen). Die frühere Seite „Ergebnisse“ ist der Reiter „Spielbetrieb“, alte Links leiten weiter.
- Spieleransicht ohne Admin-Knöpfe: Auch der Admin sieht im eigenen Spielplan nur die Spieler-Knöpfe.
- Spielmodus je Spiel: wird beim Start (spätestens beim Ergebnis) im Spiel gespeichert. Eigener Modus für die K.-o.-Runde (Viertel-, Halbfinale, Plätze 5–8) neben Vorrunde und Finale/Platz 3. Änderungen während des Abends gelten nur für noch nicht gestartete Spiele. Anzeige im Kasten „Du bist dran“, in den Spielkarten und auf der Leinwand.
- Ein Admin, der selbst mitspielt, bestätigt seine eigenen Ergebnisse nicht mehr automatisch; das macht der Gegner.
- Mitbringen (Board usw.) lässt sich auch nach dem Anmeldeschluss angeben oder ändern, bis das erste Ergebnis vorliegt. Zu- und Absagen bleiben an den Anmeldeschluss gebunden. Fehlermeldungen dazu auf Deutsch.
- Spieler-Anleitung: Abschnitt „Wenn du dran bist“, neue Ergebniseingabe.

## 1.4.1 · 07.12.2026
- Spieler: Der Knopf „Spiel läuft“ erschien doppelt (im Kasten „Du bist dran“ und in der Karte der Paarung). Er steht jetzt nur noch im Kasten; Admins nutzen ihn im Block „An den Boards“.
- Verwaltung: „Boards am Abend“ und „Turniermodus“ springen nach „Modus speichern“ (oder anderem Neuzeichnen) nicht mehr auf den ersten Eintrag zurück. Die Auswahl bleibt erhalten; nach der Auslosung zeigen die Felder die tatsächlich ausgelosten Boards und den K.-o.-Modus. Vorher konnte so versehentlich ohne K.-o.-Baum ausgelost werden.
- Verwaltung: Ist die Vorrunde komplett bestätigt und Finale bzw. K.-o.-Baum ausgelost, sind Tabellen und Spiele der Vorrunde eingeklappt („Tabellen und Ergebnisse der Vorrunde anzeigen“). Ausbullen bleibt sichtbar.
- Turnierbaum (Leinwand und App): Kacheln werden in schmalen Fenstern schmaler statt in die Nachbarspalte zu ragen; lange Namen werden gekürzt, die Legs bleiben sichtbar. Schrift auf der Leinwand richtet sich auch nach der Fensterbreite. Überschrift „Viertelfinale“ steht auf gleicher Höhe wie „Vorrunde“.

## 1.4.0 · 06.12.2026 (live seit 07.12.2026)
Umsetzung von Konzept-Turnierbaum-Boardstreifen.md (Entscheidungen vom 04.12.2026). Braucht die Migration `20261206_boards_nachruecken_ko.sql`.
- Boardweises Nachrücken: Sobald an einem Board ein Ergebnis eingetragen ist (Bestätigung nicht nötig), bekommt es die nächste spielbare Partie: die erste in der ausgelosten Reihenfolge, deren Spieler gerade nicht an einem anderen Board stehen. Pausenregel: Wer in den letzten 5 Minuten fertig wurde, kommt nur dran, wenn sonst nichts spielbar ist. Die Auslosung legt nur noch Reihenfolge und Board-Vorschlag fest.
- Knopf „Spiel läuft“ für die beiden Spieler und die Admins (keine Bestätigung). Ohne Tipp gilt die Zuordnung zum Board als Start (für die Zeitauswertung ungenau).
- Verwaltung und Ergebnisseite: Block „An den Boards“ mit laufender und nächster Partie je Board, Warteschlange mit „Vorziehen“ (auf ein Board) und „Zurückstellen“, nur für Admins.
- Spieler: „Du bist dran: Board 2 gegen …“ oben im Spielplan, mit „Spiel läuft“. Paarungen zeigen das tatsächliche Board statt des ausgelosten.
- Leinwand: Board-Streifen fest oben auf jeder Folie (ausgeblendet bei Platzierung und Gesamtrangliste). Spielplan-Folie zeigt die Warteschlange mit Wartegründen.
- Neuer Turniermodus „2 Gruppen + K.-o.-Baum mit Viertelfinale“ für 7 oder 8 Spieler (Zeitschätzung mit Nachrücken). Viertelfinale überkreuz (A1–B4, B2–A3, B1–A4, A2–B3), Halbfinale, Finale, Spiel um Platz 3, Plätze 5–8 ausgespielt. Bei 7 Spielern Freilos für A1. Viertel-, Halbfinale und Plätze 5–8 im Vorrundenmodus, Finale und Spiel um Platz 3 im Finalmodus. Platz des Abends aus dem Baum.
- Verwaltung: „K.-o.-Baum auslosen“ nach der Vorrunde. Sieger und Verlierer setzt die Datenbank nach der Bestätigung ein. Ein Ergebnis lässt sich nicht mehr ändern, wenn das Folgespiel schon ein Ergebnis hat.
- Leinwand: Folie „Turnierbaum“ (Vorrundentabellen und Baum, vorher Vorschau der Viertelfinals).

## 1.3.2 · 02.12.2026
- Spieler-Anleitung als Seite in der App (anleitung.html, erzeugt aus docs/spieler-anleitung.md mit tools/anleitung.py), erreichbar über „Anleitung“ auf der Startseite und unten neben Impressum und Datenschutz.

## 1.3.1 · 02.12.2026
- Zeitmessung mit Startpunkt: Die Uhrzeit der Auslosung wird gespeichert. In der Verwaltung gibt es „Spielbeginn“ für den tatsächlichen Start der ersten Runde (hat Vorrang). So lässt sich auch die erste Runde je Board messen, ebenso der Vorlauf bis zum ersten Wurf.

## 1.3.0 · 02.12.2026
- Profilbild: Unter „Profil und Spielername“ kann jeder ein Foto oder einen Avatar hochladen (wird auf dem Gerät auf 160 × 160 Pixel zugeschnitten), ersetzen oder entfernen.
- Das Bild erscheint automatisch neben dem Spielernamen: Begrüßung, Spielplan und Paarungen, Gruppentabellen, Teilnehmerliste, Leinwand, Ranglisten (dort nur mit Zustimmung zur Rangliste).
- Datenschutzerklärung um das Profilbild ergänzt.

## 1.2.7 · 02.12.2026
- Impressum: vollständiger Vorstand nach § 26 BGB laut Satzung (Vorsitzender, stellvertretender Vorsitzender, Hauptkassiererin).

## 1.2.6 · 02.12.2026
- Impressum und Datenschutzerklärung (datenschutz.html), verlinkt unten auf der Startseite (auch vor der Anmeldung) und auf der Ranglisten-Seite.

## 1.2.5 · 02.12.2026
- Zustimmung zur Rangliste: Unter „Profil und Spielername“ setzt jeder selbst das Häkchen „Mit meinem Spielernamen in den Ranglisten erscheinen“ (jederzeit änderbar, Zeitpunkt der Zustimmung wird gespeichert). Solange es fehlt, zeigt die Startseite einen Hinweis mit „Ja, mit meinem Spielernamen“.
- Gesamtrangliste (App und Leinwand) zeigt nur Spieler mit Zustimmung; in der Abend-Rangliste erscheinen die anderen als „ohne Freigabe“. Spielplan und Ergebnisse am Abend bleiben für alle mit Namen.

## 1.2.4 · 02.12.2026
- Spielmodus fürs Finale: Bei Gruppen + Finale kann das Finale in einem anderen Modus laufen als die Vorrunde (z. B. Vorrunde 501 Single Out, Finale 501 Double Out). Verwaltung: Auswahl „Finale“ (Standard: wie Vorrunde). Die Zeitschätzung rechnet das Finale mit der Vorgabe seines Modus.
- Terminkarte, Spielplan und Leinwand zeigen beide Modi, wenn sie sich unterscheiden.

## 1.2.3 · 02.12.2026
- Auslosung mit mehreren Gruppen: Die Gruppen wechseln sich in den Runden ab (bei 2 Gruppen und 2 Boards je Runde ein Spiel aus A und eins aus B). Vorher spielte eine Gruppe ganze Runden allein, und ein Spieler stand alle Vorrundenspiele am selben Board. Jetzt sind die Boards fair verteilt, und jeder hat zwischen seinen Spielen Pausen. Anzahl der Runden unverändert.

## 1.2.2 · 02.12.2026
- Verwaltung: Spielmodus und Minuten je Spielrunde wirken sofort als Vorschau auf die Turniermodus-Vorschläge (Spiele, Dauer, passt/zu lang). Gespeichert wird mit „Modus speichern“ oder automatisch beim Auslosen.

## 1.2.1 · 02.12.2026
- Spielmodus 301 Single Out ergänzt (Vorgabe 12 min je Spielrunde).
- Admin: abgesagte Abende sind in der Terminliste ausgeblendet; „Abgesagte Abende anzeigen“ blendet sie zum Wiederöffnen ein. Für Spieler unverändert.

## 1.2.0 · 02.12.2026
Erkenntnisse aus dem ersten Spielabend (01.12.).
- Spielmodus pro Abend: 501 Double Out (Standard), 301 Double Out oder 501 Single Out, jeweils Best of 3 Legs. Steht in der Terminkarte, im Spielplan und auf der Leinwand.
- Zeitschätzung korrigiert: Die App rechnete mit 7 min je Spielrunde (ein Match je Board), gemessen waren ca. 30 min. Neue Vorgaben: 501 DO 25 min, 301 DO 20 min, 501 SO 15 min; je Abend in der Verwaltung änderbar („Minuten je Spielrunde“).
- Uhrzeit je Ergebnis (eingetragen, bestätigt) wird gespeichert, um die Vorgaben später nachzustellen.
- Verwaltung: „Abend vorzeitig beenden“. Es zählen nur vollständig gespielte Runden, offene Paarungen werden gelöscht; danach „Abend werten“. Eine angefangene Runde muss erst fertig gespielt oder zurückgesetzt werden. Kein Finale nach vorzeitigem Ende.

## 1.1.8 · 01.12.2026
- Auslosung Vorrunde: Boards werden so verteilt, dass jeder möglichst auf jedem Board spielt (vorher Board nach Reihenfolge, bei zwei Gruppen blieb jede Gruppe auf ihrem Board). Paarungen und Runden unverändert.

## 1.1.7 · 01.12.2026
- Terminkarte (Admin): doppelter Knopf „Verwaltung“ entfernt. „Spielplan zurücksetzen“ und „Abend absagen“ stehen nur noch in der Verwaltung.

## 1.1.6 · 30.11.2026
- Kalenderdatei: Termine heißen jetzt „Siedler180“ (vorher „Spielabend Siedlerkeller“). Bereits importierte Termine ändern sich nicht.

## 1.1.5 · 28.11.2026
- Anmeldeschluss standardmäßig 48 Stunden vor Beginn (vorher 24). Gilt für neu angelegte Abende; bestehende Fristen bleiben.
- Verwaltung: Anmeldeschluss pro Abend änderbar („Frist speichern“), z. B. gemeinsame Frist für Abfragetermine.

## 1.1.4 · 21.11.2026
- Spieler können gespielte oder abgesagte Abende „Aus meiner Liste entfernen“ (nur Anzeige auf dem eigenen Gerät, Ergebnisse bleiben); „Entfernte Abende wieder anzeigen“.
- Vergangene Abende verschwinden für Spieler 18 Stunden nach Beginn automatisch (der Admin sieht ungewertete weiter).

## 1.1.3 · 21.11.2026
- Terminkarte: gewertete Abende mit Kennzeichen „Gewertet · gespielt“ und abgeblendet; Admin-Knopf „Auslosen“ ersetzt durch „Verwaltung“.
- Verwaltung: „Auslosen“ gesperrt, sobald ausgelost ist; Ausbullen steht zwischen Gruppentabellen und Spielplan; Vermerk „Reihenfolge bei Gleichstand nach Ausbullen“.
- Finale: Plätze werden von hinten nach vorn ausgespielt, das Spiel um Platz 1 kommt zum Schluss (auf Board 1); Boards fürs Finale vor Ort wählbar.
- Leinwand: feste Farbe je Gruppe (Finalgruppen gold), Runde im Finale als „Finale 1, Finale 2 …“, Ausbullen-Vermerk.

## 1.1.2 · 21.11.2026
- Verwaltung: „Auslosen“ ist gesperrt, sobald Ergebnisse vorliegen; ist die Vorrunde fertig, stehen Ausbullen und „Finale auslosen“ oben.
- „Abend werten“ erst, wenn bei mehreren Gruppen auch das Finale gespielt ist.
- „Dein Platz heute“ auch in der Terminkarte; gewertete Abende bleiben dort bis 18 Stunden nach Beginn sichtbar.
- Gesperrte Knöpfe sind deutlich ausgegraut.

## 1.1.1 · 21.11.2026
- Verwaltung: Teilnehmerliste im Überblick (Status, was mitgebracht wird, wer noch nicht geantwortet hat).
- Eigene Seite „Ergebnisse“ für den Admin: wartet auf Bestätigung, ohne Ergebnis, bestätigt; Bestätigen und Eintragen mit einem Tipp.
- Statusmeldungen erscheinen jetzt auch in Verwaltung und Spielplan (vorher nur in der Terminliste).

## 1.1.0 · 20.11.2026

### Anmeldung
- Anmeldung per Code aus der E-Mail (funktioniert in jedem Fenster und auf dem iPhone-Startbildschirm), der Link in der Mail geht weiterhin.

### Auslosung und Spielbetrieb
- Auslosen ab 3 Spielern. Turniermodus mit allen Varianten (Gruppenzahl, mit/ohne Hin- und Rückrunde, Finale bei mehreren Gruppen), geschätzte Dauer inkl. Finale, markiert nach Zielzeit 60–90 min ±15. Passt nichts, schlägt die App eine andere Boardzahl vor.
- Boardnummer je Spiel. Offene Vorrunden-Paarungen werden beim Finale angezeigt. Kein Finale bei nur einer Gruppe.
- Gleichstand: direkter Vergleich, danach Ausbullen (Admin trägt die Reihenfolge ein).
- Platz des Abends nach Finale bzw. Gruppentabelle; Spieler sehen „Dein Platz heute“. Neues „Mein Archiv“.

### Leinwand
- Nur für angemeldete Admins und nur während des Abends.
- Folien: Spielplan (jetzt/als Nächstes, Board, Pause), Gruppen, Weg ins Finale mit allen Finalpaarungen, am Ende alle Ergebnisse, Platzierung; Listen mit 15 Zeilen je Folie.
- Nach dem Werten bleibt die Ansicht mit Gesamtrangliste stehen, bis die Seite geschlossen wird.

### Betrieb
- Keep-alive dreimal täglich, Härtung der Teilnahme-Regeln, Datensicherung als Export.

## 1.0.1 · 26.10.2026
- Kleinere Korrekturen nach 1.0.0 (Details siehe Git-Verlauf).

## 1.0.0 · 26.10.2026

Erste Version für die Spielabende der Siedlergemeinschaft Viernheim.

### Anmeldung und Teilnahme
- Anmeldung per Magic Link per E-Mail, ohne Passwort. Spielername (Alias) beim ersten Start.
- Teilnahme: „Ich bin dabei“, „Nur Equipment“, „Abgesagt“.
- Equipment als Auswahl (Board, Surround, Beleuchtung, Teppich) mit Anzahl. „Mitbringen angeben“ auch für zugesagte Spieler.
- Anmeldeschluss 24 Stunden vor Beginn. Absage bleibt danach möglich, bis das erste Ergebnis vorliegt.
- Zugesagte Termine als Kalenderdatei (.ics).

### Auslosung (Admin)
- Board-Anzahl wird vor der Auslosung in der Verwaltung bestätigt.
- Gruppenform: faire Spielverteilung zuerst. Bei ungleicher Aufteilung (z. B. 7, 11, 13 Spieler) wählt der Admin zwischen Automatik, Zwei Gruppen oder Eine große Gruppe, jeweils mit Spielzahl und Zeit.
- Finale-Auslosung je Rang, sobald alle Vorrunden-Ergebnisse bestätigt sind.
- Abende anlegen über das Formular auf der Terminseite.

### Spielplan und Ergebnisse
- Spielplan für Spieler mit Finale oben und eigener Gruppe. Andere Gruppen auf Knopfdruck.
- Ergebnisse eintragen, der Gegner bestätigt. Abweichende Ergebnisse werden bewusst gemeldet.
- Bestätigte Ergebnisse können nur vom Admin geändert werden.

### Ranglisten und Leinwand
- Rangliste des Abends und Gesamtrangliste (gewertete Abende, rollierendes 12-Monats-Fenster, ab 4 gewerteten Abenden).
- Leinwand ohne Anmeldung für den Beamer: Der Admin markiert einen Abend, die Seite zeigt Gruppen und Rangliste. Ansicht und Wechselzeit wählbar.

### Bekannte Einschränkungen in 1.0.0
- Keine automatische Auslosung zum Anmeldeschluss, der Admin lost am Spielabend aus.
- Keine E-Mail-Benachrichtigungen zu Terminen oder Auslosung (nur Anmelde-Mails).
- Die Gesamtrangliste zeigt alle Spieler mit Spielernamen. Ein Opt-in gibt es noch nicht.
- Kein Warteliste-Modus.
- Eigene Domain für den Mail-Absender (SPF, DKIM, DMARC) steht aus.
