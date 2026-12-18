-- Rechteprüfung 18.12.2026 (Weg zu 2.0): überflüssige Freigaben entziehen. Keine App-Änderung.
-- - leinwand_daten: nur für angemeldete Admins sinnvoll (prüft is_admin), ohne Anmeldung nicht mehr aufrufbar.
-- - Trigger-Funktionen: lassen sich nicht direkt aufrufen; Trigger laufen ohne EXECUTE-Recht der Rolle weiter.
-- - keepalive bleibt für anon offen (GitHub-Workflow .github/workflows/keepalive.yml).
-- Rückweg: supabase/rueckweg/20261222_rechte_aufraeumen_rueckweg.sql

revoke execute on function public.leinwand_daten() from public, anon;

revoke execute on function public.matches_nach_ergebnis() from public, anon, authenticated;
revoke execute on function public.absage_nach_ergebnis_sperren() from public, anon, authenticated;
revoke execute on function public.matches_zeitstempel() from public, anon, authenticated;
revoke execute on function public.set_anmeldeschluss() from public, anon, authenticated;
