-- Neural "Tried it" v2 (post-launch, OPTIONAL — do NOT run before the
-- 22 Dec 2026 Product Hunt launch; v1 ships on public.comments with a
-- structured marker, see public/lib.js, so no manual SQL is needed).
--
-- When run (Supabase SQL Editor, project neural-social, idempotent),
-- this creates a dedicated table with server-enforced one-note-per-user
-- -per-post plus owner edit/delete. The client must then be switched to
-- read/write this table and migrate marker comments:
--   insert into public.tried_it (post_id, author_id, tried, worked, broke, created_at)
--   select post_id, author_id, ... from public.comments
--    where content like '🧪 Tried it · AI model test%'
--   on conflict (post_id, author_id) do nothing;
-- (parse the Tried:/Worked:/Broke: lines during that migration.)
--
-- Security pattern mirrors p0_identity_url_guard.sql: RLS on, public
-- read, insert/update/delete only own rows (auth.uid()), identity and
-- timestamps frozen on update, length caps, rate limit 20/hour.

create table if not exists public.tried_it (
  id bigint generated always as identity primary key,
  post_id bigint not null references public.posts(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  tried text not null check (char_length(tried) between 1 and 140),
  worked text not null check (char_length(worked) between 1 and 140),
  broke text check (broke is null or char_length(broke) <= 140),
  is_hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  unique (post_id, author_id)
);

create index if not exists tried_it_post_created_idx
  on public.tried_it (post_id, created_at desc);
create index if not exists tried_it_author_created_idx
  on public.tried_it (author_id, created_at desc);

alter table public.tried_it enable row level security;

drop policy if exists "tried_it public read" on public.tried_it;
create policy "tried_it public read" on public.tried_it
  for select using (not is_hidden);

drop policy if exists "tried_it insert own" on public.tried_it;
create policy "tried_it insert own" on public.tried_it
  for insert with check (auth.uid() = author_id);

drop policy if exists "tried_it update own" on public.tried_it;
create policy "tried_it update own" on public.tried_it
  for update using (auth.uid() = author_id)
  with check (auth.uid() = author_id);

drop policy if exists "tried_it delete own" on public.tried_it;
create policy "tried_it delete own" on public.tried_it
  for delete using (auth.uid() = author_id);

grant select on public.tried_it to anon, authenticated;
grant insert, update, delete on public.tried_it to authenticated;
grant select, insert, update, delete on public.tried_it to service_role;

-- Identity freeze + rate limit (API roles only; SQL editor/service
-- role bypass, same pattern as the P0 guards).
create or replace function public.neural_tried_it_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  role_name text := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role');
  recent int;
begin
  if role_name is null or role_name = 'service_role' then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    new.post_id := old.post_id;
    new.author_id := old.author_id;
    new.is_hidden := old.is_hidden;
    new.created_at := old.created_at;
    new.updated_at := now();
    return new;
  end if;
  if auth.uid() is null or new.author_id <> auth.uid() then
    raise exception 'NEURAL_GUARD: cannot add a tried-it note as another member'
      using errcode = '23514';
  end if;
  new.is_hidden := false;
  new.created_at := now();
  select count(*) into recent from public.tried_it
   where author_id = new.author_id
     and created_at > now() - interval '1 hour';
  if recent >= 20 then
    raise exception 'NEURAL_RATE: slow down — hourly limit reached, try again later'
      using errcode = '23514';
  end if;
  return new;
end $$;

drop trigger if exists neural_tried_it_guard on public.tried_it;
create trigger neural_tried_it_guard
  before insert or update on public.tried_it
  for each row execute function public.neural_tried_it_guard();
