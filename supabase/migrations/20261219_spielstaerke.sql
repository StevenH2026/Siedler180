-- Version 1.7.0: Spielstärke (Elo-Prinzip) in „Mein Archiv“, Regeln vom 17.12.2026.
-- Der Wert wird bei jedem Aufruf neu berechnet und nirgends gespeichert. Die Funktion liefert nur den Wert
-- des angemeldeten Spielers. Gespeichert wird nur, wer die Spielstärke für sich abgeschaltet hat.
-- Rückweg: supabase/rueckweg/20261219_spielstaerke_rueckweg.sql

create table public.spielstaerke_aus (
  user_id uuid primary key references public.profiles(id) on delete cascade
);
alter table public.spielstaerke_aus enable row level security;
create policy spielstaerke_aus_lesen on public.spielstaerke_aus for select to authenticated using (user_id = (select auth.uid()));
create policy spielstaerke_aus_setzen on public.spielstaerke_aus for insert to authenticated with check (user_id = (select auth.uid()));
create policy spielstaerke_aus_loeschen on public.spielstaerke_aus for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.spielstaerke_aus from anon, authenticated;
grant select, insert, delete on public.spielstaerke_aus to authenticated;

-- Regeln: Start 1000. Erwartung nach Elo (400er-Skala). Faktor 40 in den ersten 10 Spielen, danach 24 (je Spieler).
-- Ein 2:0 zählt 1,25-fach. Alle bestätigten Spiele gewerteter Abende zählen gleich, Pausen ändern nichts.
-- Wer abgeschaltet hat, für den wird nichts berechnet; seine Gegner rechnen gegen ihn mit dem Startwert 1000.
create function public.spielstaerke_mein() returns json
language plpgsql stable security definer set search_path to '' as $$
declare
  uid uuid := (select auth.uid());
  m record;
  wert jsonb := '{}';    -- Spieler -> aktueller Wert
  anzahl jsonb := '{}';  -- Spieler -> bisherige Spiele
  ra double precision; rb double precision; na integer; nb integer;
  erwartet double precision; ergebnis integer; faktor double precision;
  verlauf jsonb := '[]';
  ohne text[];           -- Spieler, die abgeschaltet haben
begin
  if uid is null then raise exception 'nicht angemeldet'; end if;
  if exists (select 1 from public.spielstaerke_aus where user_id = uid) then
    return json_build_object('aus', true);
  end if;
  select coalesce(array_agg(user_id::text), '{}') into ohne from public.spielstaerke_aus;
  for m in
    select s.spieler_a::text a, s.spieler_b::text b, s.legs_a, s.legs_b, e.id abend, e.beginn_at
      from public.matches s join public.evenings e on e.id = s.evening_id
     where e.status = 'gewertet' and s.bestaetigt_von is not null and s.legs_a is not null and s.legs_a <> s.legs_b
     order by e.beginn_at, e.id, s.eingetragen_am nulls first,
       (s.group_name like 'Finale Rang %' or s.group_name like 'KO %'), s.slot, s.reihe nulls first, s.id
  loop
    ra := coalesce((wert->>m.a)::double precision, 1000);
    rb := coalesce((wert->>m.b)::double precision, 1000);
    na := coalesce((anzahl->>m.a)::integer, 0);
    nb := coalesce((anzahl->>m.b)::integer, 0);
    erwartet := 1 / (1 + power(10::double precision, (rb - ra) / 400));
    ergebnis := case when m.legs_a > m.legs_b then 1 else 0 end;
    faktor := case when least(m.legs_a, m.legs_b) = 0 then 1.25 else 1 end;
    if not m.a = any(ohne) then
      ra := ra + (case when na < 10 then 40 else 24 end) * faktor * (ergebnis - erwartet);
      wert := wert || jsonb_build_object(m.a, ra);
      anzahl := anzahl || jsonb_build_object(m.a, na + 1);
    end if;
    if not m.b = any(ohne) then
      rb := rb - (case when nb < 10 then 40 else 24 end) * faktor * (ergebnis - erwartet);
      wert := wert || jsonb_build_object(m.b, rb);
      anzahl := anzahl || jsonb_build_object(m.b, nb + 1);
    end if;
    if uid::text in (m.a, m.b) then
      verlauf := verlauf || jsonb_build_object(
        'abend', m.abend, 'beginn_at', m.beginn_at,
        'sieg', (uid::text = m.a) = (ergebnis = 1),
        'wert', round(case when uid::text = m.a then ra else rb end));
    end if;
  end loop;
  return json_build_object('aus', false, 'verlauf', verlauf);
end;
$$;
revoke all on function public.spielstaerke_mein() from public, anon, authenticated;
grant execute on function public.spielstaerke_mein() to authenticated;
