-- Version 1.4.2 (09.12.2026), Entscheidung Steffen 09.12.2026:
-- Was jemand mitbringt (Board, Surround, Beleuchtung, Teppich), darf auch nach dem Anmeldeschluss
-- noch geändert werden. Zu- und Absagen bleiben wie bisher an den Anmeldeschluss gebunden.
-- Umsetzung als Funktion statt gelockerter RLS-Policy, weil eine Policy nicht prüfen kann,
-- welche Spalten sich ändern.
-- Erlaubt: eigene Teilnahme mit Status „zugesagt“ oder „nur Equipment“, Abend offen oder geplant,
-- noch kein Ergebnis an diesem Abend.
-- Rückweg: supabase/rueckweg/20261209b_mitbringen_nach_anmeldeschluss_rueckweg.sql

create or replace function public.mitbringen_setzen(p_evening uuid, p_items jsonb, p_text text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  uid uuid := (select auth.uid());
  e public.evenings;
  t public.attendance;
  item jsonb;
begin
  if uid is null then raise exception 'nicht angemeldet'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 4 then
    raise exception 'Ungültige Angabe zum Mitbringen';
  end if;
  for item in select * from jsonb_array_elements(p_items) loop
    if jsonb_typeof(item) <> 'object'
       or coalesce(item->>'art', '') not in ('board', 'surround', 'beleuchtung', 'teppich')
       or jsonb_typeof(item->'anzahl') <> 'number'
       or (item->>'anzahl')::numeric not between 1 and 20
       or (item->>'anzahl')::numeric <> floor((item->>'anzahl')::numeric) then
      raise exception 'Ungültige Angabe zum Mitbringen';
    end if;
  end loop;

  select * into e from public.evenings where id = p_evening;
  if not found then raise exception 'Abend nicht gefunden'; end if;
  if e.status not in ('offen', 'geplant') then
    raise exception 'Für diesen Abend kann nichts mehr geändert werden';
  end if;
  if exists (select 1 from public.matches m where m.evening_id = p_evening and m.legs_a is not null) then
    raise exception 'Mitbringen kann nicht mehr geändert werden: an diesem Abend liegen bereits Ergebnisse vor';
  end if;

  select * into t from public.attendance where evening_id = p_evening and player_id = uid for update;
  if not found or t.status not in ('zugesagt', 'nur_equipment') then
    raise exception 'Mitbringen geht nur mit Zusage oder „Nur Equipment“';
  end if;

  update public.attendance
     set equipment_items = p_items,
         equipment = nullif(left(coalesce(p_text, ''), 200), ''),
         updated_at = now()
   where evening_id = p_evening and player_id = uid;
end;
$function$;

revoke all on function public.mitbringen_setzen(uuid, jsonb, text) from public, anon;
grant execute on function public.mitbringen_setzen(uuid, jsonb, text) to authenticated;
