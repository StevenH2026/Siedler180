-- Version 1.4.3 (09.12.2026), Probeabend 09.12.: Seit 1.4.2 bestätigt ein Admin seine eigenen Spiele
-- nicht mehr automatisch. Ohne diese Änderung durfte er sie aber auch nicht von Hand bestätigen
-- („Eintragender kann nicht selbst bestätigen“). Ist der Gegner nicht da, blieb das Spiel offen und
-- der K.-o.-Baum ließ sich nicht auslosen.
-- Neu: Ein Admin darf ein selbst eingetragenes Ergebnis bestätigen. Die App bietet das nur in der
-- Verwaltung an, als eigenen Knopf mit Rückfrage („Als Admin bestätigen (Gegner nicht da)“).
-- Rückweg: supabase/rueckweg/20261209c_admin_bestaetigt_eigenen_eintrag_rueckweg.sql

create or replace function public.confirm_match_result(p_match uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  m public.matches;
  uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'nicht angemeldet'; end if;
  select * into m from public.matches where id = p_match;
  if not found then raise exception 'Match nicht gefunden'; end if;
  if m.spieler_a is null or m.spieler_b is null then raise exception 'Die Paarung steht noch nicht fest'; end if;
  if m.legs_a is null then raise exception 'noch kein Ergebnis eingetragen'; end if;
  if m.eingetragen_von = uid and not public.is_admin() then raise exception 'Eintragender kann nicht selbst bestätigen'; end if;
  if not (uid in (m.spieler_a, m.spieler_b) or public.is_admin()) then
    raise exception 'nicht beteiligt';
  end if;
  update public.matches set bestaetigt_von = uid where id = p_match;
end $function$;
