-- Version 1.6.0: „Theke“ (Konzept 11.12.2026, Datenschutz und Speicherdauer genehmigt 17.12.2026).
-- Geschrieben wird nur über Funktionen. Spieler lesen nur eigene Zeilen, Admins alle.
-- Rückweg: supabase/rueckweg/20261218_getraenke_rueckweg.sql (löscht auch alle Getränkedaten).

create table public.getraenke (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 40),
  preis_cent integer not null check (preis_cent between 0 and 10000),
  aktiv boolean not null default true,
  sortierung integer not null default 100
);
create unique index getraenke_name_eindeutig on public.getraenke (lower(btrim(name)));

-- Eine Zahlung begleicht immer alle offenen Buchungen eines Spielers (keine Teilzahlungen).
create table public.getraenk_zahlungen (
  id uuid primary key default gen_random_uuid(),
  spieler_id uuid not null references public.profiles(id) on delete cascade,
  betrag_cent integer not null check (betrag_cent >= 0),
  art text not null check (art in ('bar', 'karte', 'ueberweisung')),
  bezahlt_am date not null,
  vermerkt_von uuid references public.profiles(id) on delete set null,
  erstellt_am timestamptz not null default now()
);
create index getraenk_zahlungen_spieler on public.getraenk_zahlungen (spieler_id);

-- Name und Preis werden zum Zeitpunkt der Buchung festgehalten. Die Kennung vergibt das Handy:
-- Wird nach einem Funkloch noch einmal getippt, zählt dieselbe Buchung nicht doppelt.
create table public.getraenk_buchungen (
  id uuid primary key,
  spieler_id uuid not null references public.profiles(id) on delete cascade,
  abend_id uuid not null references public.evenings(id),
  getraenk_id uuid not null references public.getraenke(id),
  name text not null,
  preis_cent integer not null check (preis_cent >= 0),
  anzahl integer not null check (anzahl between 1 and 50),
  erstellt_am timestamptz not null default now(),
  erstellt_von uuid references public.profiles(id) on delete set null,
  zahlung_id uuid references public.getraenk_zahlungen(id) on delete cascade
);
create index getraenk_buchungen_spieler on public.getraenk_buchungen (spieler_id);
create index getraenk_buchungen_abend on public.getraenk_buchungen (abend_id);
create index getraenk_buchungen_getraenk on public.getraenk_buchungen (getraenk_id);
create index getraenk_buchungen_zahlung on public.getraenk_buchungen (zahlung_id);

-- Eine Zeile: Freigabe für alle, Testkonto vor der Freigabe, Löschfrist.
create table public.getraenke_einstellung (
  id smallint primary key default 1 check (id = 1),
  fuer_alle boolean not null default false,
  testkonto uuid references public.profiles(id) on delete set null,
  loeschfrist_monate integer not null default 12 check (loeschfrist_monate between 1 and 120)
);

insert into public.getraenke (name, preis_cent, sortierung) values
  ('Wasser (Flasche)', 150, 10), ('Bier 0,33 l', 150, 20), ('Schorle 0,4 l', 200, 30),
  ('Cola', 100, 40), ('Riesling (Flasche)', 400, 50), ('Rosé (Flasche)', 400, 60);
insert into public.getraenke_einstellung (id, testkonto)
  values (1, (select id from public.profiles where anzeigename = 'Testplayer01'));

-- ---------- Hilfsfunktionen ----------

-- Darf der angemeldete Nutzer die Seite sehen und buchen?
create function public.getraenke_frei() returns boolean
language sql stable security definer set search_path to '' as $$
  select (select auth.uid()) is not null and (public.is_admin() or exists (
    select 1 from public.getraenke_einstellung where fuer_alle or testkonto = (select auth.uid())));
$$;

-- Laufender Abend: ab 3 Stunden vor bis 12 Stunden nach Beginn, nicht abgesagt.
create function public.getraenke_abend() returns uuid
language sql stable security definer set search_path to '' as $$
  select id from public.evenings
   where status in ('offen', 'geplant', 'gewertet')
     and now() between beginn_at - interval '3 hours' and beginn_at + interval '12 hours'
   order by abs(extract(epoch from now() - beginn_at)) limit 1;
$$;

create function public.getraenke_status() returns json
language sql stable security definer set search_path to '' as $$
  select json_build_object('frei', public.getraenke_frei(),
    'abend', case when public.getraenke_frei() then public.getraenke_abend() end);
$$;

-- ---------- Spieler ----------

create function public.getraenk_buchen(p_id uuid, p_getraenk uuid) returns void
language plpgsql security definer set search_path to '' as $$
declare
  uid uuid := (select auth.uid());
  g public.getraenke;
  v_abend uuid := public.getraenke_abend();
begin
  if uid is null then raise exception 'nicht angemeldet'; end if;
  if not public.getraenke_frei() then raise exception 'Die Theke ist noch nicht freigeschaltet'; end if;
  if v_abend is null then raise exception 'Buchen geht nur am Spielabend'; end if;
  select * into g from public.getraenke where id = p_getraenk and aktiv;
  if not found then raise exception 'Dieses Getränk gibt es gerade nicht'; end if;
  insert into public.getraenk_buchungen (id, spieler_id, abend_id, getraenk_id, name, preis_cent, anzahl, erstellt_von)
    values (p_id, uid, v_abend, g.id, g.name, g.preis_cent, 1, uid)
    on conflict (id) do nothing;
end;
$$;

-- Spieler: eigene, selbst eingetragene Buchung des laufenden Abends. Admin: jede unbezahlte Buchung.
create function public.getraenk_stornieren(p_buchung uuid) returns void
language plpgsql security definer set search_path to '' as $$
declare
  uid uuid := (select auth.uid());
  b public.getraenk_buchungen;
begin
  if uid is null then raise exception 'nicht angemeldet'; end if;
  select * into b from public.getraenk_buchungen where id = p_buchung for update;
  if not found then return; end if; -- schon weg (z. B. zweimal getippt)
  if not public.is_admin() then
    if b.spieler_id <> uid then raise exception 'nicht beteiligt'; end if;
    if b.erstellt_von is distinct from uid then raise exception 'Das hat der Admin eingetragen. Bitte dort ändern lassen'; end if;
    if b.abend_id is distinct from public.getraenke_abend() then raise exception 'Rückgängig geht nur am selben Abend'; end if;
  end if;
  if b.zahlung_id is not null then raise exception 'Diese Buchung ist schon bezahlt'; end if;
  delete from public.getraenk_buchungen where id = p_buchung;
end;
$$;

-- ---------- Admin ----------

create function public.getraenk_nachtragen(p_id uuid, p_spieler uuid, p_abend uuid, p_getraenk uuid, p_anzahl integer) returns void
language plpgsql security definer set search_path to '' as $$
declare
  g public.getraenke;
begin
  if not public.is_admin() then raise exception 'nur Admin' using errcode = '42501'; end if;
  if p_anzahl is null or p_anzahl < 1 or p_anzahl > 50 then raise exception 'Anzahl muss zwischen 1 und 50 liegen'; end if;
  select * into g from public.getraenke where id = p_getraenk;
  if not found then raise exception 'Getränk nicht gefunden'; end if;
  insert into public.getraenk_buchungen (id, spieler_id, abend_id, getraenk_id, name, preis_cent, anzahl, erstellt_von)
    values (p_id, p_spieler, p_abend, g.id, g.name, g.preis_cent, p_anzahl, (select auth.uid()))
    on conflict (id) do nothing;
end;
$$;

-- Begleicht alles Offene. p_betrag ist der angezeigte Betrag: Hat der Spieler inzwischen gebucht, bricht es ab.
create function public.getraenke_abrechnen(p_spieler uuid, p_betrag integer, p_art text, p_bezahlt_am date) returns uuid
language plpgsql security definer set search_path to '' as $$
declare
  ids uuid[];
  summe integer;
  v_heute date := (now() at time zone 'Europe/Berlin')::date;
  v_id uuid;
begin
  if not public.is_admin() then raise exception 'nur Admin' using errcode = '42501'; end if;
  if p_bezahlt_am is null or p_bezahlt_am > v_heute or p_bezahlt_am < v_heute - 120 then raise exception 'Das Zahlungsdatum passt nicht'; end if;
  select array_agg(x.id), sum(x.anzahl * x.preis_cent) into ids, summe
    from (select * from public.getraenk_buchungen where spieler_id = p_spieler and zahlung_id is null for update) x;
  if ids is null then raise exception 'Es ist nichts offen'; end if;
  if summe is distinct from p_betrag then raise exception 'Der offene Betrag hat sich geändert. Bitte neu ansehen'; end if;
  insert into public.getraenk_zahlungen (spieler_id, betrag_cent, art, bezahlt_am, vermerkt_von)
    values (p_spieler, summe, p_art, p_bezahlt_am, (select auth.uid())) returning id into v_id;
  update public.getraenk_buchungen set zahlung_id = v_id where id = any(ids);
  return v_id;
end;
$$;

-- Zahlung irrtümlich vermerkt: Die Buchungen sind danach wieder offen.
create function public.getraenke_zahlung_zuruecknehmen(p_zahlung uuid) returns void
language plpgsql security definer set search_path to '' as $$
begin
  if not public.is_admin() then raise exception 'nur Admin' using errcode = '42501'; end if;
  update public.getraenk_buchungen set zahlung_id = null where zahlung_id = p_zahlung;
  delete from public.getraenk_zahlungen where id = p_zahlung;
end;
$$;

-- ---------- Löschfrist ----------

-- Bezahlte Buchungen samt Zahlung 12 Monate nach der Abrechnung löschen. Läuft mit dem Keep-alive dreimal täglich.
create function public.getraenke_aufraeumen() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  delete from public.getraenk_zahlungen
   where bezahlt_am < (now() at time zone 'Europe/Berlin')::date
     - make_interval(months => (select loeschfrist_monate from public.getraenke_einstellung where id = 1));
  return null;
end;
$$;
create trigger getraenke_aufraeumen after update on public.keepalive_heartbeat
  for each statement execute function public.getraenke_aufraeumen();

-- ---------- Termin löschen: verständliche Meldung, wenn schon Getränke gebucht sind ----------

create or replace function public.termin_loeschen(p_evening uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if not public.is_admin() then
    raise exception 'nur Admin' using errcode = '42501';
  end if;
  if exists (select 1 from public.matches where evening_id = p_evening) then
    raise exception 'Der Abend hat schon einen Spielplan. Bitte absagen statt löschen.';
  end if;
  if exists (select 1 from public.getraenk_buchungen where abend_id = p_evening) then
    raise exception 'Für den Abend sind Getränke gebucht. Bitte absagen statt löschen.';
  end if;
  delete from public.attendance where evening_id = p_evening;
  delete from public.evenings where id = p_evening;
end;
$function$;

-- ---------- Rechte ----------

alter table public.getraenke enable row level security;
alter table public.getraenk_buchungen enable row level security;
alter table public.getraenk_zahlungen enable row level security;
alter table public.getraenke_einstellung enable row level security;

create policy getraenke_lesen on public.getraenke for select to authenticated using ((select public.getraenke_frei()));
create policy getraenke_admin_neu on public.getraenke for insert to authenticated with check ((select public.is_admin()));
create policy getraenke_admin_aendern on public.getraenke for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy getraenk_buchungen_lesen on public.getraenk_buchungen for select to authenticated using (spieler_id = (select auth.uid()) or (select public.is_admin()));
create policy getraenk_zahlungen_lesen on public.getraenk_zahlungen for select to authenticated using (spieler_id = (select auth.uid()) or (select public.is_admin()));
create policy getraenke_einstellung_lesen on public.getraenke_einstellung for select to authenticated using ((select public.is_admin()));
create policy getraenke_einstellung_aendern on public.getraenke_einstellung for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

revoke all on public.getraenke, public.getraenk_buchungen, public.getraenk_zahlungen, public.getraenke_einstellung from anon, authenticated;
grant select, insert, update on public.getraenke to authenticated;
grant select on public.getraenk_buchungen, public.getraenk_zahlungen to authenticated;
grant select, update on public.getraenke_einstellung to authenticated;

revoke all on function public.getraenke_frei(), public.getraenke_abend(), public.getraenke_status(),
  public.getraenk_buchen(uuid, uuid), public.getraenk_stornieren(uuid),
  public.getraenk_nachtragen(uuid, uuid, uuid, uuid, integer),
  public.getraenke_abrechnen(uuid, integer, text, date), public.getraenke_zahlung_zuruecknehmen(uuid),
  public.getraenke_aufraeumen() from public, anon, authenticated;
grant execute on function public.getraenke_frei(), public.getraenke_status(),
  public.getraenk_buchen(uuid, uuid), public.getraenk_stornieren(uuid),
  public.getraenk_nachtragen(uuid, uuid, uuid, uuid, integer),
  public.getraenke_abrechnen(uuid, integer, text, date), public.getraenke_zahlung_zuruecknehmen(uuid) to authenticated;
