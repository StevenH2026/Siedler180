-- Rückweg zu 20261209b_mitbringen_nach_anmeldeschluss.sql: Funktion entfernen.
-- Die App ab 1.4.2 ruft sie auf; danach also auch die App auf 1.4.1 zurücksetzen.
drop function if exists public.mitbringen_setzen(uuid, jsonb, text);
