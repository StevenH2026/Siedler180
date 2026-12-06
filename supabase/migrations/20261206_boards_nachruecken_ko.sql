-- Version 1.4.0 (06.12.2026, Konzept-Turnierbaum-Boardstreifen.md vom 04.12.2026)
--  1. Boardweises Nachrücken: Wird ein Board frei (Ergebnis eingetragen), bekommt es die nächste spielbare
--     Partie. Pausenregel 5 Minuten. Gleiche Regel wie src/boards.js.
--  2. „Spiel läuft“ (Startzeit je Spiel), „Vorziehen“ und „Zurückstellen“ (nur Admins).
--  3. K.-o.-Baum für 7–8 Spieler: Folgespiele mit offenen Plätzen (Quelle „S|<Spiel>“ = Sieger,
--     „V|<Spiel>“ = Verlierer), die Datenbank setzt die Spieler nach der Bestätigung ein.
--
-- Bedeutung der Board-Spalten ab jetzt:
--  board_plan     Board aus der Auslosung (Vorschlag)
--  board          tatsächliches Board, gesetzt beim Zuordnen (vorher leer)
--  reihe          Spielreihenfolge (Auslosung: Runde * 100 + Board; zurückstellen tauscht sie)
--  zugeordnet_am  Partie ist einem Board zugeordnet („dran“)
--  gestartet_am   „Spiel läuft“ getippt; leer = Startzeit ungenau (Zuordnung gilt)

alter table public.evenings
  add column if not exists turniermodus text check (turniermodus is null or turniermodus = 'ko');

alter table public.matches
  add column if not exists board_plan smallint check (board_plan is null or board_plan >= 1),
  add column if not exists reihe integer,
  add column if not exists zugeordnet_am timestamptz,
  add column if not exists gestartet_am timestamptz,
  add column if not exists ko_quelle_a text,
  add column if not exists ko_quelle_b text;

-- K.-o.-Folgespiele haben bis zur Entscheidung keine Spieler, dafür eine Quelle.
alter table public.matches alter column spieler_a drop not null;
alter table public.matches alter column spieler_b drop not null;
alter table public.matches drop constraint if exists matches_spieler_oder_quelle;
alter table public.matches add constraint matches_spieler_oder_quelle
  check ((spieler_a is not null or ko_quelle_a is not null) and (spieler_b is not null or ko_quelle_b is not null));

-- Bestehende Spiele: ausgelostes Board und Reihenfolge übernehmen. Gespielte Spiele gelten als zugeordnet.
update public.matches
   set board_plan = coalesce(board_plan, board),
       reihe = coalesce(reihe, slot * 100 + coalesce(board, 0)),
       zugeordnet_am = case when legs_a is not null then coalesce(zugeordnet_am, eingetragen_am, now()) else zugeordnet_am end
 where board_plan is null or reihe is null;

create index if not exists matches_evening_idx on public.matches (evening_id);

-- ---------------------------------------------------------------------------------------------
-- Nachrücken: alle freien Boards der laufenden Phase belegen (aufsteigend).
create or replace function public.boards_nachruecken(p_evening uuid, p_ausser uuid default null)
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_phase integer;
  v_boards integer;
  v_wahl uuid;
  v_anzahl integer := 0;
begin
  -- Gleichzeitige Ergebnisse am selben Abend nacheinander verarbeiten.
  perform 1 from public.evenings where id = p_evening for update;

  select max(case when group_name like 'Finale Rang %' or group_name like 'KO %' then 1 else 0 end)
    into v_phase
    from public.matches where evening_id = p_evening and legs_a is null;
  if v_phase is null then return 0; end if;

  select max(coalesce(board_plan, board)) into v_boards
    from public.matches
   where evening_id = p_evening
     and (case when group_name like 'Finale Rang %' or group_name like 'KO %' then 1 else 0 end) = v_phase;
  if v_boards is null then return 0; end if;

  for b in 1..v_boards loop
    if exists (select 1 from public.matches
                where evening_id = p_evening and board = b and zugeordnet_am is not null and legs_a is null) then
      continue;
    end if;
    v_wahl := null;
    select m.id into v_wahl
      from public.matches m
     where m.evening_id = p_evening
       and m.legs_a is null
       and m.zugeordnet_am is null
       and m.spieler_a is not null and m.spieler_b is not null
       and (p_ausser is null or m.id <> p_ausser)
       and not exists (
         select 1 from public.matches o
          where o.evening_id = p_evening and o.board is not null and o.zugeordnet_am is not null and o.legs_a is null
            and (o.spieler_a in (m.spieler_a, m.spieler_b) or o.spieler_b in (m.spieler_a, m.spieler_b)))
     order by
       -- Pausenregel: wer in den letzten 5 Minuten fertig wurde, nur wenn sonst nichts spielbar ist
       exists (
         select 1 from public.matches r
          where r.evening_id = p_evening and r.legs_a is not null
            and r.eingetragen_am > now() - interval '5 minutes'
            and (r.spieler_a in (m.spieler_a, m.spieler_b) or r.spieler_b in (m.spieler_a, m.spieler_b))),
       coalesce(m.reihe, m.slot * 100 + coalesce(m.board_plan, 0)),
       coalesce(m.board_plan, -1) <> b
     limit 1;
    if v_wahl is null then continue; end if;
    update public.matches set board = b, zugeordnet_am = now(), gestartet_am = null where id = v_wahl;
    v_anzahl := v_anzahl + 1;
  end loop;
  return v_anzahl;
end;
$$;

revoke execute on function public.boards_nachruecken(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- K.-o.: Teilnehmer aus einer Quelle („S|<Spiel>“ Sieger, „V|<Spiel>“ Verlierer), nur nach Bestätigung.
create or replace function public.ko_teilnehmer(p_evening uuid, p_quelle text)
returns uuid
language sql
stable
security definer
set search_path to ''
as $$
  select case
           when split_part(p_quelle, '|', 1) = 'S'
             then case when m.legs_a > m.legs_b then m.spieler_a else m.spieler_b end
           else case when m.legs_a > m.legs_b then m.spieler_b else m.spieler_a end
         end
    from public.matches m
   where m.evening_id = p_evening
     and m.group_name = split_part(p_quelle, '|', 2)
     and m.legs_a is not null
     and m.bestaetigt_von is not null
   limit 1;
$$;

revoke execute on function public.ko_teilnehmer(uuid, text) from public, anon, authenticated;

-- K.-o.: alle Folgespiele mit den aktuellen Siegern und Verlierern füllen.
-- Ändert sich ein Teilnehmer eines Spiels, das schon ein Ergebnis hat, wird abgebrochen.
-- Ändert sich ein Teilnehmer eines zugeordneten Spiels, kommt es zurück in die Warteschlange.
create or replace function public.ko_fortschreiben(p_evening uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  d record;
  v_a uuid;
  v_b uuid;
begin
  for d in
    select id, group_name, spieler_a, spieler_b, ko_quelle_a, ko_quelle_b, legs_a
      from public.matches
     where evening_id = p_evening and (ko_quelle_a is not null or ko_quelle_b is not null)
     order by reihe
  loop
    v_a := case when d.ko_quelle_a is null then d.spieler_a else public.ko_teilnehmer(p_evening, d.ko_quelle_a) end;
    v_b := case when d.ko_quelle_b is null then d.spieler_b else public.ko_teilnehmer(p_evening, d.ko_quelle_b) end;
    if v_a is distinct from d.spieler_a or v_b is distinct from d.spieler_b then
      if d.legs_a is not null then
        raise exception 'Das Folgespiel „%“ hat schon ein Ergebnis. Erst dort das Ergebnis zurücksetzen.',
          replace(d.group_name, 'KO ', '');
      end if;
      update public.matches
         set spieler_a = v_a, spieler_b = v_b, board = null, zugeordnet_am = null, gestartet_am = null
       where id = d.id;
    end if;
  end loop;
end;
$$;

revoke execute on function public.ko_fortschreiben(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Nach jedem Ergebnis (eintragen, ändern, bestätigen, zurücksetzen): K.-o. fortschreiben, Boards belegen.
create or replace function public.matches_nach_ergebnis()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if pg_trigger_depth() > 1 then return null; end if;
  -- Ergebnis zurückgesetzt und das Board ist inzwischen belegt: zurück in die Warteschlange.
  if new.legs_a is null and old.legs_a is not null and new.board is not null
     and exists (select 1 from public.matches o
                  where o.evening_id = new.evening_id and o.id <> new.id and o.board = new.board
                    and o.zugeordnet_am is not null and o.legs_a is null) then
    update public.matches set board = null, zugeordnet_am = null, gestartet_am = null where id = new.id;
  end if;
  if exists (select 1 from public.matches where evening_id = new.evening_id and ko_quelle_a is not null or
             evening_id = new.evening_id and ko_quelle_b is not null) then
    perform public.ko_fortschreiben(new.evening_id);
  end if;
  perform public.boards_nachruecken(new.evening_id);
  return null;
end;
$$;

drop trigger if exists matches_nach_ergebnis on public.matches;
create trigger matches_nach_ergebnis
  after update of legs_a, legs_b, bestaetigt_von on public.matches
  for each row
  when (old.legs_a is distinct from new.legs_a or old.legs_b is distinct from new.legs_b
        or old.bestaetigt_von is distinct from new.bestaetigt_von)
  execute function public.matches_nach_ergebnis();

-- ---------------------------------------------------------------------------------------------
-- Ergebnis eintragen und bestätigen: nur, wenn die Paarung feststeht (K.-o.).
create or replace function public.set_match_result(p_match uuid, p_legs_a integer, p_legs_b integer)
returns void
language plpgsql
security definer
set search_path to ''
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
        bestaetigt_von = case when public.is_admin() then uid else null end
    where id = p_match;
end
$function$;

create or replace function public.confirm_match_result(p_match uuid)
returns void
language plpgsql
security definer
set search_path to ''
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
  if m.eingetragen_von = uid then raise exception 'Eintragender kann nicht selbst bestätigen'; end if;
  if not (uid in (m.spieler_a, m.spieler_b) or public.is_admin()) then
    raise exception 'nicht beteiligt';
  end if;
  update public.matches set bestaetigt_von = uid where id = p_match;
end $function$;

-- ---------------------------------------------------------------------------------------------
-- „Spiel läuft“: einer der beiden Spieler oder ein Admin, keine Bestätigung, der erste Tipp zählt.
create or replace function public.spiel_laeuft(p_match uuid)
returns timestamptz
language plpgsql
security definer
set search_path to ''
as $$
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
$$;

revoke execute on function public.spiel_laeuft(uuid) from public, anon;
grant execute on function public.spiel_laeuft(uuid) to authenticated;

-- „Auf Board X vorziehen“ (nur Admin): eine wartende Partie sofort einem Board zuordnen.
-- Steht dort eine Partie, die noch nicht läuft, kommt sie zurück in die Warteschlange.
create or replace function public.partie_vorziehen(p_match uuid, p_board integer)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  m public.matches;
  belegt public.matches;
begin
  if not public.is_admin() then raise exception 'Nur für Admins' using errcode = '42501'; end if;
  if p_board is null or p_board < 1 or p_board > 20 then raise exception 'Ungültiges Board'; end if;
  select * into m from public.matches where id = p_match;
  if not found then raise exception 'Spiel nicht gefunden'; end if;
  perform 1 from public.evenings where id = m.evening_id for update;
  if m.legs_a is not null then raise exception 'Das Spiel hat schon ein Ergebnis'; end if;
  if m.spieler_a is null or m.spieler_b is null then raise exception 'Die Paarung steht noch nicht fest'; end if;
  if m.gestartet_am is not null then raise exception 'Das Spiel läuft schon'; end if;
  if m.board = p_board and m.zugeordnet_am is not null then return; end if;
  -- Spieler an einem anderen Board? (Die Partie am Ziel-Board zählt nicht, wenn sie noch nicht läuft.)
  if exists (select 1 from public.matches o
              where o.evening_id = m.evening_id and o.id <> m.id and o.board is not null
                and o.zugeordnet_am is not null and o.legs_a is null
                and not (o.board = p_board and o.gestartet_am is null)
                and (o.spieler_a in (m.spieler_a, m.spieler_b) or o.spieler_b in (m.spieler_a, m.spieler_b))) then
    raise exception 'Ein Spieler dieser Partie steht gerade an einem anderen Board';
  end if;
  select * into belegt from public.matches
   where evening_id = m.evening_id and board = p_board and zugeordnet_am is not null and legs_a is null and id <> m.id;
  if found then
    if belegt.gestartet_am is not null then
      raise exception 'An Board % läuft gerade ein Spiel. Erst das Ergebnis eintragen.', p_board;
    end if;
    update public.matches set board = null, zugeordnet_am = null, gestartet_am = null where id = belegt.id;
  end if;
  update public.matches set board = p_board, zugeordnet_am = now(), gestartet_am = null where id = m.id;
  -- War die Partie an einem anderen Board zugeordnet, wird dieses frei.
  perform public.boards_nachruecken(m.evening_id, belegt.id);
end;
$$;

revoke execute on function public.partie_vorziehen(uuid, integer) from public, anon;
grant execute on function public.partie_vorziehen(uuid, integer) to authenticated;

-- „Zurückstellen“ (nur Admin): eine noch nicht laufende Partie hinter die nächste wartende schieben.
-- Ist sie einem Board zugeordnet, wird das Board frei und bekommt eine andere Partie.
create or replace function public.partie_zurueckstellen(p_match uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  m public.matches;
  n public.matches;
begin
  if not public.is_admin() then raise exception 'Nur für Admins' using errcode = '42501'; end if;
  select * into m from public.matches where id = p_match;
  if not found then raise exception 'Spiel nicht gefunden'; end if;
  perform 1 from public.evenings where id = m.evening_id for update;
  if m.legs_a is not null then raise exception 'Das Spiel hat schon ein Ergebnis'; end if;
  if m.gestartet_am is not null then raise exception 'Das Spiel läuft schon'; end if;
  select * into n from public.matches
   where evening_id = m.evening_id and id <> m.id and legs_a is null and zugeordnet_am is null
     and reihe >= m.reihe
   order by reihe, id
   limit 1;
  if found then
    update public.matches set reihe = n.reihe + 1 where id = m.id;
    -- Alles dahinter um eins verschieben, damit die Reihenfolge eindeutig bleibt.
    update public.matches set reihe = reihe + 1
     where evening_id = m.evening_id and id <> m.id and id <> n.id and reihe > n.reihe;
  end if;
  update public.matches set board = null, zugeordnet_am = null, gestartet_am = null where id = m.id;
  perform public.boards_nachruecken(m.evening_id, m.id);
end;
$$;

revoke execute on function public.partie_zurueckstellen(uuid) from public, anon;
grant execute on function public.partie_zurueckstellen(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Auslosen: ausgelostes Board als Vorschlag, Reihenfolge Runde * 100 + Board, dann Boards belegen.
-- Neu: p_turniermodus ('ko' = K.-o.-Baum nach der Vorrunde, sonst Finalgruppen).
drop function if exists public.auslosen(uuid, jsonb);
create or replace function public.auslosen(p_evening uuid, p_matches jsonb, p_turniermodus text default null)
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

  update evenings
     set ausgelost_am = now(), spielbeginn_am = null,
         turniermodus = case when p_turniermodus = 'ko' then 'ko' else null end
   where id = p_evening;
  perform public.boards_nachruecken(p_evening);
  return n;
end;
$function$;

revoke execute on function public.auslosen(uuid, jsonb, text) from public, anon;
grant execute on function public.auslosen(uuid, jsonb, text) to authenticated;

-- Finale (Finalgruppen) auslosen: wie bisher, Boards per Nachrücken.
create or replace function public.finale_auslosen(p_evening uuid, p_matches jsonb)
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
$function$;

-- K.-o.-Baum auslosen (7–8 Spieler, nach der Vorrunde). p_matches: [{group, reihe, board, a, b, quelle_a, quelle_b}]
create or replace function public.ko_auslosen(p_evening uuid, p_matches jsonb)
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
  if (select count(distinct group_name) from matches
       where evening_id = p_evening and group_name not like 'Finale Rang %' and group_name not like 'KO %') <> 2 then
    raise exception 'Der K.-o.-Baum braucht genau zwei Vorrundengruppen';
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
    raise exception 'In der K.-o.-Runde gibt es bereits eingetragene Ergebnisse, Auslosung nicht möglich';
  end if;
  if exists (select 1 from jsonb_array_elements(p_matches) m where m->>'group' not like 'KO %') then
    raise exception 'Ungültiger Spielname im K.-o.-Baum';
  end if;

  delete from matches where evening_id = p_evening and (group_name like 'Finale Rang %' or group_name like 'KO %');

  insert into matches (evening_id, group_name, runde, slot, board_plan, reihe, spieler_a, spieler_b, ko_quelle_a, ko_quelle_b)
  select p_evening,
         m->>'group',
         1,
         (m->>'reihe')::integer,
         (m->>'board')::smallint,
         (m->>'reihe')::integer,
         nullif(m->>'a', '')::uuid,
         nullif(m->>'b', '')::uuid,
         nullif(m->>'quelle_a', ''),
         nullif(m->>'quelle_b', '')
  from jsonb_array_elements(p_matches) as m;

  get diagnostics n = row_count;
  update evenings set turniermodus = 'ko' where id = p_evening;
  perform public.boards_nachruecken(p_evening);
  return n;
end;
$function$;

revoke execute on function public.ko_auslosen(uuid, jsonb) from public, anon;
grant execute on function public.ko_auslosen(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Leinwand: zusätzlich Kennung, Boards, Zeiten, K.-o.-Quellen, Turniermodus.
create or replace function public.leinwand_daten()
 returns json
 language sql
 stable security definer
 set search_path to 'public'
as $function$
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
$function$;

-- Laufende Abende (bereits ausgelost) sofort nach den neuen Regeln belegen.
do $$
declare e record;
begin
  for e in select distinct evening_id from public.matches where legs_a is null loop
    perform public.boards_nachruecken(e.evening_id);
  end loop;
end $$;
