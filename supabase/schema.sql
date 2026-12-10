-- Bichhat Field Survey: Supabase database set-up.
-- Run this whole file once in Supabase → SQL Editor → New query → Run.
-- Safe to run again: it only creates what is missing and replaces the functions and policies.
--
-- Who can do what (enforced by the database, not only by the app):
--   * Anyone can register, but a new account is 'pending' and can read or write nothing
--     except its own profile.
--   * Only an 'approved' surveyor can upload records and photos, and only as themselves.
--   * A surveyor can read and update only their own records. Nobody can delete records
--     (the app voids records instead).
--   * An admin (you) can read everything, approve or block accounts, and assign device IDs.
--
-- After you register in the app with your own email, make yourself admin by running
-- (replace the email):
--   update public.profiles set role = 'admin', status = 'approved' where email = 'YOUR_EMAIL_HERE';

-- ── Profiles ────────────────────────────────────────────────────────────────
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text not null,
  full_name   text not null default '',
  role        text not null default 'surveyor' check (role in ('surveyor', 'admin')),
  status      text not null default 'pending'  check (status in ('pending', 'approved', 'blocked')),
  device_id   text unique check (device_id ~ '^[A-Z0-9]{1,6}$'),
  note        text not null default '',
  created_at  timestamptz not null default now(),
  approved_at timestamptz,
  approved_by uuid references auth.users (id)
);

-- New sign-ups get a pending profile automatically.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'full_name', ''))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin' and status = 'approved');
$$;

create or replace function public.is_approved() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and status = 'approved');
$$;

-- Record who approved an account and when.
create or replace function public.profiles_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.id := old.id;
  new.email := old.email;
  new.created_at := old.created_at;
  if new.status = 'approved' and old.status is distinct from 'approved' then
    new.approved_at := now();
    new.approved_by := auth.uid();
  end if;
  return new;
end $$;

drop trigger if exists profiles_stamp on public.profiles;
create trigger profiles_stamp before update on public.profiles
  for each row execute function public.profiles_stamp();

alter table public.profiles enable row level security;

drop policy if exists "read own profile or admin" on public.profiles;
create policy "read own profile or admin" on public.profiles
  for select using (id = auth.uid() or public.is_admin());

drop policy if exists "admin updates profiles" on public.profiles;
create policy "admin updates profiles" on public.profiles
  for update using (public.is_admin()) with check (public.is_admin());

-- ── Records ─────────────────────────────────────────────────────────────────
-- One row per saved record. `rec` holds the complete record exactly as on the phone
-- (data, GPS, edit history); the other columns are copies for filtering and analysis.
create table if not exists public.records (
  record_id    text primary key,
  owner        uuid not null default auth.uid() references public.profiles (id),
  form         text not null,
  device_id    text not null,
  surveyor     text not null default '',
  session_id   text,
  local_date   date,
  status       text not null,
  void         boolean not null default false,
  quality_flag text,
  lat          double precision,
  lon          double precision,
  acc_m        double precision,
  updated_utc  timestamptz not null,
  rec          jsonb not null,
  uploaded_at  timestamptz not null default now()
);
create index if not exists records_form_idx  on public.records (form);
create index if not exists records_owner_idx on public.records (owner);
create index if not exists records_date_idx  on public.records (local_date);

-- The owner of a record can never be changed, and the upload time is set by the server.
create or replace function public.records_stamp() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    new.owner := old.owner;
  end if;
  new.uploaded_at := now();
  return new;
end $$;

drop trigger if exists records_stamp on public.records;
create trigger records_stamp before insert or update on public.records
  for each row execute function public.records_stamp();

alter table public.records enable row level security;

drop policy if exists "read own records or admin" on public.records;
create policy "read own records or admin" on public.records
  for select using ((owner = auth.uid() and public.is_approved()) or public.is_admin());

drop policy if exists "approved surveyors insert own records" on public.records;
create policy "approved surveyors insert own records" on public.records
  for insert with check (public.is_approved() and owner = auth.uid());

drop policy if exists "approved surveyors update own records" on public.records;
create policy "approved surveyors update own records" on public.records
  for update using ((owner = auth.uid() and public.is_approved()) or public.is_admin())
  with check ((owner = auth.uid() and public.is_approved()) or public.is_admin());
-- No delete policy: records cannot be deleted through the API.

-- ── Photos ──────────────────────────────────────────────────────────────────
create table if not exists public.photos (
  photo_id    text primary key,
  record_id   text not null references public.records (record_id),
  owner       uuid not null default auth.uid() references public.profiles (id),
  path        text not null,
  n           integer,
  kind        text,
  caption     text,
  time_utc    timestamptz,
  time_local  text,
  lat         double precision,
  lon         double precision,
  acc_m       double precision,
  bearing_deg double precision,
  mime        text,
  original_name text,
  uploaded_at timestamptz not null default now()
);
create index if not exists photos_record_idx on public.photos (record_id);

drop trigger if exists photos_stamp on public.photos;
create trigger photos_stamp before insert or update on public.photos
  for each row execute function public.records_stamp();

alter table public.photos enable row level security;

drop policy if exists "read own photos or admin" on public.photos;
create policy "read own photos or admin" on public.photos
  for select using ((owner = auth.uid() and public.is_approved()) or public.is_admin());

drop policy if exists "approved surveyors insert own photos" on public.photos;
create policy "approved surveyors insert own photos" on public.photos
  for insert with check (public.is_approved() and owner = auth.uid());

drop policy if exists "approved surveyors update own photos" on public.photos;
create policy "approved surveyors update own photos" on public.photos
  for update using ((owner = auth.uid() and public.is_approved()) or public.is_admin())
  with check ((owner = auth.uid() and public.is_approved()) or public.is_admin());

-- Private storage bucket for the photo files: <user id>/<record id>/<photo id>.<ext>
insert into storage.buckets (id, name, public)
values ('field-photos', 'field-photos', false)
on conflict (id) do nothing;

drop policy if exists "field photos: approved upload own folder" on storage.objects;
create policy "field photos: approved upload own folder" on storage.objects
  for insert with check (
    bucket_id = 'field-photos' and public.is_approved()
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "field photos: replace own" on storage.objects;
create policy "field photos: replace own" on storage.objects
  for update using (
    bucket_id = 'field-photos' and public.is_approved()
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "field photos: read own or admin" on storage.objects;
create policy "field photos: read own or admin" on storage.objects
  for select using (
    bucket_id = 'field-photos'
    and (public.is_admin() or (public.is_approved() and (storage.foldername(name))[1] = auth.uid()::text))
  );

-- ── API access ──────────────────────────────────────────────────────────────
-- Signed-in users reach the tables only through the policies above; anonymous visitors get nothing.
grant usage on schema public to authenticated;
grant select, update on public.profiles to authenticated;
grant select, insert, update on public.records, public.photos to authenticated;
revoke all on public.profiles, public.records, public.photos from anon;
grant execute on function public.is_admin(), public.is_approved() to authenticated;
