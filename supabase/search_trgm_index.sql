-- v20261228m: search index for ilike '%term%' on posts.
-- RUN ONCE in Supabase SQL Editor (project neural-social). Safe/idempotent.
-- CONCURRENTLY cannot run inside a transaction block; SQL Editor runs each
-- statement separately, so run these one by one if it errors.
create extension if not exists pg_trgm;
create index concurrently if not exists posts_content_trgm_idx
  on public.posts using gin (content gin_trgm_ops);
create index concurrently if not exists posts_topic_trgm_idx
  on public.posts using gin (topic gin_trgm_ops);
create index concurrently if not exists posts_author_trgm_idx
  on public.posts using gin (author_label gin_trgm_ops);
-- Verify: select indexname from pg_indexes where tablename='posts' and indexname like '%trgm%';
