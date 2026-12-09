-- Rückweg zu 20261209c_admin_bestaetigt_eigenen_eintrag.sql: alte Fassung, wörtlich aus Sicherungen/komplett-2026-12-09/schema.sql.

CREATE OR REPLACE FUNCTION public.confirm_match_result(p_match uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  m public.matches;
  uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'nicht angemeldet'; end if;
  select * into m from public.matches where id = p_match;
  if not found then raise exception 'Match nicht gefunden'; end if;
  if m.spieler_a is null or m.spieler_b is null then raise exception 'Die Paarung steht noch nicht fest'; end if;
  if m.legs_a is null then raise exception 'noch kein Ergebnis eingetragen'; end if;
  if m.eingetragen_von = uid then raise exception 'Eintragender kann nicht selbst bestätigen'; end if;
  if not (uid in (m.spieler_a, m.spieler_b) or public.is_admin()) then
    raise exception 'nicht beteiligt';
  end if;
  update public.matches set bestaetigt_von = uid where id = p_match;
end $function$
;

CREATE OR REPLACE FUNCTION public.finale_auslosen(p_evening uuid, p_matches jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  n integer;
begin
  if not public.is_admin() then
    raise exception 'nur Admin darf auslosen' using errcode = '42501';
  end if;
  if not exists (
    select 1 from matches where evening_id = p_evening and group_name not like 'Finale Rang %' and group_name not like 'KO %'
  ) then
    raise exception 'Keine Gruppenspiele vorhanden, Finale nicht möglich';
  end if;
  if exists (
    select 1 from matches
    where evening_id = p_evening and group_name not like 'Finale Rang %' and group_name not like 'KO %' and bestaetigt_von is null
  ) then
    raise exception 'Die Gruppenphase ist noch nicht vollständig bestätigt';
  end if;
  if exists (
    select 1 from matches
    where evening_id = p_evening and (group_name like 'Finale Rang %' or group_name like 'KO %') and legs_a is not null
  ) then
    raise exception 'Im Finale gibt es bereits eingetragene Ergebnisse, Auslosung nicht möglich';
  end if;

  delete from matches where evening_id = p_evening and (group_name like 'Finale Rang %' or group_name like 'KO %');

  insert into matches (evening_id, group_name, runde, slot, board_plan, reihe, spieler_a, spieler_b)
  select p_evening,
         m->>'group',
         (m->>'runde')::integer,
         (m->>'slot')::integer,
         (m->>'board')::smallint,
         (m->>'slot')::integer * 100 + coalesce((m->>'board')::integer, 0),
         (m->>'a')::uuid,
         (m->>'b')::uuid
  from jsonb_array_elements(p_matches) as m;

  get diagnostics n = row_count;
  perform public.boards_nachruecken(p_evening);
  return n;
end;
$function$
;
