-- Rückweg zu 20261209_modus_je_spiel.sql (Stand vor 1.4.2).
-- Die drei Funktionen sind wörtlich aus Sicherungen/komplett-2026-12-09/schema.sql übernommen.
-- Achtung: Die Spalten matches.spielmodus und evenings.spielmodus_ko werden gelöscht (Daten darin gehen verloren).
CREATE OR REPLACE FUNCTION public.spiel_laeuft(p_match uuid)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    update public.matches set gestartet_am = now() where id = p_match returning gestartet_am into m.gestartet_am;
  end if;
  return m.gestartet_am;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.set_match_result(p_match uuid, p_legs_a integer, p_legs_b integer)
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
  if (p_legs_a, p_legs_b) not in ((2,0),(2,1),(1,2),(0,2)) then
    raise exception 'ungültiges Ergebnis: %:%', p_legs_a, p_legs_b;
  end if;
  select * into m from public.matches where id = p_match;
  if not found then raise exception 'Match nicht gefunden'; end if;
  if m.spieler_a is null or m.spieler_b is null then raise exception 'Die Paarung steht noch nicht fest'; end if;
  if not (uid in (m.spieler_a, m.spieler_b) or public.is_admin()) then
    raise exception 'nicht beteiligt';
  end if;
  if m.bestaetigt_von is not null and not public.is_admin() then
    raise exception 'Ergebnis ist bereits bestätigt';
  end if;
  update public.matches
    set legs_a = p_legs_a,
        legs_b = p_legs_b,
        eingetragen_von = uid,
        bestaetigt_von = case when public.is_admin() then uid else null end
    where id = p_match;
end
$function$
;

CREATE OR REPLACE FUNCTION public.leinwand_daten()
 RETURNS json
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select json_build_object(
    'abend', json_build_object('beginn_at', e.beginn_at, 'ort', e.ort, 'spielmodus', e.spielmodus,
                               'spielmodus_finale', e.spielmodus_finale,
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
$function$
;

drop function if exists public.spielmodus_fuer(uuid, text);
alter table public.matches drop column if exists spielmodus;
alter table public.evenings drop column if exists spielmodus_ko;
