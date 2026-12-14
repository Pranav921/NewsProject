-- Kicker News production update: migration 20261030_add_newsletter_sort_order.sql.
-- Paste the whole file into Supabase -> SQL Editor and click Run.
--
-- Production is missing these two columns, but the code live today (main) already
-- reads and writes them, as does this branch. The change only adds columns:
--   * existing subscriptions get sort_order = 'default' (their current order);
--   * existing saved stories get category = null (their topic is looked up as before).
-- No row is deleted or rewritten, and running the file twice changes nothing.
-- lock_timeout stops it waiting behind a busy table: if it times out, just run it again.

begin;
set local lock_timeout = '5s';

alter table public.newsletter_subscriptions
  add column if not exists sort_order text not null default 'default'
  check (sort_order in ('default', 'category'));

alter table public.saved_articles
  add column if not exists category text
  check (category is null or category in ('general', 'technology', 'business', 'politics', 'science', 'health', 'environment', 'sports', 'entertainment', 'education'));

commit;

-- Result: two rows, newsletter_subscriptions.sort_order and saved_articles.category.
select table_name, column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public'
  and ((table_name = 'newsletter_subscriptions' and column_name = 'sort_order')
    or (table_name = 'saved_articles' and column_name = 'category'))
order by table_name;
