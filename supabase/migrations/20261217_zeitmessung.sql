-- Version 1.4.7: verlässliche Zeitmessung (Anlass: Spielabend 15.12.2026).
-- 1. Spielbeginn: setzt das erste gestartete Spiel des Abends, nicht mehr der Admin von Hand.
-- 2. Endzeit: eine spätere Korrektur des Ergebnisses ändert eingetragen_am nicht mehr.
--    Nach „Ergebnis zurücksetzen“ und neuer Eingabe gilt weiterhin die neue Uhrzeit.
-- 3. Zielzeit neuer und noch offener Abende 150 statt 120 Minuten (Ende des Kalendereintrags).
-- Rückweg: supabase/rueckweg/20261217_zeitmessung_rueckweg.sql

create or replace function public.matches_zeitstempel()
 returns trigger
 language plpgsql
 set search_path to ''
as $function$
begin
  if new.legs_a is null then
    new.eingetragen_am := null;
  elsif old.legs_a is null then
    new.eingetragen_am := now();
  end if;
  if new.bestaetigt_von is null then
    new.bestaetigt_am := null;
  elsif old.bestaetigt_von is null then
    new.bestaetigt_am := now();
  end if;
  return new;
end;
$function$;

create or replace function public.spiel_laeuft(p_match uuid)
 returns timestamp with time zone
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  m public.matches;
  uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'nicht angemeldet'; end if;
  select * into m from public.matches where id = p_match for update;
  if not found then raise exception 'Spiel nicht gefunden'; end if;
  if not (uid in (m.spieler_a, m.spieler_b) or public.is_admin()) then raise exception 'nicht beteiligt'; end if;
  if m.legs_a is not null then raise exception 'Das Spiel hat schon ein Ergebnis'; end if;
  if m.zugeordnet_am is null or m.board is null then raise exception 'Das Spiel ist noch keinem Board zugeordnet'; end if;
  if m.gestartet_am is null then
    update public.matches
       set gestartet_am = now(),
           spielmodus = coalesce(spielmodus, public.spielmodus_fuer(m.evening_id, m.group_name))
     where id = p_match
     returning gestartet_am into m.gestartet_am;
    update public.evenings
       set spielbeginn_am = m.gestartet_am
     where id = m.evening_id and spielbeginn_am is null;
  end if;
  return m.gestartet_am;
end;
$function$;

alter table public.evenings alter column zielzeit_min set default 150;
update public.evenings set zielzeit_min = 150 where status = 'offen' and zielzeit_min = 120;
