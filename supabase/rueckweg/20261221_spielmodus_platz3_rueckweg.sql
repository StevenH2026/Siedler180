-- Rückweg zu 20261221_spielmodus_platz3.sql (Version 1.9.0): alte Fassungen, wörtlich aus der Datenbank vom 18.12.2026.
-- Danach App auf 1.8.1 (a76e6d2) zurücksetzen. Die Spalte spielmodus_p3 wird gelöscht; gespeicherte Werte gehen verloren.

CREATE OR REPLACE FUNCTION public.spielmodus_fuer(p_evening uuid, p_group text)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select case
    when p_group in ('KO Finale', 'KO Spiel um Platz 3') or p_group like 'Finale Rang %'
      then coalesce(e.spielmodus_finale, e.spielmodus, '501do')
    when p_group like 'KO %'
      then coalesce(e.spielmodus_ko, e.spielmodus, '501do')
    else coalesce(e.spielmodus, '501do')
  end
  from public.evenings e
  where e.id = p_evening;
$function$;
revoke all on function public.spielmodus_fuer(uuid, text) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.leinwand_daten()
 RETURNS json
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select json_build_object(
    'abend', json_build_object('beginn_at', e.beginn_at, 'ort', e.ort, 'spielmodus', e.spielmodus,
                               'spielmodus_finale', e.spielmodus_finale,
                               'spielmodus_ko', e.spielmodus_ko,
                               'turniermodus', e.turniermodus,
                               'vorzeitig_beendet', e.vorzeitig_beendet_am is not null),
    'spiele', coalesce((
      select json_agg(json_build_object(
        'id', m.id,
        'group_name', m.group_name,
        'runde', m.runde,
        'slot', m.slot,
        'board', m.board,
        'board_plan', m.board_plan,
        'reihe', m.reihe,
        'zugeordnet_am', m.zugeordnet_am,
        'gestartet_am', m.gestartet_am,
        'eingetragen_am', m.eingetragen_am,
        'ko_quelle_a', m.ko_quelle_a,
        'ko_quelle_b', m.ko_quelle_b,
        'a', case when m.spieler_a is null then null else coalesce(pa.anzeigename, 'Unbekannt') end,
        'b', case when m.spieler_b is null then null else coalesce(pb.anzeigename, 'Unbekannt') end,
        'legs_a', m.legs_a,
        'legs_b', m.legs_b,
        'bestaetigt', m.bestaetigt_von is not null,
        'spielmodus', coalesce(m.spielmodus, public.spielmodus_fuer(m.evening_id, m.group_name))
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

alter table public.evenings drop column if exists spielmodus_p3;
