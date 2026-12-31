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
insert into storage.buckets (id, name, public)
values ('exhibit-photos', 'exhibit-photos', false)
on conflict (id) do update set public = false;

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
