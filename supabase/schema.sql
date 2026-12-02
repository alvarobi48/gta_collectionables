-- Community photos for the GTA VI route map.
-- Run this whole file once in the Supabase dashboard (SQL Editor > New query > Run). It is safe to run again.
--
-- What it sets up
--   private.admins            who may approve photos (add yourself with the statement in the README)
--   public.photos             one row per submitted photo: pending until an admin approves it
--   bucket "submissions"      private. A signed-in user uploads here, into a folder named after their user id.
--                             Nobody but that user and the admins can read it, not even with the file's address.
--   bucket "photos"           public. Only admins can write to it; the map shows images from here.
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
  uploader uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  approved_at timestamptz,
  constraint photos_approved_has_public_path check ((status = 'approved') = (public_path is not null))
);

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
