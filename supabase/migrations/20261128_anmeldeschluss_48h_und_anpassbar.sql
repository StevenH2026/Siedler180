-- Anmeldeschluss standardmäßig 48 Stunden vor Beginn (vorher 24). Gilt für neu angelegte Abende
-- und für Abende, deren Datum/Uhrzeit geändert wird; bestehende Fristen bleiben unverändert.
create or replace function public.set_anmeldeschluss() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.beginn_at := (new.datum + new.beginn) at time zone 'Europe/Berlin';
  if new.anmeldeschluss is null
     or (tg_op = 'UPDATE'
         and (new.datum, new.beginn) is distinct from (old.datum, old.beginn)
         and new.anmeldeschluss = old.anmeldeschluss) then
    new.anmeldeschluss := new.beginn_at - interval '48 hours';
  end if;
  return new;
end $$;

-- Admin setzt den Anmeldeschluss eines Abends von Hand (z. B. gemeinsame Frist für Abfragetermine).
create or replace function public.anmeldeschluss_setzen(p_evening uuid, p_schluss timestamptz)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_beginn timestamptz;
  v_status text;
begin
  if not public.is_admin() then
    raise exception 'nur Admin' using errcode = '42501';
  end if;
  if p_schluss is null then
    raise exception 'Anmeldeschluss fehlt';
  end if;
  select beginn_at, status::text into v_beginn, v_status from public.evenings where id = p_evening;
  if not found then
    raise exception 'Abend nicht gefunden';
  end if;
  if v_status not in ('offen', 'geplant') then
    raise exception 'Der Abend ist nicht mehr offen';
  end if;
  if p_schluss > v_beginn then
    raise exception 'Der Anmeldeschluss muss vor Beginn des Abends liegen';
  end if;
  update public.evenings set anmeldeschluss = p_schluss where id = p_evening;
end;
$$;

revoke execute on function public.anmeldeschluss_setzen(uuid, timestamptz) from public, anon;
grant execute on function public.anmeldeschluss_setzen(uuid, timestamptz) to authenticated;
