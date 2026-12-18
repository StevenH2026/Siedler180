# Dokumentation Siedler180 (Stand 1.9.0, 18.12.2026)

Technische Übersicht für Pflege und Weiterentwicklung. Für Spieler gibt es die [Spieler-Anleitung](spieler-anleitung.md), die Turnierregeln stehen in [turnierlogik.md](turnierlogik.md). [vor-auslieferung.md](vor-auslieferung.md) ist der Nachweis der Bereinigung vor dem Start (Oktober 2026) und wird nicht mehr fortgeschrieben. Was sich wann geändert hat, steht im [Changelog](../CHANGELOG.md).

## Überblick
- Statische Webseite (HTML, CSS, JavaScript als ES-Module), kein Build-Schritt.
- Hosting: GitHub Pages aus dem Repository `StevenH2026/Siedler180` (Branch `main`), Adresse https://stevenh2026.github.io/Siedler180/.
- Backend: Supabase (Postgres, Auth mit E-Mail-Code, Realtime). Projekt „Siedler180“ `pperengmwnidbtaqjlmv`, Region eu-central-1 (Frankfurt). Nicht verwechseln mit dem Projekt der Handball-App.
- Mail-Versand für die Anmeldung über Brevo (SMTP in Supabase eingetragen).
- Der Client nutzt nur den öffentlichen Publishable Key (`config.js`). Die Sicherheit liegt in den Zeilenrechten (RLS) und den Funktionen in der Datenbank.
- Keep-alive: `.github/workflows/keepalive.yml` ruft dreimal täglich `keepalive()` auf, damit das Free-Projekt nicht pausiert. Schlägt der Lauf fehl, schickt GitHub eine Mail. Nach 60 Tagen ohne Commit deaktiviert GitHub den Workflow.
- Registrierung ist offen (Entscheidung 18.12.2026): Jede neue E-Mail-Adresse bekommt beim ersten Code ein Konto. Fremde Konten löscht der Admin auf der Seite „Spieler“.

## Seiten
| Datei | Zweck |
|---|---|
| `index.html`, `app.js` | Hauptseite: Anmeldung, Startseite, Termine, Spielplan, Verwaltung |
| `styles.css` | Gemeinsame Gestaltung, Leinwand-Design ab Klasse `.leinwand` |
| `rangliste.html`, `rangliste.js` | Ranglisten in eigenem Fenster |
| `leinwand.html`, `leinwand.js` | Beamer-Anzeige, braucht die Admin-Anmeldung im selben Browser |
| `getraenke.js` | „Theke“ (Spieler) und „Getränke-Kasse“ (Admin) innerhalb der Hauptseite (seit 1.6.0) |
| `spielstaerke.js` | Abschnitt „Spielstärke“ in „Mein Archiv“ (seit 1.7.0) |
| `spieler.js` | Seite „Spieler“ für Admins: Konten, Zustimmung, fällige Löschungen (seit 1.8.0) |
| `anleitung.html` | Spieler-Anleitung, erzeugt aus `docs/spieler-anleitung.md` mit `python3 tools/anleitung.py`. Nicht von Hand ändern. |
| `datenschutz.html` | Impressum und Datenschutzerklärung (vom Vorstand genehmigt) |
| `src/version.js` | Versionsanzeige aller Seiten |

## Module in `src/`
| Modul | Inhalt |
|---|---|
| `draw.js` | Auslosung: `gruppenAnzahl`, `turnierModi` (alle Abläufe mit Zeitschätzung, Ziel 90–150 min ±15), `turnierModusMinuten` (Gesamtdauer eines Ablaufs, seit 1.8.1), `planEvening`, `planFinale`, `koDauer` |
| `spielmodus.js` | Spielmodi (501/301, Double/Single Out) mit Minuten je Spiel; Modus je Stufe: Vorrunde, K.-o.-Runde, Finale, Spiel um Platz 3 (seit 1.9.0). Gleiche Regel wie die Datenbankfunktion `spielmodus_fuer` |
| `gruppen.js` | Gruppentabelle (Legs gewonnen, Legs verloren, direkter Vergleich, Ausbullen) und Finalgruppen aus den Rängen |
| `abend.js` | Ranglisten und Tabellen eines Abends |
| `legquote.js` | Gesamtrangliste über gewertete Abende (12 Monate, mindestens 4 Abende) |
| `boards.js` | Boardweises Nachrücken (Regel wie `boards_nachruecken`), Board-Streifen, Zeitschätzung durch Simulation |
| `ko.js` | K.-o.-Baum für 7–8 Spieler: Aufbau, Folgespiele, Platzierung |
| `stand.js` | Fingerabdruck des gezeichneten Abends: erkennt verpasste Änderungen, wenn die Live-Verbindung ausfällt |
| `netz.js` | Zeitlimit (10 s) für Anfragen und deutsche Fehlertexte |
| `folien.js` | Welche Seiten die Leinwand je Phase und Ansicht zeigt („Automatisch“ und feste Ansichten) |
| `zeit.js` | Zeitmessung je Spiel (Start bis Ergebnis) |
| `getraenke.js` | Beträge, Summen, Gruppierung der Getränkebuchungen |
| `spielstaerke.js` | Darstellung und Erklärung der Spielstärke |
| `sicherung.js` | Dateiname, Frist und Vollständigkeitsprüfung der Sicherung vor einer Löschung |
| `avatar.js` | Profilbild verkleinern |
| `ics.js` | Kalenderdatei (.ics) für zugesagte Termine |
| `planning.js` | Prüfung der Monatsabdeckung, nicht eingebunden |

## Datenbank
Tabellen (alle mit RLS):
- `profiles` (Spielername, Profilbild, Ranglisten-Zustimmung), `contacts` (E-Mail, Telefon), `admins`
- `evenings`: Datum, Beginn, `beginn_at` (Europe/Berlin), Ort, `boards`, Status (`entwurf`, `offen`, `geplant`, `gewertet`, `freundschaftlich`, `abgesagt`), `anmeldeschluss`, `auf_leinwand`, `zielzeit_min`; Spielmodus `spielmodus`, `minuten_pro_runde`, `spielmodus_ko`, `spielmodus_finale`, `spielmodus_p3` (leer = wie Vorrunde bzw. bei Platz 3 wie Finale); `turniermodus` (`ko` oder leer), `ausgelost_am`, `spielbeginn_am`, `vorzeitig_beendet_am`
- `attendance`: Teilnahme je Spieler und Abend. Status `zugesagt`, `nur_equipment`, `abgesagt`. Mitbringen als Liste in `equipment_items` (jsonb)
- `matches`: Spiele mit Gruppe, Runde, Slot, Legs, Eintrag und Bestätigung; `board_plan` (aus der Auslosung), `board` (tatsächlich), `reihe`, `zugeordnet_am`, `gestartet_am`, `eingetragen_am`, `bestaetigt_am`, `ko_quelle_a/b` (K.-o.: „S|Spiel“ Sieger, „V|Spiel“ Verlierer), `spielmodus` (beim Start festgehalten)
- `ausbullen`: Reihenfolge bei unauflösbarem Gleichstand
- Getränke: `getraenke` (Preisliste), `getraenk_buchungen`, `getraenk_zahlungen`, `getraenke_einstellung` (Theke für alle frei, Testkonto, Löschfrist)
- `spielstaerke_aus`: wer die Spielstärke abgeschaltet hat
- `keepalive_heartbeat`: Zeitstempel des Keep-alive (ohne Policy, nur über die Funktion)

Wer was sieht (Zeilenrechte):
- Ohne Anmeldung: keine Tabelle. Aufrufbar nur `keepalive()` (Stand 18.12.2026).
- Angemeldete: Termine, Zu-/Absagen samt Mitbringen, Spiele, Ausbullen, Profile. Eigene Teilnahme bis zum Anmeldeschluss, eigene Absage auch danach; eigenes Profil.
- Nur eigene Zeilen: E-Mail/Telefon, Getränke, Zahlungen, Spielstärke-Schalter.
- Admin: alles. Die Admin-Liste lässt sich über die App nicht ändern.

Funktionen (Admin-Funktionen prüfen `is_admin()`, Spieler-Funktionen das eigene Konto):
- `is_admin()`
- Termine: `termin_anlegen()`, `termin_loeschen()` (nur ohne Spielplan), `anmeldeschluss_setzen()`, `abend_vorzeitig_beenden()`, `leinwand_setzen()`; Trigger `set_anmeldeschluss` (48 Stunden vor Beginn)
- Teilnahme: `mitbringen_setzen()` (auch nach dem Anmeldeschluss); Trigger `absage_nach_ergebnis_sperren`
- Auslosung: `auslosen()`, `finale_auslosen()`, `ko_auslosen()`, `ausbullen_setzen()`
- Spielbetrieb: `spiel_laeuft()`, `set_match_result()`, `confirm_match_result()` (Admin darf auch eigene Einträge bestätigen), `partie_vorziehen()`, `partie_zurueckstellen()`; Trigger `matches_zeitstempel`, `matches_nach_ergebnis` → intern `boards_nachruecken()`, `ko_fortschreiben()`, `ko_teilnehmer()`
- `spielmodus_fuer(abend, gruppe)` (intern): Modus eines Spiels nach Stufe
- `leinwand_daten()`: nur für angemeldete Admins, liefert den markierten Abend
- Getränke: `getraenke_frei()`, `getraenke_status()`, `getraenk_buchen()`, `getraenk_stornieren()`, `getraenk_nachtragen()`, `getraenke_abrechnen()`, `getraenke_zahlung_zuruecknehmen()`; intern `getraenke_abend()`; Trigger `getraenke_aufraeumen` auf `keepalive_heartbeat` löscht Bezahltes 12 Monate nach der Abrechnung
- `spielstaerke_mein()`: Elo, Start 1000, 400er-Skala, Faktor 40 in den ersten 10 Spielen, danach 24, 2:0 zählt 1,25-fach; nichts gespeichert außer `spielstaerke_aus`. Das Beispiel in `spielstaerke.js` und in der Anleitung hängt an diesen Werten.
- Konten und Löschen: `spieler_uebersicht()`, `sicherung_daten()`, `konto_loeschen()`, `ergebnisse_loeschen()`. Konten mit Ergebnissen oder offenen Getränken lassen sich nicht löschen, Ergebnisse erst nach Ablauf der Frist. Neue Tabellen immer in `sicherung_daten()` ergänzen.
- `keepalive()`: für den GitHub-Workflow
- Trigger `handle_new_user` auf `auth.users`: legt Profil und Kontakt an

Migrationen liegen in `supabase/migrations/` (37 Dateien), der Rückweg zu jeder Änderung seit Dezember in `supabase/rueckweg/`.

## Admin-Ablauf an einem Spielabend
1. Termin anlegen (Formular „Neuer Termin“ auf der Terminseite). Anmeldeschluss setzt die Datenbank 48 Stunden vor Beginn, in der Verwaltung änderbar.
2. Verwaltung des Abends, Unterseite **Vorbereitung**: Teilnehmer (Spieler mit „+ dazu“ / „✕ raus“ oder „Hinzufügen“), Spielmodus je Stufe, Boards, Turniermodus, Leinwand. **Auslosen**: Die Rückfrage nennt Boards, Gruppen, Dauer der Vorrunde und gesamt.
3. Unterseite **Spielbetrieb**: laufende und wartende Spiele, Partie vorziehen oder zurückstellen, Ergebnisse eintragen und bestätigen („Als Admin bestätigen“, wenn der Gegner nicht mehr da ist).
4. Unterseite **Turnier**: Finale bzw. K.-o.-Baum auslosen, sobald alle Vorrunden-Ergebnisse bestätigt sind; Ausbullen eintragen; Abend werten (er zählt dann für die Gesamtrangliste) oder, wenn es zu spät wird, vorzeitig beenden.
5. Unterseite **Notfall**: Abend absagen, Spielplan zurücksetzen, Termin löschen (nur ohne Spielplan). Ein abgesagter Abend lässt sich hier wieder öffnen.
6. Leinwand: Abend markieren, `leinwand.html` am Beamer-Rechner (Admin angemeldet). Ansicht „Automatisch“ oder feste Ansicht.
7. Getränke: Spieler buchen selbst unter „Theke“, der Admin trägt in der „Getränke-Kasse“ nach und rechnet am letzten Abend des Monats ab.

## Versionierung und Cache
- Die Versionsnummer steht in `src/version.js` und wird auf allen Seiten angezeigt. Jede Änderung wird eine eigene kleine Version mit Eintrag im Changelog.
- Der Browser lädt Module nach Dateiname. Bei jeder Änderung an einer Datei muss der `?v=`-Parameter in der importierenden Datei und im HTML erhöht werden. Sonst zeigt der Browser alte Versionen.
- Stylesheet: `styles.css?v=` in allen HTML-Dateien gleich halten.

## Tests
- `npm test` (Node, eingebauter Test-Runner). Stand 1.9.0: 149 Tests in `test/`.
- Die Tests laufen in Node. Browser-Fehler wie fehlende Node-Objekte fallen dort nicht auf; Oberfläche deshalb vor größeren Versionen an einem Testabend prüfen (zuletzt 18.12.2026, Testplan im Projektordner).

## Deployment
1. Vor jeder Datenbankänderung eine Sicherung (`Sicherungen/` im Projektordner).
2. Datenbankänderung als Migrationsdatei mit Rückweg ablegen und in Supabase einspielen. **Liest die neue App eine neue Spalte, zuerst die Migration, dann der Push.**
3. Versionsnummer, `?v=`-Parameter und Changelog aktualisieren, `npm test`.
4. Nach `main` pushen. GitHub Pages veröffentlicht nach ein bis zwei Minuten.
5. Rückweg: App auf den vorigen Commit, danach die Rückweg-Datei in der Datenbank.

## Bekannt offen
- Sofortige Löschung eines Kontos mit Ergebnissen ist nicht möglich (müsste anonymisiert werden), obwohl die Datenschutzerklärung die Löschung auf Wunsch zusagt.
- Sicherung vor dem Löschen erzwingt die App, nicht die Datenbank. Speichern über das Auswahlfenster am PC ist im Testabend 18.12.2026 echt getestet.
- Theke ist nur für Admins und das Testkonto freigeschaltet (Freigabe in der Getränke-Kasse).
- Gastspieler ohne Konto.
- Eigene Domain für den Absender bei Brevo (SPF, DKIM, DMARC).
- Data Privacy Framework (GitHub, Brevo-Unterauftragnehmer) beobachten.
- Automatische Auslosung, E-Mail-Benachrichtigungen mit ICS-Anhang und Planungsprüfung sind nicht geplant.
