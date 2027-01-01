-- Museum Map: paste this whole file into Supabase > SQL Editor and click Run.
-- It is safe to run more than once, including after an earlier version.

create table if not exists public.exhibits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null,
  user_input text,
  museum_name text not null,
  room_note text,
  lat double precision not null,
  lng double precision not null,
  wikipedia_title text,
  wikipedia_url text,
  wikipedia_summary text,
  wikipedia_thumb text,
  photo_path text,
  visibility text not null default 'private' check (visibility in ('private', 'friends')),
  created_at timestamptz not null default now()
);

-- Brings tables made by the earlier script up to date.
alter table public.exhibits alter column user_id set default auth.uid();
alter table public.exhibits add column if not exists wikidata_id text;
alter table public.exhibits add column if not exists photo_note text;
alter table public.exhibits add column if not exists artist_name text;
alter table public.exhibits add column if not exists artist_link text;
alter table public.exhibits add column if not exists artist_note text;

-- Articles and images may only come from Wikipedia. An artist's own link must be a web address, and text stays a sensible size.
alter table public.exhibits drop constraint if exists exhibits_safe_content;
alter table public.exhibits add constraint exhibits_safe_content check (
  (wikipedia_url is null or wikipedia_url ~ '^https://en\.wikipedia\.org/')
  and (wikipedia_thumb is null or wikipedia_thumb ~ '^https://[a-z]+\.wikimedia\.org/')
  and (wikidata_id is null or wikidata_id ~ '^Q[0-9]+$')
  and coalesce(length(photo_note), 0) <= 3000
  and (artist_link is null or artist_link ~ '^https?://[^\s]+$')
  and coalesce(length(artist_link), 0) <= 300
  and coalesce(length(artist_name), 0) <= 160
  and coalesce(length(artist_note), 0) <= 2000
  and lat between -90 and 90
  and lng between -180 and 180
  and length(title) <= 300
  and length(museum_name) <= 300
  and coalesce(length(user_input), 0) <= 2000
  and coalesce(length(room_note), 0) <= 300
  and coalesce(length(wikipedia_summary), 0) <= 10000
) not valid;

alter table public.exhibits enable row level security;

revoke all on public.exhibits from anon;
grant select, insert, update, delete on public.exhibits to authenticated;

drop policy if exists "Read own or shared exhibits" on public.exhibits;
create policy "Read own or shared exhibits" on public.exhibits
  for select to authenticated
  using ((select auth.uid()) = user_id or visibility = 'friends');

drop policy if exists "Insert own exhibits" on public.exhibits;
create policy "Insert own exhibits" on public.exhibits
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Update own exhibits" on public.exhibits;
create policy "Update own exhibits" on public.exhibits
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Delete own exhibits" on public.exhibits;
create policy "Delete own exhibits" on public.exhibits
  for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Private photo storage. Each person uploads into a folder named with their user id.
-- Only JPEGs up to 2 MB are accepted (the app sends about 200 KB).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('exhibit-photos', 'exhibit-photos', false, 2097152, array['image/jpeg'])
on conflict (id) do update set
  public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Museum Map upload own photos" on storage.objects;
create policy "Museum Map upload own photos" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'exhibit-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "Museum Map read own or shared photos" on storage.objects;
create policy "Museum Map read own or shared photos" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'exhibit-photos'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or exists (
        select 1 from public.exhibits e
        where e.photo_path = storage.objects.name
          and e.visibility = 'friends'
          and e.user_id::text = (storage.foldername(storage.objects.name))[1]
      )
    )
  );

drop policy if exists "Museum Map delete own photos" on storage.objects;
create policy "Museum Map delete own photos" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'exhibit-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- Hard daily limit on Gemini lookups, shared by everyone on this map.
create table if not exists public.ai_usage (
  day date primary key,
  lookups integer not null default 0
);
alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon, authenticated;

create or replace function public.use_ai_lookup() returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  used integer;
begin
  insert into public.ai_usage as u (day, lookups) values (current_date, 1)
  on conflict (day) do update set lookups = u.lookups + 1 where u.lookups < 100
  returning u.lookups into used;
  return used is not null;
end;
$$;
revoke all on function public.use_ai_lookup() from public, anon;
grant execute on function public.use_ai_lookup() to authenticated;
