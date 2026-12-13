-- The browser writes saved_articles directly, so only the database can enforce
-- the limits. NOT VALID leaves existing rows alone and checks every new write.

-- Both statements need a brief exclusive lock. Fail fast instead of queueing
-- behind a long transaction and blocking every read and write of saved_articles.
-- If it fails with a lock timeout, run the whole file again at a quiet time.
set lock_timeout = '5s';

alter table public.saved_articles
  drop constraint if exists saved_articles_length_limits;

alter table public.saved_articles
  add constraint saved_articles_length_limits check (
    char_length(title) <= 500
    and char_length(article_link) <= 2048
    and char_length(source) <= 200
    and char_length(summary) <= 2000
  ) not valid;
