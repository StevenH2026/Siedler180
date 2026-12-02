-- Version 1.2.0 (02.12.2026): Erkenntnisse aus dem ersten Spielabend (01.12.).
--  1. Spielmodus je Abend (501 Double Out, 301 Double Out, 501 Single Out) und Dauer je Spielrunde,
--     damit die Zeitschätzung beim Auslosen stimmt.
--  2. Uhrzeit je Ergebnis (eingetragen, bestätigt), um die Dauer später mit echten Daten nachzustellen.
--  3. „Abend vorzeitig beenden“: nur vollständig gespielte Runden zählen, offene Paarungen fallen weg.

alter table public.evenings
  add column if not exists spielmodus text not null default '501do'
    check (spielmodus in ('501do', '301do', '501so')),
  add column if not exists minuten_pro_runde integer
    check (minuten_pro_runde is null or minuten_pro_runde between 5 and 90),
  add column if not exists vorzeitig_beendet_am timestamptz;

comment on column public.evenings.minuten_pro_runde is
  'Geschätzte Dauer einer Spielrunde (ein Match Best of 3 je Board). Leer = Vorgabe des Spielmodus in der App.';

alter table public.matches
  add column if not exists eingetragen_am timestamptz,
  add column if not exists bestaetigt_am timestamptz;

-- Zeitstempel setzt die Datenbank, damit sie nicht von der Uhr des Handys abhängen.
create or replace function public.matches_zeitstempel() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.legs_a is distinct from old.legs_a or new.legs_b is distinct from old.legs_b then
    new.eingetragen_am := case when new.legs_a is null then null else now() end;
  end if;
  if new.bestaetigt_von is null then
    new.bestaetigt_am := null;
  elsif old.bestaetigt_von is null then
    new.bestaetigt_am := now();
  end if;
  return new;
end;
$$;

drop trigger if exists matches_zeitstempel on public.matches;
create trigger matches_zeitstempel before update on public.matches
  for each row execute function public.matches_zeitstempel();

-- Abend vorzeitig beenden (nur Admin).
-- Eine Runde (Gruppe + Runde) zählt nur, wenn alle ihre Spiele bestätigt sind. Ist eine Runde angefangen,
-- aber nicht fertig, bricht die Funktion ab: erst fertig spielen oder die Ergebnisse zurücksetzen.
-- Danach werden alle Spiele ohne Ergebnis gelöscht; gewertet wird wie gewohnt mit „Abend werten“.
create or replace function public.abend_vorzeitig_beenden(p_evening uuid)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  e public.evenings;
  angefangen text;
  geloescht integer;
begin
  if not public.is_admin() then
    raise exception 'Nur für Admins';
  end if;
  select * into e from public.evenings where id = p_evening for update;
  if not found then
    raise exception 'Abend nicht gefunden';
  end if;
  if e.status not in ('offen', 'geplant') then
    raise exception 'Der Abend ist schon gewertet oder abgesagt';
  end if;
  if not exists (select 1 from public.matches where evening_id = p_evening and bestaetigt_von is not null) then
    raise exception 'Noch kein bestätigtes Ergebnis. Ohne Ergebnisse bitte „Abend absagen“';
  end if;

  select string_agg(format('%s, Runde %s', group_name, runde), '; ' order by group_name, runde)
    into angefangen
  from (
    select group_name, runde
    from public.matches
    where evening_id = p_evening
    group by group_name, runde
    having bool_or(legs_a is not null) and bool_or(bestaetigt_von is null)
  ) r;
  if angefangen is not null then
    raise exception 'Angefangene Runde: %. Erst fertig spielen und bestätigen oder die Ergebnisse dort zurücksetzen.', angefangen;
  end if;

  delete from public.matches where evening_id = p_evening and bestaetigt_von is null;
  get diagnostics geloescht = row_count;

  update public.evenings set vorzeitig_beendet_am = now() where id = p_evening;
  return geloescht;
end;
$$;

revoke execute on function public.abend_vorzeitig_beenden(uuid) from public, anon;
grant execute on function public.abend_vorzeitig_beenden(uuid) to authenticated;

-- Leinwand: Spielmodus und vorzeitiges Ende mitliefern.
create or replace function public.leinwand_daten()
returns json
language sql stable security definer set search_path to 'public' as $function$
  select json_build_object(
    'abend', json_build_object('beginn_at', e.beginn_at, 'ort', e.ort, 'spielmodus', e.spielmodus,
                               'vorzeitig_beendet', e.vorzeitig_beendet_am is not null),
    'spiele', coalesce((
      select json_agg(json_build_object(
        'group_name', m.group_name,
        'runde', m.runde,
        'slot', m.slot,
        'board', m.board,
        'a', coalesce(pa.anzeigename, 'Unbekannt'),
        'b', coalesce(pb.anzeigename, 'Unbekannt'),
        'legs_a', m.legs_a,
        'legs_b', m.legs_b,
        'bestaetigt', m.bestaetigt_von is not null
      ))
      from public.matches m
      left join public.profiles pa on pa.id = m.spieler_a
      left join public.profiles pb on pb.id = m.spieler_b
      where m.evening_id = e.id
    ), '[]'::json),
    'ausbullen', coalesce((
      select json_agg(json_build_object(
        'group_name', b.group_name,
        'spieler', coalesce(p.anzeigename, 'Unbekannt'),
        'rang', b.rang
      ))
      from public.ausbullen b
      left join public.profiles p on p.id = b.player_id
      where b.evening_id = e.id
    ), '[]'::json)
  )
  from (
    select * from public.evenings
    where auf_leinwand
      and public.is_admin()
      and status not in ('gewertet', 'abgesagt')
      and beginn_at > now() - interval '12 hours'
    limit 1
  ) e;
$function$;
