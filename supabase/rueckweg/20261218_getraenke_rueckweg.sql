-- Rückweg zu 20261218_getraenke.sql. ACHTUNG: löscht alle Getränke, Buchungen und Zahlungen. Vorher sichern.
drop trigger if exists getraenke_aufraeumen on public.keepalive_heartbeat;
drop function if exists public.getraenke_aufraeumen(), public.getraenke_zahlung_zuruecknehmen(uuid),
  public.getraenke_abrechnen(uuid, integer, text, date), public.getraenk_nachtragen(uuid, uuid, uuid, uuid, integer),
  public.getraenk_stornieren(uuid), public.getraenk_buchen(uuid, uuid), public.getraenke_status(), public.getraenke_abend();

CREATE OR REPLACE FUNCTION public.termin_loeschen(p_evening uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.is_admin() then
    raise exception 'nur Admin' using errcode = '42501';
  end if;
  if exists (select 1 from public.matches where evening_id = p_evening) then
    raise exception 'Der Abend hat schon einen Spielplan. Bitte absagen statt löschen.';
  end if;
  delete from public.attendance where evening_id = p_evening;
  delete from public.evenings where id = p_evening;
end;
$function$;

drop table if exists public.getraenk_buchungen, public.getraenk_zahlungen, public.getraenke, public.getraenke_einstellung;
drop function if exists public.getraenke_frei();
