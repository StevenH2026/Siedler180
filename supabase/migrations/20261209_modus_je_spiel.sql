-- Version 1.4.2 (09.12.2026)
--  1. Spielmodus je Spiel: Der Modus wird beim Start („Spiel an Board X starten“) bzw. spätestens beim
--     Eintragen des Ergebnisses im Spiel gespeichert. Ändert der Admin den Modus während des Abends,
--     gilt das nur für Spiele, die noch nicht begonnen haben. Gespielte Spiele behalten ihren Modus
--     (wichtig für die Auswertung der Spieldauer je Modus).
--  2. Drei Stufen: Vorrunde (spielmodus), K.-o.-Runde = Viertel-, Halbfinale, Platzierungsspiele
--     (spielmodus_ko, neu; leer = wie Vorrunde), Finale und Spiel um Platz 3 bzw. Finalgruppen
--     (spielmodus_finale; leer = wie Vorrunde).
--  3. Ein Admin, der selbst mitspielt, bestätigt sein eigenes Ergebnis nicht mehr automatisch.
--     Bei eigenen Spielen bestätigt der Gegner (oder ein Admin über die Verwaltung).
-- Rückweg: supabase/rueckweg/20261209_modus_je_spiel_rueckweg.sql

alter table public.evenings
  add column if not exists spielmodus_ko text
    check (spielmodus_ko is null or spielmodus_ko in ('501do', '301do', '501so', '301so'));

alter table public.matches
  add column if not exists spielmodus text
    check (spielmodus is null or spielmodus in ('501do', '301do', '501so', '301so'));

-- Regel: welcher Modus für ein Spiel gilt (gleiche Regel wie src/spielmodus.js, modusFuerSpiel).
create or replace function public.spielmodus_fuer(p_evening uuid, p_group text)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when p_group in ('KO Finale', 'KO Spiel um Platz 3') or p_group like 'Finale Rang %'
      then coalesce(e.spielmodus_finale, e.spielmodus, '501do')
    when p_group like 'KO %'
      then coalesce(e.spielmodus_ko, e.spielmodus, '501do')
    else coalesce(e.spielmodus, '501do')
  end
  from public.evenings e
  where e.id = p_evening;
$$;
revoke all on function public.spielmodus_fuer(uuid, text) from public, anon, authenticated;

-- Start: Startzeit und Modus festhalten.
create or replace function public.spiel_laeuft(p_match uuid)
returns timestamp with time zone
language plpgsql
security definer
set search_path = ''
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
  end if;
  return m.gestartet_am;
end;
$function$;

-- Ergebnis: Modus festhalten (falls ohne Start-Tipp gespielt); Admin bestätigt nur fremde Spiele sofort.
create or replace function public.set_match_result(p_match uuid, p_legs_a integer, p_legs_b integer)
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
        bestaetigt_von = case when public.is_admin() and uid not in (m.spieler_a, m.spieler_b) then uid else null end,
        spielmodus = coalesce(spielmodus, public.spielmodus_fuer(m.evening_id, m.group_name))
    where id = p_match;
end
$function$;

-- Leinwand: K.-o.-Modus des Abends und Modus je Spiel (gespeichert oder nach Regel).
create or replace function public.leinwand_daten()
returns json
language sql
stable security definer
set search_path = 'public'
as $function$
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

-- Bereits gespielte Spiele: Modus nach der damaligen Einstellung des Abends nachtragen
-- (bis heute wurde der Modus nie während eines Abends geändert).
update public.matches
   set spielmodus = public.spielmodus_fuer(evening_id, group_name)
 where legs_a is not null and spielmodus is null;
