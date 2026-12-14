-- Read-only catalog audit for the production schema check (walkthrough step 2).
--
-- * Every statement runs in a read-only transaction (default_transaction_read_only), so
--   nothing can be written.
-- * It reads definitions and catalog metadata only. It reads no row from any app or auth table.
--   The one exception is aggregate counts on public.saved_articles, used to check the pending
--   migration.
-- * It never reads secret values: no function or trigger arguments, cron commands or Vault
--   contents.
-- * The same file runs against the local stack, so the two outputs can be compared line by
--   line. Supabase's own objects then cancel out, and what remains are this project's
--   customizations.
\set ON_ERROR_STOP 0
\pset pager off
\pset footer off
SET default_transaction_read_only = on;
SET statement_timeout = '60s';
SET lock_timeout = '5s';

\echo '## session'
select current_setting('server_version_num')::int / 10000 as server_major,
       current_setting('transaction_read_only') as read_only;

\echo '## extensions'
select extname, extversion, extnamespace::regnamespace as schema from pg_extension order by 1;

\echo '## schemas'
select nspname, pg_get_userbyid(nspowner) as owner
from pg_namespace
where nspname !~ '^pg_' and nspname <> 'information_schema'
order by 1;

\echo '## roles'
select rolname, rolcanlogin, rolbypassrls, rolsuper
from pg_roles
where rolname !~ '^pg_'
order by 1;

\echo '## connections right now, by role and application (no addresses)'
select usename, coalesce(nullif(application_name, ''), '(none)') as application, count(*)
from pg_stat_activity
where datname = current_database()
group by 1, 2
order by 1, 2;

\echo '## managed schemas: tables, views and sequences created outside an extension'
select n.nspname, c.relname, c.relkind, pg_get_userbyid(c.relowner) as owner
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname in ('auth', 'storage', 'realtime', 'extensions', 'graphql', 'graphql_public',
                    'supabase_functions', 'vault', 'cron', 'net', 'pgsodium', 'pgbouncer')
  and c.relkind in ('r', 'p', 'v', 'm', 'S', 'f')
  and not exists (select 1 from pg_depend d
                  where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e')
order by 1, 2;

\echo '## managed schemas: functions created outside an extension'
select n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) as args,
       pg_get_userbyid(p.proowner) as owner, p.prosecdef as security_definer
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname in ('auth', 'storage', 'realtime', 'extensions', 'graphql', 'graphql_public',
                    'supabase_functions', 'vault', 'cron', 'net', 'pgsodium', 'pgbouncer')
  and not exists (select 1 from pg_depend d
                  where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
order by 1, 2, 3;

\echo '## triggers on tables in every schema (names and functions only, never arguments)'
select tn.nspname as table_schema, c.relname as table_name, t.tgname as trigger,
       pn.nspname || '.' || p.proname as function, t.tgenabled as enabled
from pg_trigger t
join pg_class c on c.oid = t.tgrelid
join pg_namespace tn on tn.oid = c.relnamespace
join pg_proc p on p.oid = t.tgfoid
join pg_namespace pn on pn.oid = p.pronamespace
where not t.tgisinternal
order by 1, 2, 3;

\echo '## event triggers'
select evtname, evtevent, evtfoid::regproc as function, evtenabled from pg_event_trigger order by 1;

\echo '## row-level security policies outside public (public policies are in the schema dump)'
select schemaname, tablename, policyname, cmd, roles, qual, with_check
from pg_policies
where schemaname <> 'public'
order by 1, 2, 3;

\echo '## indexes on managed tables'
select schemaname, tablename, indexname
from pg_indexes
where schemaname in ('auth', 'storage', 'realtime', 'vault', 'cron', 'net', 'supabase_functions')
order by 1, 2, 3;

\echo '## API-role table grants in managed schemas'
select table_schema, table_name, grantee, string_agg(privilege_type, ',' order by privilege_type) as privileges
from information_schema.role_table_grants
where table_schema in ('auth', 'storage', 'realtime', 'extensions', 'graphql', 'graphql_public',
                       'supabase_functions', 'vault', 'cron', 'net')
  and grantee in ('anon', 'authenticated', 'PUBLIC')
group by 1, 2, 3
order by 1, 2, 3;

\echo '## schema privileges'
select nspname, nspacl from pg_namespace
where nspname in ('public', 'auth', 'storage', 'realtime', 'extensions', 'graphql', 'graphql_public')
order by 1;

\echo '## publications'
select pubname, puballtables, pubinsert, pubupdate, pubdelete from pg_publication order by 1;
select pubname, schemaname, tablename from pg_publication_tables order by 1, 2, 3;

\echo '## storage buckets (configuration only)'
select (to_regclass('storage.buckets') is not null) as has_buckets \gset
\if :has_buckets
select id, public from storage.buckets order by 1;
\endif

\echo '## scheduled database jobs (pg_cron: names and schedules only, never commands)'
select (to_regclass('cron.job') is not null) as has_cron \gset
\if :has_cron
select jobid, jobname, schedule, active, username, (command ~* 'http') as calls_http from cron.job order by 1;
\endif

\echo '## Vault (count only, never contents)'
select (to_regclass('vault.secrets') is not null) as has_vault \gset
\if :has_vault
select count(*) as vault_secrets from vault.secrets;
\endif

\echo '## migration history (versions and names only)'
select (to_regclass('supabase_migrations.schema_migrations') is not null) as has_history \gset
\if :has_history
select m.version, to_jsonb(m) ->> 'name' as name from supabase_migrations.schema_migrations m order by 1;
\endif

\echo '## public tables: estimated row counts (catalog statistics, no table scan)'
select c.relname, c.reltuples::bigint as estimated_rows, c.relrowsecurity as rls_enabled, c.relforcerowsecurity as rls_forced
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p')
order by 1;

\echo '## pending migration 20261213: saved articles over the new length limits (counts only)'
select (to_regclass('public.saved_articles') is not null) as has_saved \gset
\if :has_saved
select count(*) as saved_articles,
       count(*) filter (where char_length(title) > 500) as title_over_500,
       count(*) filter (where char_length(article_link) > 2048) as link_over_2048,
       count(*) filter (where char_length(source) > 200) as source_over_200,
       count(*) filter (where char_length(summary) > 2000) as summary_over_2000
from public.saved_articles;
\endif

\echo '## end of audit'
