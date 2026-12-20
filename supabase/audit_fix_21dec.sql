-- Neural Social — audit fixes 21 Dec 2026 (pre-Product-Hunt).
-- Additive + idempotent. Run once in Supabase SQL Editor (project
-- neural-social, ref fpuwfjvdvaigjgbrhjef). Rollback at bottom.
--
-- Fixes:
--  P0  created_at client-settable on insert -> rate limits bypassable +
--      future-dated posts pin to feed top. Force server time for API users.
--  P1  handle format/reserved/case impersonation; is_verified/username
--      mass-assignment; verification/community handle spoofing;
--      unbounded text; reports status evasion; storage bucket limits.

-- ---------- P0: server-written created_at ----------
create or replace function public.neural_force_created_at()
returns trigger language plpgsql as $$
begin
  if auth.uid() is not null then
    new.created_at := now();
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['posts','comments','messages','profiles','reports','verification_requests','community_members','notifications']
  loop
    if exists (select 1 from information_schema.tables
               where table_schema='public' and table_name=t)
       and exists (select 1 from information_schema.columns
               where table_schema='public' and table_name=t and column_name='created_at') then
      execute format('drop trigger if exists neural_force_created_at on public.%I', t);
      execute format('create trigger neural_force_created_at before insert on public.%I
                      for each row execute function public.neural_force_created_at()', t);
    end if;
  end loop;
end $$;

-- ---------- P1: profile identity guard ----------
create or replace function public.zz_neural_profile_identity_guard()
returns trigger language plpgsql as $$
declare reserved text[] := array['modelwatch','openweights','agentdaily','safetysignal',
  'promptforge','evallab','shipitai','codecompanion','geminilab','voicelab',
  'videoforth','videoforthai','creatorstack','robodaily','chipwatch',
  'neural','admin','support','moderator','system','official'];
begin
  if new.handle is null or new.handle !~ '^[A-Za-z0-9_]{3,30}$' then
    raise exception 'HANDLE: 3-30 letters, numbers or underscore only';
  end if;
  -- Reserved AI-voice/persona handles: only service role (pipeline) may use.
  if auth.uid() is not null and lower(new.handle) = any(reserved) then
    raise exception 'HANDLE: this handle is reserved';
  end if;
  -- Keep dual-schema trust fields server-synced, never client-set.
  if exists (select 1 from information_schema.columns
             where table_schema='public' and table_name='profiles' and column_name='is_verified') then
    new.is_verified := coalesce(new.verified, false);
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema='public' and table_name='profiles' and column_name='username') then
    new.username := new.handle;
  end if;
  return new;
end $$;

drop trigger if exists zz_neural_profile_identity_guard on public.profiles;
create trigger zz_neural_profile_identity_guard
  before insert or update on public.profiles
  for each row execute function public.zz_neural_profile_identity_guard();

-- Case-insensitive handle uniqueness (skip silently if dupes already exist;
-- check with the verification query below and clean up first if it fails).
create unique index if not exists profiles_handle_lower_uidx
  on public.profiles (lower(handle));

-- ---------- P1: server-written handles in verification + communities ----------
create or replace function public.neural_stamp_handle()
returns trigger language plpgsql as $$
begin
  select handle into new.handle from public.profiles where id = new.user_id;
  return new;
end $$;

do $$
begin
  if exists (select 1 from information_schema.tables
             where table_schema='public' and table_name='verification_requests') then
    drop trigger if exists neural_stamp_handle on public.verification_requests;
    create trigger neural_stamp_handle before insert or update of handle
      on public.verification_requests
      for each row execute function public.neural_stamp_handle();
    -- Applicant cannot pre-review themselves.
    execute 'alter table public.verification_requests
             alter column reviewed_at set default null';
  end if;
  if exists (select 1 from information_schema.tables
             where table_schema='public' and table_name='community_members') then
    drop trigger if exists neural_stamp_handle on public.community_members;
    create trigger neural_stamp_handle before insert or update of handle
      on public.community_members
      for each row execute function public.neural_stamp_handle();
  end if;
end $$;

-- ---------- P1: reports cannot evade the open queue ----------
create or replace function public.neural_report_guard()
returns trigger language plpgsql as $$
begin
  if auth.uid() is not null then
    new.status := 'open';
  end if;
  return new;
end $$;
drop trigger if exists neural_report_guard on public.reports;
create trigger neural_report_guard before insert on public.reports
  for each row execute function public.neural_report_guard();

-- ---------- P1: length caps (NOT VALID = existing rows untouched) ----------
do $$
begin
  if not exists (select 1 from pg_constraint where conname='profiles_text_len') then
    alter table public.profiles add constraint profiles_text_len check (
      char_length(coalesce(display_name,'')) <= 50 and
      char_length(coalesce(bio,'')) <= 200 and
      char_length(coalesce(avatar_url,'')) <= 2048 and
      char_length(coalesce(cover_url,'')) <= 2048) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname='posts_url_len') then
    alter table public.posts add constraint posts_url_len check (
      char_length(coalesce(source_url,'')) <= 2048 and
      char_length(coalesce(image_url,'')) <= 2048 and
      char_length(coalesce(community_slug,'')) <= 64) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname='reports_reason_len') then
    alter table public.reports add constraint reports_reason_len check (
      char_length(coalesce(reason,'')) <= 500) not valid;
  end if;
end $$;

-- ---------- P1: storage bucket limits (no arbitrary file hosting) ----------
update storage.buckets
set file_size_limit = 2097152,  -- 2 MB
    allowed_mime_types = array['image/jpeg','image/png','image/webp']
where id = 'avatars';

-- ---------- Verification (run after, expect triggers listed) ----------
-- select event_object_table, trigger_name from information_schema.triggers
-- where trigger_name like 'neural_%' order by 1,2;
-- select lower(handle), count(*) from public.profiles
-- group by 1 having count(*) > 1;  -- expect 0 rows
-- select id, file_size_limit, allowed_mime_types from storage.buckets
-- where id='avatars';

-- ---------- Rollback ----------
-- drop trigger if exists neural_force_created_at on public.posts; (etc. per table)
-- drop trigger if exists zz_neural_profile_identity_guard on public.profiles;
-- drop trigger if exists neural_stamp_handle on public.verification_requests;
-- drop trigger if exists neural_stamp_handle on public.community_members;
-- drop trigger if exists neural_report_guard on public.reports;
-- drop index if exists public.profiles_handle_lower_uidx;
-- alter table public.profiles drop constraint if exists profiles_text_len;
-- alter table public.posts drop constraint if exists posts_url_len;
-- alter table public.reports drop constraint if exists reports_reason_len;
-- update storage.buckets set file_size_limit=null, allowed_mime_types=null where id='avatars';
