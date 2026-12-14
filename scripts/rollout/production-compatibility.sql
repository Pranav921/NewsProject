-- Walkthrough step 2 (short path): paste into Supabase → SQL Editor → Run, then Export → Download CSV.
-- Read-only: catalog metadata only (table, column, constraint, index, policy, trigger and
-- function names and definitions). It reads no row of any table and no secret.
-- `node scripts/rollout/check-production-catalog.mjs <downloaded file>` compares the result with
-- e2e/supabase/required-schema.json, using the same comparison as `npm run schema:check`.
select json_build_object(
  'tables', (select coalesce(json_agg(q), '[]'::json) from (
    select t.table_name, p.rowsecurity
    from information_schema.tables t
    join pg_tables p on p.schemaname = t.table_schema and p.tablename = t.table_name
    where t.table_schema = 'public') q),
  'columns', (select coalesce(json_agg(q), '[]'::json) from (
    select table_name, column_name, data_type, udt_name, is_nullable, column_default
    from information_schema.columns where table_schema = 'public') q),
  'constraints', (select coalesce(json_agg(q), '[]'::json) from (
    select r.relname as table_name, c.contype,
      (select json_agg(a.attname) from pg_attribute a
        where a.attrelid = c.conrelid and a.attnum = any (c.conkey)) as columns
    from pg_constraint c
    join pg_class r on r.oid = c.conrelid
    join pg_namespace n on n.oid = r.relnamespace
    where n.nspname = 'public' and c.contype in ('p', 'u')) q),
  'indexes', (select coalesce(json_agg(q), '[]'::json) from (
    select tablename, indexdef from pg_indexes where schemaname = 'public') q),
  'policies', (select coalesce(json_agg(q), '[]'::json) from (
    select tablename, cmd, roles, permissive from pg_policies where schemaname = 'public') q),
  'checks', (select coalesce(json_agg(q), '[]'::json) from (
    select r.relname as table_name, c.conname, c.convalidated, pg_get_constraintdef(c.oid) as definition
    from pg_constraint c
    join pg_class r on r.oid = c.conrelid
    join pg_namespace n on n.oid = r.relnamespace
    where n.nspname = 'public' and c.contype in ('c', 'f')) q),
  'triggers', (select coalesce(json_agg(q), '[]'::json) from (
    select tn.nspname as table_schema, c.relname as table_name, t.tgname as trigger,
           pn.nspname || '.' || p.proname as function
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace tn on tn.oid = c.relnamespace
    join pg_proc p on p.oid = t.tgfoid
    join pg_namespace pn on pn.oid = p.pronamespace
    where not t.tgisinternal and tn.nspname in ('public', 'auth')) q),
  'functions', (select coalesce(json_agg(q), '[]'::json) from (
    select p.proname, pg_get_function_identity_arguments(p.oid) as args, p.prosecdef as security_definer
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')) q)
) as catalog;
