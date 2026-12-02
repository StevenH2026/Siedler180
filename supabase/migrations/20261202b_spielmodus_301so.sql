-- Version 1.2.1: Spielmodus 301 Single Out.
alter table public.evenings drop constraint if exists evenings_spielmodus_check;
alter table public.evenings add constraint evenings_spielmodus_check
  check (spielmodus in ('501do', '301do', '501so', '301so'));
