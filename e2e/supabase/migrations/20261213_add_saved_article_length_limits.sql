-- The browser writes saved_articles directly, so only the database can enforce
-- the limits. NOT VALID leaves existing rows alone and checks every new write.
alter table public.saved_articles
  drop constraint if exists saved_articles_length_limits;

alter table public.saved_articles
  add constraint saved_articles_length_limits check (
    char_length(title) <= 500
    and char_length(article_link) <= 2048
    and char_length(source) <= 200
    and char_length(summary) <= 2000
  ) not valid;
