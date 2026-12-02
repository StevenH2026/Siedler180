-- Version 1.2.4: eigener Spielmodus fürs Finale (leer = wie Vorrunde).
alter table public.evenings
  add column if not exists spielmodus_finale text
    check (spielmodus_finale is null or spielmodus_finale in ('501do', '301do', '501so', '301so'));

-- Leinwand: Finalmodus mitliefern.
create or replace function public.leinwand_daten()
returns json
language sql stable security definer set search_path to 'public' as $function$
  select json_build_object(
    'abend', json_build_object('beginn_at', e.beginn_at, 'ort', e.ort, 'spielmodus', e.spielmodus,
                               'spielmodus_finale', e.spielmodus_finale,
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
