-- Version 1.8.0: Seite „Spieler“ für Admins. Übersicht der Konten und fällige Löschungen laut Datenschutzerklärung
-- (Abschnitt 7): Konto spätestens 24 Monate nach der letzten Teilnahme, Ergebnisse 12 Monate nach Ende des
-- Kalenderjahres. Gelöscht wird nie automatisch, nur vom Admin. Die App verlangt vorher eine gespeicherte Sicherung (sicherung_daten).
-- Keine neuen Tabellen. Rückweg: supabase/rueckweg/20261220_spieler_rueckweg.sql

create function public.spieler_uebersicht() returns json
language plpgsql stable security definer set search_path to '' as $$
declare
  v_heute date := (now() at time zone 'Europe/Berlin')::date;
begin
  if not public.is_admin() then raise exception 'nur Admin' using errcode = '42501'; end if;
  return json_build_object(
    'heute', v_heute,
    'konten', (
      select coalesce(json_agg(json_build_object(
        'id', k.id, 'name', k.anzeigename, 'email', k.email, 'rangliste', k.rangliste_optin, 'seit', k.seit,
        'letzte', k.letzte, 'abende', k.abende, 'ergebnisse', k.ergebnisse, 'offen_cent', k.offen,
        'admin', k.admin, 'loeschen_ab', k.ab, 'faellig', k.ab <= v_heute and not k.admin) order by lower(k.anzeigename) nulls first), '[]')
      from (
        select q.*, (coalesce(q.letzte, q.seit) + interval '24 months')::date ab
        from (
          select p.id, p.anzeigename, c.email, p.rangliste_optin, (p.created_at at time zone 'Europe/Berlin')::date seit,
            -- Teilnahme: vergangener, nicht abgesagter Abend mit Zusage (Spieler oder nur Equipment) oder mit einem Spiel
            (select max(e.datum) from public.evenings e
              where e.status <> 'abgesagt' and e.beginn_at <= now()
                and (exists (select 1 from public.attendance a where a.evening_id = e.id and a.player_id = p.id and a.status in ('zugesagt', 'nur_equipment'))
                  or exists (select 1 from public.matches m where m.evening_id = e.id and p.id in (m.spieler_a, m.spieler_b)))) letzte,
            (select count(distinct m.evening_id) from public.matches m where p.id in (m.spieler_a, m.spieler_b)) abende,
            (select count(*) from public.matches m where p.id in (m.spieler_a, m.spieler_b, m.eingetragen_von, m.bestaetigt_von)) ergebnisse,
            (select coalesce(sum(b.anzahl * b.preis_cent), 0) from public.getraenk_buchungen b where b.spieler_id = p.id and b.zahlung_id is null) offen,
            exists (select 1 from public.admins x where x.user_id = p.id) admin
          from public.profiles p left join public.contacts c on c.user_id = p.id
        ) q
      ) k),
    'ergebnisse', (
      select coalesce(json_agg(json_build_object('jahr', j.jahr, 'abende', j.abende, 'spiele', j.spiele,
        'loeschen_ab', make_date(j.jahr + 2, 1, 1), 'faellig', make_date(j.jahr + 2, 1, 1) <= v_heute) order by j.jahr), '[]')
      from (select extract(year from e.datum)::integer jahr, count(distinct e.id) abende, count(*) spiele
              from public.matches m join public.evenings e on e.id = m.evening_id group by 1) j));
end;
$$;

-- Vollständige Datensicherung als JSON, gleicher Aufbau wie die bisherigen Dateien sicherung-JJJJ-MM-TT.json,
-- dazu die Getränketabellen und spielstaerke_aus. Enthält E-Mail-Adressen, darum nur für Admins.
create function public.sicherung_daten() returns json
language plpgsql stable security definer set search_path to '' as $$
begin
  if not public.is_admin() then raise exception 'nur Admin' using errcode = '42501'; end if;
  return json_build_object(
    'exportiert_am', now(),
    'hinweis', 'Datensicherung Siedler180, in der App vor einer Löschung gespeichert (public-Tabellen + auth-Zuordnung id/E-Mail). Kein Komplett-Backup. Nach 6 Monaten löschen.',
    'auth_users', (select coalesce(json_agg(json_build_object('id', t.id, 'email', t.email, 'created_at', t.created_at) order by t.id), '[]') from auth.users t),
    'profiles', (select coalesce(json_agg(to_jsonb(t) order by t.id), '[]') from public.profiles t),
    'contacts', (select coalesce(json_agg(to_jsonb(t) order by t.user_id), '[]') from public.contacts t),
    'admins', (select coalesce(json_agg(to_jsonb(t) order by t.user_id), '[]') from public.admins t),
    'evenings', (select coalesce(json_agg(to_jsonb(t) order by t.datum, t.id), '[]') from public.evenings t),
    'attendance', (select coalesce(json_agg(to_jsonb(t) order by t.evening_id, t.player_id), '[]') from public.attendance t),
    'matches', (select coalesce(json_agg(to_jsonb(t) order by t.id), '[]') from public.matches t),
    'ausbullen', (select coalesce(json_agg(to_jsonb(t) order by t.evening_id, t.group_name, t.player_id), '[]') from public.ausbullen t),
    'getraenke', (select coalesce(json_agg(to_jsonb(t) order by t.sortierung, t.id), '[]') from public.getraenke t),
    'getraenk_buchungen', (select coalesce(json_agg(to_jsonb(t) order by t.id), '[]') from public.getraenk_buchungen t),
    'getraenk_zahlungen', (select coalesce(json_agg(to_jsonb(t) order by t.id), '[]') from public.getraenk_zahlungen t),
    'getraenke_einstellung', (select coalesce(json_agg(to_jsonb(t)), '[]') from public.getraenke_einstellung t),
    'spielstaerke_aus', (select coalesce(json_agg(to_jsonb(t) order by t.user_id), '[]') from public.spielstaerke_aus t));
end;
$$;

-- Konto samt Profil, Kontaktdaten, Teilnahmen und bezahlten Getränken löschen. p_name ist der eingetippte Name zur Sicherheit.
create function public.konto_loeschen(p_spieler uuid, p_name text) returns void
language plpgsql security definer set search_path to '' as $$
declare
  p public.profiles;
begin
  if not public.is_admin() then raise exception 'nur Admin' using errcode = '42501'; end if;
  select * into p from public.profiles where id = p_spieler for update;
  if not found then raise exception 'Das Konto gibt es nicht mehr'; end if;
  if exists (select 1 from public.admins where user_id = p_spieler) then raise exception 'Admin-Konten lassen sich hier nicht löschen'; end if;
  if coalesce(p.anzeigename, 'ohne Namen') is distinct from btrim(p_name) then raise exception 'Der eingetippte Name stimmt nicht'; end if;
  if exists (select 1 from public.matches m where p_spieler in (m.spieler_a, m.spieler_b, m.eingetragen_von, m.bestaetigt_von)) then
    raise exception 'Zu diesem Konto gibt es noch Ergebnisse';
  end if;
  if exists (select 1 from public.getraenk_buchungen where spieler_id = p_spieler and zahlung_id is null) then
    raise exception 'Bei diesem Konto sind noch Getränke offen';
  end if;
  delete from auth.users where id = p_spieler;
end;
$$;

-- Ergebnisse eines Kalenderjahres löschen, erst nach Ablauf der Frist. Termine und Teilnahmen bleiben.
create function public.ergebnisse_loeschen(p_jahr integer) returns integer
language plpgsql security definer set search_path to '' as $$
declare
  n integer;
begin
  if not public.is_admin() then raise exception 'nur Admin' using errcode = '42501'; end if;
  if p_jahr is null or make_date(p_jahr + 2, 1, 1) > (now() at time zone 'Europe/Berlin')::date then
    raise exception 'Die Ergebnisse dieses Jahres sind noch nicht fällig';
  end if;
  delete from public.ausbullen b using public.evenings e where e.id = b.evening_id and extract(year from e.datum) = p_jahr;
  delete from public.matches m using public.evenings e where e.id = m.evening_id and extract(year from e.datum) = p_jahr;
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function public.spieler_uebersicht(), public.sicherung_daten(), public.konto_loeschen(uuid, text), public.ergebnisse_loeschen(integer) from public, anon, authenticated;
grant execute on function public.spieler_uebersicht(), public.sicherung_daten(), public.konto_loeschen(uuid, text), public.ergebnisse_loeschen(integer) to authenticated;
