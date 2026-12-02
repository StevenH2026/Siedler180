-- Version 1.3.0: Profilbild als klein gerechnetes JPEG (Data-URL) im Profil.
-- Sichtbar wie der Spielername: nur für angemeldete Nutzer (Richtlinie profiles_select).
alter table public.profiles
  add column if not exists avatar text
    constraint profiles_avatar_check
    check (avatar is null or (avatar like 'data:image/jpeg;base64,%' and char_length(avatar) <= 60000));
