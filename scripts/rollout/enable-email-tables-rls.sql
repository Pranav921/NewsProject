-- Kicker News: turn on row level security for the four newsletter tables that have it off
-- in production (found by the 2026-12-14 compatibility query). Not caused by this branch.
-- Paste the whole file into Supabase -> SQL Editor and click Run.
--
-- With RLS off, the public (anon) key that every visitor's browser holds may be able to
-- read or change these rows through the Supabase REST API: subscriber emails, send
-- history, and the IP addresses and user agents stored with opens and clicks.
--
-- What keeps working:
--   * the newsletter send, open and click tracking, the analytics route and the health
--     check all use the service role key, which RLS does not restrict;
--   * the account page reads the signed-in user's own send history with their session,
--     which the one policy below allows. It is the same policy as the local baseline
--     the full browser suite passed against.
-- No row is changed. To undo: "alter table public.<name> disable row level security;".

begin;
set local lock_timeout = '5s';

alter table public.email_send_logs          enable row level security;
alter table public.newsletter_sent_articles enable row level security;
alter table public.email_open_events        enable row level security;
alter table public.email_click_events       enable row level security;

drop policy if exists email_send_logs_select_own on public.email_send_logs;
create policy email_send_logs_select_own on public.email_send_logs
  for select to authenticated
  using ((select auth.uid()) = user_id);

commit;

-- Result: four rows, each with rls_enabled = true; email_send_logs has 1 policy.
select c.relname as table_name,
       c.relrowsecurity as rls_enabled,
       (select count(*) from pg_policies p
         where p.schemaname = 'public' and p.tablename = c.relname) as policies
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in ('email_send_logs', 'newsletter_sent_articles', 'email_open_events', 'email_click_events')
order by c.relname;
