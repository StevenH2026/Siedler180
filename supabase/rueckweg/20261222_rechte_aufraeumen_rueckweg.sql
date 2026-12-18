-- Rückweg zu 20261222_rechte_aufraeumen.sql: Freigaben wie vor dem 18.12.2026.
-- Vorher: leinwand_daten {postgres, anon, authenticated}; Trigger-Funktionen ohne eigene Rechteliste (= für alle).
grant execute on function public.leinwand_daten() to anon;

grant execute on function public.matches_nach_ergebnis() to public;
grant execute on function public.absage_nach_ergebnis_sperren() to public;
grant execute on function public.matches_zeitstempel() to public;
grant execute on function public.set_anmeldeschluss() to public;
