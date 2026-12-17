-- Rückweg zu 20261220_spieler.sql. Daten gehen dabei nicht verloren; bereits Gelöschtes kommt nicht zurück.
drop function if exists public.spieler_uebersicht(), public.sicherung_daten(), public.konto_loeschen(uuid, text), public.ergebnisse_loeschen(integer);
