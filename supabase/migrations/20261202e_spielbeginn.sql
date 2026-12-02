-- Version 1.3.1: Startpunkt für die Zeitmessung der ersten Runde.
--  ausgelost_am:   setzt die Datenbank beim Auslosen (Ersatz-Startpunkt)
--  spielbeginn_am: setzt der Admin mit „Spielbeginn“, wenn die erste Runde wirklich anfängt (hat Vorrang)
alter table public.evenings
  add column if not exists ausgelost_am timestamptz,
  add column if not exists spielbeginn_am timestamptz;

create or replace function public.auslosen(p_evening uuid, p_matches jsonb)
 returns integer
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  n integer;
begin
  if not public.is_admin() then
    raise exception 'nur Admin darf auslosen' using errcode = '42501';
  end if;
  if exists (select 1 from matches where evening_id = p_evening and legs_a is not null) then
    raise exception 'Es gibt bereits eingetragene Ergebnisse, Auslosung nicht möglich';
  end if;

  delete from matches where evening_id = p_evening;

  insert into matches (evening_id, group_name, runde, slot, board, spieler_a, spieler_b)
  select p_evening,
         m->>'group',
         (m->>'runde')::integer,
         (m->>'slot')::integer,
         (m->>'board')::smallint,
         (m->>'a')::uuid,
         (m->>'b')::uuid
  from jsonb_array_elements(p_matches) as m;

  get diagnostics n = row_count;

  -- Zeitmessung: Auslosung als Ersatz-Startpunkt; ein früher gesetzter Spielbeginn gilt nicht mehr.
  update evenings set ausgelost_am = now(), spielbeginn_am = null where id = p_evening;
  return n;
end;
$function$;
