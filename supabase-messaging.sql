begin;

create or replace function public.atelier_directory()
returns table(email text, role text)
language sql stable security definer set search_path = '' as $$
  select a.email, a.role from public.atelier_access a
  where (select atelier_private.access_role()) in ('owner', 'member')
  order by a.email
$$;
revoke all on function public.atelier_directory() from public, anon;
grant execute on function public.atelier_directory() to authenticated;

create or replace function atelier_private.is_recipient(address text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.atelier_access a where a.email = address)
$$;
revoke all on function atelier_private.is_recipient(text) from public, anon;
grant execute on function atelier_private.is_recipient(text) to authenticated;

create table if not exists public.atelier_messages (
  id uuid primary key default gen_random_uuid(),
  sender_email text not null default lower(auth.jwt() ->> 'email'),
  recipient_email text,
  body text not null check (char_length(trim(body)) between 1 and 4000),
  created_at timestamptz not null default now()
);
alter table public.atelier_messages enable row level security;
drop policy if exists atelier_messages_read on public.atelier_messages;
create policy atelier_messages_read on public.atelier_messages for select to authenticated
  using ((select atelier_private.access_role()) in ('owner', 'member') and
    (recipient_email is null or sender_email = lower((select auth.jwt()) ->> 'email')
      or recipient_email = lower((select auth.jwt()) ->> 'email')));
drop policy if exists atelier_messages_insert on public.atelier_messages;
create policy atelier_messages_insert on public.atelier_messages for insert to authenticated
  with check ((select atelier_private.access_role()) in ('owner', 'member')
    and sender_email = lower((select auth.jwt()) ->> 'email')
    and (recipient_email is null or atelier_private.is_recipient(recipient_email)));
revoke all on public.atelier_messages from anon, authenticated;
grant select on public.atelier_messages to authenticated;
grant insert (body, recipient_email) on public.atelier_messages to authenticated;
create index if not exists atelier_messages_created on public.atelier_messages(created_at desc);
commit;
