-- Neural Social — backup export grants for service_role (21 Dec 2026).
-- Why: first manual daily-backup run exported 13/15 tables; messages and
-- community_members returned HTTP 403. The secret/service_role key bypasses
-- RLS, but Postgres checks table GRANTs before RLS, and these two tables
-- were created (premium_phase3_dm.sql / premium_phase4_communities.sql)
-- with grants only to anon/authenticated — never to service_role. Older
-- tables got service_role grants from default privileges at creation time.
-- Fix: grant SELECT (read-only, all the backup needs) to service_role.
-- Additive + idempotent: safe to run more than once in the SQL Editor.
-- This does not weaken privacy: service_role already bypasses RLS with the
-- secret key; anon/authenticated access is unchanged.

grant select on public.messages to service_role;
grant select on public.community_members to service_role;

-- Future tables created by the SQL Editor role get the same read grant, so
-- the backup does not silently go partial again when a table is added.
alter default privileges in schema public
  grant select on tables to service_role;

-- Verify (expect one row per table, privilege_type = SELECT):
-- select table_name, privilege_type
-- from information_schema.role_table_grants
-- where grantee = 'service_role'
--   and table_name in ('messages', 'community_members')
-- order by table_name;

-- Rollback (only if ever needed; backup will go partial again):
-- revoke select on public.messages from service_role;
-- revoke select on public.community_members from service_role;
-- alter default privileges in schema public
--   revoke select on tables from service_role;
