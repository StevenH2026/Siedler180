-- Rückweg zu 20261217_zeitmessung.sql: alte Fassungen, wörtlich aus der Live-Datenbank (17.12.2026).
-- Geprüft: Prüfsummen der Funktionen nach dem Rückweg identisch mit der Live-Fassung.

CREATE OR REPLACE FUNCTION public.matches_zeitstempel()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
$function$;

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
    update public.matches
       set gestartet_am = now(),
           spielmodus = coalesce(spielmodus, public.spielmodus_fuer(m.evening_id, m.group_name))
     where id = p_match
     returning gestartet_am into m.gestartet_am;
  end if;
  return m.gestartet_am;
end;
$function$;

alter table public.evenings alter column zielzeit_min set default 120;
update public.evenings set zielzeit_min = 120 where status = 'offen' and zielzeit_min = 150;
