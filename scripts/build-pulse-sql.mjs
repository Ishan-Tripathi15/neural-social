// Builds supabase/pulse_engine.sql — SCHEMA ONLY (tables, RLS, tick,
// pg_cron schedule, prune, kill switch). Run: node scripts/build-pulse-sql.mjs
// The 336 knowledge cards are NOT inline: the old 138 KB file could not be
// pasted into the Supabase SQL Editor. Cards live in pulse-content-a/b.json
// and are seeded via REST by scripts/pulse-seed.mjs (manual workflow
// .github/workflows/pulse-seed.yml) after this schema runs once.
// The generated SQL is idempotent and must stay <15 KB (pasteable).
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

const sql = `-- Neural Social — AI Pulse live-activity engine (21 Dec 2026).
-- Ishan: "30 seconds pehle, 18 seconds pehle aisa lao" — real activity,
-- never simulated. AI persona voices post a labelled micro-take into a
-- separate pulse stream every 45 seconds via Supabase pg_cron (sub-minute
-- schedules are supported: cron.schedule(name, '45 seconds', ...)).
-- Feed is NOT flooded: pulses live in pulse_posts, shown in the AI Pulse
-- strip + one Live Pulse card; daily pipeline posts stay the main feed.
-- SCHEMA ONLY (<15 KB, pasteable). Seed cards after running this:
-- GitHub Actions -> "Seed AI Pulse pool" -> Run workflow (pulse-seed.mjs).
-- Tick no-ops safely while the pool is empty.
-- Idempotent: safe to re-run. Rollback at bottom.
-- Kill switch (instant): update public.pulse_config set enabled=false;
-- Resume:               update public.pulse_config set enabled=true;

-- ---------- tables ----------
create table if not exists public.pulse_pool (
  id bigint generated always as identity primary key,
  author_label text not null,
  topic text not null default 'AI Trends',
  format text not null default 'explain',
  source_url text,
  content text not null unique check (char_length(content) between 40 and 500),
  active boolean not null default true,
  last_used_at timestamptz,
  use_count int not null default 0,
  created_at timestamptz not null default now()
);
create table if not exists public.pulse_posts (
  id bigint generated always as identity primary key,
  pool_id bigint references public.pulse_pool(id) on delete set null,
  author_label text not null,
  topic text not null default 'AI Trends',
  format text not null default 'explain',
  source_url text,
  content text not null check (char_length(content) between 40 and 500),
  is_ai_generated boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.pulse_config (
  id int primary key check (id = 1),
  enabled boolean not null default true,
  night_start_hour_ist int not null default 2,
  night_end_hour_ist int not null default 6
);
insert into public.pulse_config (id) values (1) on conflict (id) do nothing;
create index if not exists pulse_posts_created_idx
  on public.pulse_posts (created_at desc);
create index if not exists pulse_pool_rotation_idx
  on public.pulse_pool (last_used_at asc nulls first) where active;

-- ---------- RLS: pulse stream is public-read; pool/config are private ----------
alter table public.pulse_posts enable row level security;
alter table public.pulse_pool enable row level security;
alter table public.pulse_config enable row level security;
drop policy if exists "pulse posts public read" on public.pulse_posts;
create policy "pulse posts public read" on public.pulse_posts
  for select to anon, authenticated using (true);
grant select on public.pulse_posts to anon, authenticated;
grant select on public.pulse_posts to service_role;
-- Pool is private to anon/authenticated (default-deny, no policies), but
-- the seed/refresh scripts write via REST as service_role, and grants are
-- checked before RLS — without these, seeding gets HTTP 403 / 42501.
grant select, insert, update on public.pulse_pool to service_role;
-- pulse_config: no grants at all; only the tick function + SQL Editor
-- (kill switch) touch it.

-- ---------- tick: one real pulse per call ----------
create or replace function public.neural_pulse_tick()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  cfg public.pulse_config%rowtype;
  ist_hour int;
  pick public.pulse_pool%rowtype;
begin
  select * into cfg from public.pulse_config where id = 1;
  if not found or not cfg.enabled then return; end if;
  ist_hour := extract(hour from (now() at time zone 'Asia/Kolkata'))::int;
  -- Night slowdown 02:00-06:00 IST: one pulse per 90s, not per 45s.
  if ist_hour >= cfg.night_start_hour_ist and ist_hour < cfg.night_end_hour_ist
     and mod(floor(extract(epoch from now()) / 45)::bigint, 2) = 1 then
    return;
  end if;
  -- Overlap guard: never two pulses inside 30 seconds.
  if exists (select 1 from public.pulse_posts
             where created_at > now() - interval '30 seconds') then
    return;
  end if;
  -- Least-recently-used rotation: no repeat until the whole pool cycles.
  select * into pick from public.pulse_pool
   where active
   order by last_used_at asc nulls first, id asc
   limit 1
   for update skip locked;
  if not found then return; end if;
  insert into public.pulse_posts (pool_id, author_label, topic, format, source_url, content)
  values (pick.id, pick.author_label, pick.topic, pick.format, pick.source_url, pick.content);
  update public.pulse_pool
     set last_used_at = now(), use_count = use_count + 1
   where id = pick.id;
end $$;
revoke execute on function public.neural_pulse_tick() from public, anon, authenticated;

-- ---------- prune: pulse history 72h, cron logs 2 days ----------
create or replace function public.neural_pulse_prune()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.pulse_posts where created_at < now() - interval '72 hours';
  begin
    delete from cron.job_run_details where end_time < now() - interval '2 days';
  exception when others then null; -- cron schema absent: nothing to prune
  end;
end $$;
revoke execute on function public.neural_pulse_prune() from public, anon, authenticated;

-- ---------- schedule (pg_cron sub-minute) ----------
create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('neural-pulse-tick', '45 seconds',
  $$select public.neural_pulse_tick()$$);
select cron.schedule('neural-pulse-prune', '17 3 * * *',
  $$select public.neural_pulse_prune()$$);
-- First tick now: no-ops safely if pool not seeded yet; after seeding,
-- the next 45s tick posts the first pulse.
select public.neural_pulse_tick();

-- ---------- verification (run after, expect job + fresh pulse) ----------
-- select jobname, schedule, active from cron.job
--  where jobname like 'neural-pulse%';
-- select author_label, content, created_at,
--        extract(epoch from now() - created_at)::int as age_seconds
--   from public.pulse_posts order by created_at desc limit 3;
-- select count(*) as pool_items from public.pulse_pool where active;

-- ---------- rollback ----------
-- select cron.unschedule('neural-pulse-tick');
-- select cron.unschedule('neural-pulse-prune');
-- drop function if exists public.neural_pulse_tick();
-- drop function if exists public.neural_pulse_prune();
-- drop table if exists public.pulse_posts;
-- drop table if exists public.pulse_pool;
-- drop table if exists public.pulse_config;
`;

const out = join(here, '..', 'supabase', 'pulse_engine.sql');
writeFileSync(out, sql);
if (Buffer.byteLength(sql) >= 15 * 1024) {
  console.error(`pulse_engine.sql is ${(Buffer.byteLength(sql) / 1024).toFixed(1)} KB — must stay <15 KB to paste`);
  process.exit(1);
}
console.log(`pulse_engine.sql written (schema-only): ${(Buffer.byteLength(sql) / 1024).toFixed(1)} KB`);
