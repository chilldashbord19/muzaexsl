-- Run in the Supabase SQL Editor for a new Atelier workspace.
-- Replace owner@example.com with the owner's confirmed Auth email before running.
begin;
create schema if not exists atelier_private;
revoke all on schema atelier_private from public, anon;
grant usage on schema atelier_private to authenticated;

create table if not exists public.atelier_access (
  email text primary key check (email = lower(trim(email))),
  role text not null check (role in ('owner', 'member'))
);
alter table public.atelier_access enable row level security;

create or replace function atelier_private.access_role() returns text
language sql stable security definer set search_path = '' as $$
  select a.role from public.atelier_access a
  join auth.users u on lower(u.email) = a.email
  where u.id = (select auth.uid()) and u.email_confirmed_at is not null
  limit 1
$$;
revoke all on function atelier_private.access_role() from public, anon;
grant execute on function atelier_private.access_role() to authenticated;

drop policy if exists atelier_access_read on public.atelier_access;
create policy atelier_access_read on public.atelier_access for select to authenticated
  using ((select atelier_private.access_role()) = 'owner' or
    ((select atelier_private.access_role()) = 'member' and email = lower((select auth.jwt()) ->> 'email')));
drop policy if exists atelier_access_insert on public.atelier_access;
create policy atelier_access_insert on public.atelier_access for insert to authenticated
  with check ((select atelier_private.access_role()) = 'owner' and role = 'member');
drop policy if exists atelier_access_delete on public.atelier_access;
create policy atelier_access_delete on public.atelier_access for delete to authenticated
  using ((select atelier_private.access_role()) = 'owner' and role = 'member');
revoke all on public.atelier_access from anon, authenticated;
grant select, insert, delete on public.atelier_access to authenticated;

create table if not exists public.atelier_records (
  id text primary key,
  kind text not null check (kind in ('brand','tasks','assets','team','activity')),
  payload jsonb not null,
  version integer not null default 1,
  deleted boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.atelier_records enable row level security;
create or replace function atelier_private.bump_version() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.version := old.version + 1;
  new.updated_at := now();
  return new;
end $$;
revoke all on function atelier_private.bump_version() from public, anon, authenticated;
drop trigger if exists atelier_record_version on public.atelier_records;
create trigger atelier_record_version before update on public.atelier_records
  for each row execute function atelier_private.bump_version();
drop policy if exists atelier_records_member on public.atelier_records;
create policy atelier_records_member on public.atelier_records for all to authenticated
  using ((select atelier_private.access_role()) in ('owner','member'))
  with check ((select atelier_private.access_role()) in ('owner','member'));
revoke all on public.atelier_records from anon, authenticated;
grant select, insert, update on public.atelier_records to authenticated;

insert into storage.buckets (id, name, public) values ('atelier-materials','atelier-materials',false)
  on conflict (id) do nothing;
drop policy if exists atelier_storage_read on storage.objects;
create policy atelier_storage_read on storage.objects for select to authenticated
  using (bucket_id = 'atelier-materials' and (select atelier_private.access_role()) in ('owner','member'));
drop policy if exists atelier_storage_insert on storage.objects;
create policy atelier_storage_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'atelier-materials' and (select atelier_private.access_role()) in ('owner','member'));
drop policy if exists atelier_storage_delete on storage.objects;
create policy atelier_storage_delete on storage.objects for delete to authenticated
  using (bucket_id = 'atelier-materials' and (select atelier_private.access_role()) in ('owner','member'));

insert into public.atelier_access(email, role) values ('owner@example.com','owner')
  on conflict (email) do nothing;
commit;
