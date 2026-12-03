-- Community photos for the GTA VI route map.
-- Run this whole file once in the Supabase dashboard (SQL Editor > New query > Run). It is safe to run again.
--
-- What it sets up
--   private.admins            who may approve photos (add yourself with the statement in the README)
--   public.photos             one row per submitted photo: pending until an admin approves it
--   bucket "submissions"      private. A signed-in user uploads here, into a folder named after their user id.
--                             Nobody but that user and the admins can read it, not even with the file's address.
--   bucket "photos"           public. Only admins can write to it; the map shows images from here.
--   public.progress           one row per account: which collectibles it has collected, and when each changed
--   sync_progress(changes)    the only way to write that row: merges what a browser sends into it
--   delete_my_account()       lets a signed-in person delete their own account
-- Approving a photo = an admin's browser re-encodes the submission, uploads it to "photos" and marks the row.
--
-- Every rule below is enforced by the database (row level security), not by the web page.

-- ---------------------------------------------------------------- admins
create schema if not exists private;
grant usage on schema private to anon, authenticated;

create table if not exists private.admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);

-- security definer: reads private.admins, which no API role can read directly.
create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.admins a where a.user_id = (select auth.uid()));
$$;
revoke all on function private.is_admin() from public;
grant execute on function private.is_admin() to anon, authenticated;

-- Lets the page ask "should I show the review screen?". Knowing the answer grants nothing.
create or replace function public.am_i_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select private.is_admin();
$$;
revoke all on function public.am_i_admin() from public;
grant execute on function public.am_i_admin() to anon, authenticated;

-- ---------------------------------------------------------------- photos
create table if not exists public.photos (
  id uuid primary key default gen_random_uuid(),
  -- the collectible's id in the map data, e.g. hidden-package-004
  item_id text not null check (item_id ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  status text not null default 'pending' check (status in ('pending', 'approved')),
  -- object in the private bucket "submissions": <uploader id>/<photo id>. Null once approved.
  submission_path text,
  -- object in the public bucket "photos": <item id>/<photo id>. Set when approved.
  public_path text unique,
  -- null once the person who sent it has deleted their account (only approved photos outlive it)
  uploader uuid default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  approved_at timestamptz,
  constraint photos_approved_has_public_path check ((status = 'approved') = (public_path is not null))
);

alter table public.photos alter column uploader drop not null; -- for projects created before delete_my_account()

create index if not exists photos_status_idx on public.photos (status, approved_at);
-- one pending photo per person and collectible
create unique index if not exists photos_one_pending_idx on public.photos (uploader, item_id) where status = 'pending';

alter table public.photos enable row level security;

revoke all on public.photos from anon, authenticated;
grant select on public.photos to anon;
grant select, insert, update, delete on public.photos to authenticated;

drop policy if exists "photos: anyone sees approved" on public.photos;
create policy "photos: anyone sees approved" on public.photos
  for select to anon, authenticated
  using (status = 'approved');

drop policy if exists "photos: see own and admin sees all" on public.photos;
create policy "photos: see own and admin sees all" on public.photos
  for select to authenticated
  using (uploader = (select auth.uid()) or (select private.is_admin()));

-- A normal user can only add a pending row, in their own name, pointing at their own upload.
drop policy if exists "photos: submit pending or admin adds" on public.photos;
create policy "photos: submit pending or admin adds" on public.photos
  for insert to authenticated
  with check (
    uploader = (select auth.uid())
    and (
      (select private.is_admin())
      or (
        status = 'pending'
        and public_path is null
        and approved_at is null
        and submission_path = (select auth.uid())::text || '/' || id::text
      )
    )
  );

drop policy if exists "photos: admin updates" on public.photos;
create policy "photos: admin updates" on public.photos
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

drop policy if exists "photos: admin deletes, user withdraws pending" on public.photos;
create policy "photos: admin deletes, user withdraws pending" on public.photos
  for delete to authenticated
  using ((select private.is_admin()) or (uploader = (select auth.uid()) and status = 'pending'));

-- At most 20 photos waiting for review per person.
create or replace function private.photos_pending_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.is_admin() then
    return new;
  end if;
  if (select count(*) from public.photos p where p.uploader = new.uploader and p.status = 'pending') >= 20 then
    raise exception 'Tienes demasiadas fotos pendientes de revisión (máximo 20).';
  end if;
  return new;
end;
$$;

drop trigger if exists photos_pending_limit on public.photos;
create trigger photos_pending_limit
  before insert on public.photos
  for each row execute function private.photos_pending_limit();

-- ---------------------------------------------------------------- storage
-- 1 MB and raster images only: the page shrinks and re-encodes every image before uploading.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('submissions', 'submissions', false, 1048576, array['image/webp', 'image/jpeg']),
  ('photos', 'photos', true, 1048576, array['image/webp', 'image/jpeg'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- How many files a user has in "submissions" (security definer: a policy on storage.objects cannot
-- query storage.objects itself without recursing).
create or replace function private.submission_count(uid text)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select count(*) from storage.objects o
  where o.bucket_id = 'submissions' and (storage.foldername(o.name))[1] = uid;
$$;
revoke all on function private.submission_count(text) from public;
grant execute on function private.submission_count(text) to authenticated;

drop policy if exists "submissions: upload into own folder" on storage.objects;
create policy "submissions: upload into own folder" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'submissions'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and private.submission_count((select auth.uid())::text) < 25
  );

drop policy if exists "submissions: read own, admin reads all" on storage.objects;
create policy "submissions: read own, admin reads all" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'submissions'
    and ((storage.foldername(name))[1] = (select auth.uid())::text or (select private.is_admin()))
  );

drop policy if exists "submissions: delete own, admin deletes all" on storage.objects;
create policy "submissions: delete own, admin deletes all" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'submissions'
    and ((storage.foldername(name))[1] = (select auth.uid())::text or (select private.is_admin()))
  );

-- "photos" is a public bucket: anyone can download by address, but only admins can change it.
drop policy if exists "photos bucket: admin uploads" on storage.objects;
create policy "photos bucket: admin uploads" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'photos' and (select private.is_admin()));

drop policy if exists "photos bucket: admin reads" on storage.objects;
create policy "photos bucket: admin reads" on storage.objects
  for select to authenticated
  using (bucket_id = 'photos' and (select private.is_admin()));

drop policy if exists "photos bucket: admin deletes" on storage.objects;
create policy "photos bucket: admin deletes" on storage.objects
  for delete to authenticated
  using (bucket_id = 'photos' and (select private.is_admin()));

-- ---------------------------------------------------------------- progress
-- The page keeps a person's progress in their browser; this is the copy that follows them to their
-- other devices. marks is { "<collectible id>": [1 or 0, time in ms] }: collected or not, and when that
-- last changed. Ids the map no longer has are kept: the map data changes and they may come back.
create table if not exists public.progress (
  user_id uuid primary key references auth.users (id) on delete cascade,
  marks jsonb not null default '{}'::jsonb check (jsonb_typeof(marks) = 'object'),
  updated_at timestamptz not null default now()
);

alter table public.progress enable row level security;

-- Reading your own row is allowed; writing goes through sync_progress() only, so nobody can store
-- anything but well-formed marks, however they call the API.
revoke all on public.progress from anon, authenticated;
grant select on public.progress to authenticated;

drop policy if exists "progress: see own" on public.progress;
create policy "progress: see own" on public.progress
  for select to authenticated
  using (user_id = (select auth.uid()));

-- Merges changes into the caller's row and returns the result. For each collectible the change with
-- the later time wins, so two devices that were both offline end up agreeing whatever order they
-- sync in. security definer: it is the only writer of public.progress.
create or replace function public.sync_progress(changes jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  -- a browser with a wrong clock must not be able to pin a mark in the far future
  latest numeric := floor(extract(epoch from now()) * 1000) + 300000;
  merged jsonb;
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if changes is null or jsonb_typeof(changes) <> 'object' then
    raise exception 'changes must be an object of marks';
  end if;
  if exists (
    select 1 from jsonb_each(changes) e
    where e.key !~ '^[a-z0-9][a-z0-9-]{0,79}$'
       or jsonb_typeof(e.value) <> 'array'
       or jsonb_array_length(e.value) <> 2
       or (e.value ->> 0) not in ('0', '1')
       or jsonb_typeof(e.value -> 1) <> 'number'
       or (e.value ->> 1)::numeric < 0
  ) then
    raise exception 'malformed mark';
  end if;

  insert into public.progress (user_id) values (uid) on conflict (user_id) do nothing;
  select p.marks into merged from public.progress p where p.user_id = uid for update;

  select coalesce(jsonb_object_agg(m.id, m.mark), '{}'::jsonb) into merged
  from (
    select coalesce(o.key, n.key) as id,
           case
             when o.key is null then n.mark
             when n.key is null then o.value
             when (n.mark ->> 1)::numeric > (o.value ->> 1)::numeric then n.mark
             else o.value
           end as mark
    from jsonb_each(merged) o
    full join (
      select c.key, jsonb_build_array((c.value ->> 0)::int, least(floor((c.value ->> 1)::numeric), latest)) as mark
      from jsonb_each(changes) c
    ) n on n.key = o.key
  ) m;

  -- far more than the map has ever had: a full row is about 200 kB
  if (select count(*) from jsonb_object_keys(merged)) > 5000 then
    raise exception 'too many marks';
  end if;

  update public.progress set marks = merged, updated_at = now() where user_id = uid;
  return merged;
end;
$$;
revoke all on function public.sync_progress(jsonb) from public, anon;
grant execute on function public.sync_progress(jsonb) to authenticated;

-- ---------------------------------------------------------------- deleting an account
-- Removes the caller's account and everything tied to it: their progress and the photos they sent that
-- are still waiting (those rows go with the account). Photos already approved stay on the map with no
-- author. The files of waiting photos live in the "submissions" bucket: the page deletes them first,
-- because storage files must be removed through the storage API, not from SQL.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  update public.photos set uploader = null where uploader = uid and status = 'approved';
  delete from auth.users where id = uid;
end;
$$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
