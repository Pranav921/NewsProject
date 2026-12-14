# baseline.sql: evidence and open points

**RECONSTRUCTED FROM APPLICATION CODE for local e2e tests only; not the production schema; replace with the owner's schema-only dump when available.**

Paths below are relative to the repo root. "git 7a48409" means an older version of the file in history. No `.rpc(` calls and no Storage use exist anywhere in app/, lib/, components/ or scripts/. (Only a test mock defines `rpc`.)

## Replacing the baseline with the production schema

`required-schema.json` lists what the code relies on. `npm run schema:check` compares the running local database with it. Run these steps from the repo root, before release.

1. Take a schema-only dump of production with `scripts/rollout/export-production-schema.ps1` (runbook step 2). It only reads, and it keeps the password off every command line. It writes `e2e/supabase/production/schema.sql` and a catalog audit, both git-ignored. After the secret scan and the comparison, copy the dump to `e2e/supabase/migrations/20260101_production_schema.sql`. Never run any other command against production, and never pass the connection string as a command argument: `supabase db dump --dry-run` prints it.
2. Replace the baseline file: delete `e2e/supabase/migrations/20260101_reconstructed_baseline.sql`, leaving the dump in its place. Keep the `20260101` prefix so it applies first.
3. Remove the copies in `e2e/supabase/migrations/` of migrations the dump already contains (`20260424` and `20261030`). Keep unapplied ones such as `20261213`. If the dump lacks what `20260424` or `20261030` adds, production has not applied it: stop and report, because keeping the copy would hide the gap.
4. `npx supabase@3.6.0 db reset --workdir e2e` (start the stack first with `npm run stack:start`).
5. `npm run schema:check`
6. `npm run test:e2e:all`

**What a failure means:** the code assumes something production lacks. Stop and report before deploying. Do not edit the dump or `required-schema.json` to make it pass.

The check does not compare policy conditions, table grants, column defaults, nullability or check constraints. The browser suite in step 6 covers some of these, not all.

## Clients

- **Admin (service role, bypasses RLS):** `createSupabaseAdminClient()` in `lib/supabase/admin.ts:4-13`.
- **Server cookie client (anon key plus the user's session, so the `authenticated` role):** `createSupabaseServerClient()` in `lib/supabase/server.ts:6-28`.
- **Browser client (anon key plus session):** `createSupabaseBrowserClient()` in `lib/supabase/client.ts:7-13`.

| Table | As the user (RLS applies) | Service role |
|---|---|---|
| newsletter_subscriptions | server: `app/api/newsletter-subscriptions/route.ts` (select/insert/update), `app/api/newsletter/subscribe/route.ts` (select/insert/update), `app/account/page.tsx:35-39` and `app/newsletter/page.tsx:21-26` (select) | `app/api/send-newsletter/route.ts`, `app/api/unsubscribe/route.ts`, `app/api/email-analytics/route.ts:90-101` |
| email_send_logs | server, **select only**: `app/account/page.tsx:40-44` | send-newsletter (insert, plus a fallback select), email-analytics |
| newsletter_sent_articles | none | send-newsletter, email-analytics |
| email_open_events | none | `app/api/newsletter/open/route.ts`, `app/api/email-open/route.ts`, email-analytics |
| email_click_events | none | `app/api/newsletter/click/route.ts`, `app/api/email-click/route.ts`, send-newsletter, `app/account/page.tsx:51-66`, email-analytics |
| saved_articles | browser: `components/NewsFeed.tsx:851-855` (delete), `:873-886` (upsert); server: `app/page.tsx:120-124` (select) | none |
| user_preferences | browser: `components/NewsFeed.tsx:676-683` and `components/AccountSettings.tsx:157-162` (upsert); server: `app/page.tsx:115-119` and `app/account/page.tsx:25-29` (select) | send-newsletter `:686-689` |
| user_alert_keywords | browser: `AccountSettings.tsx:188-196` (upsert), `:221-225` (delete), `NewsFeed.tsx:947-955` (upsert); server: `app/page.tsx:125-129` and `app/account/page.tsx:30-34` (select) | send-newsletter `:692-696` |

Policies follow from that table:

- saved_articles, user_preferences and user_alert_keywords get select, insert, update and delete on own rows.
- newsletter_subscriptions gets select, insert and update. There is no delete policy because the DELETE route soft-deletes with an update (`route.ts:119-126`).
- email_send_logs gets select only.
- The other three tables have RLS enabled and no policies.

## Per table

**newsletter_subscriptions**

- `id` is **bigint identity, not uuid.** The code types it as `number` (`lib/newsletter.ts:31`, `email-analytics/route.ts:32`, `send-newsletter/route.ts:46,1055`). The tracking routes parse it with `Number()` (`newsletter/open/route.ts:34`). Test fixtures use 1, 2, 3 and 17 (`tests/newsletter-send.test.mjs:23-29`, `tests/newsletter-routes.test.mjs:38`).
- `user_id` is nullable: `string | null` at `lib/newsletter.ts:38`, and test fixtures use `user_id: null`.
- `email`: every insert sets it lowercased (`newsletter-subscriptions/route.ts:301-310`, `subscribe/route.ts:101-112`).
- `frequency` has a check for `hourly`, `daily`, `weekly` and `custom`. Those are exactly the values the validator still accepts (`lib/newsletter-subscription-settings.ts:32-37`, `lib/types.ts:50`). The code also reads legacy hourly/custom rows (`lib/newsletter.ts:69-72`). The set has been the same since the first commit (git 7a48409, route.ts:11).
- `custom_frequency` is text with no check. It holds a whole-number string today (`settings.ts:100`) but was free text originally (git 7a48409, route.ts:41-49).
- `email_format` has a check for `standard` and `compact` (`settings.ts:38-41`). Incoming `grid`/`list` are mapped to these before writing (`:59-65`). Readers tolerate null (`send-newsletter/route.ts:292`, `AccountSettings.tsx:129`).
- `is_active`: `send-newsletter/route.ts:96`, `unsubscribe/route.ts:55-58`.
- `last_sent_at`, `last_status` and `last_error`: `send-newsletter/route.ts:445-452`, `:482-488`, and the compare-and-set on `last_sent_at` at `:906-947`.
- `unsubscribe_token` is unique and text. The unsubscribe route looks it up with `.maybeSingle()` (`unsubscribe/route.ts:34-38`). Values are a dashless UUID (`send-newsletter/route.ts:866`), and fixtures use non-UUID strings such as "fixture-token".
- `created_at`: cron orders by it (`send-newsletter/route.ts:97`). `updated_at` is written by the routes (`route.ts:215,266`, `unsubscribe/route.ts:57`).
- Unique on `email`: the subscribe routes look up by email with `.maybeSingle()` (`route.ts:181-185`, `subscribe/route.ts:41-45`).
- Unique on `user_id`: the pages look up by user_id with `.maybeSingle()` (`account/page.tsx:35-39`, `newsletter/page.tsx:21-26`).
- Index on `(created_at) where is_active`.

**email_send_logs**

- `id` is a uuid with a default. The insert passes `crypto.randomUUID()` but the parameter is optional (`send-newsletter/route.ts:1003,1011`). `.select("id").single()` is at `:1020-1021`.
- `status` has a check for `sent`, `failed` and `skipped` (`lib/types.ts:62`, `send-newsletter/route.ts:1002`). Git history has no other value.
- Other columns, and the fact that `article_count`/`subscription_id`/`user_id` are nullable: `send-newsletter/route.ts:997-1019`, `email-analytics/route.ts:37-46`.
- `created_at` is used by the fallback lookup (`send-newsletter/route.ts:1034-1041`).

**newsletter_sent_articles**

- Columns and types: insert at `send-newsletter/route.ts:1109-1122`, paged read at `:1063-1072`, analytics type at `email-analytics/route.ts:48-56`.
- `send_log_id` has an FK to `email_send_logs`. This is safe because rows are written only after the log insert returns an id (`send-newsletter/route.ts:434-443`).
- There is **no** unique index on `(subscription_id, article_link)`. `docs/FOLLOW_UP_ISSUES.md:70-72` says it is not applied in production.

**email_open_events**

- Columns: `newsletter/open/route.ts:40-53`, `email-open/route.ts:23-26`, `email-analytics/route.ts:58-62,644-689`.
- `email` is nullable because the legacy route omits it.
- `opened_at` defaults to `now()` because no insert sets it but analytics reads it. `created_at` is analytics' fallback column.

**email_click_events**

- Columns: `newsletter/click/route.ts:66-85`, `email-click/route.ts:18-22`, `send-newsletter/route.ts:699-721`, `account/page.tsx:51-66`, `email-analytics/route.ts:64-70`.
- `clicked_at` defaults to `now()`; no insert sets it.

**saved_articles**

- Columns: `NewsFeed.tsx:873-886`, `app/page.tsx:120-124`, `lib/saved-articles.ts:15-22`. `title` is not null; `source`, `summary` and `published_at` are nullable.
- `published_at` is timestamptz because the RSS parser always produces ISO strings or null (`lib/rss.ts:86-93`).
- Unique on `(user_id, article_link)`: the upsert's `onConflict` (`NewsFeed.tsx:884`) and `PROJECT_OVERVIEW.md:844-849`.

**user_preferences**

- **`user_id` is the primary key.** Both upserts pass no `onConflict`, which makes PostgREST resolve conflicts on the primary key (`AccountSettings.tsx:157`, `NewsFeed.tsx:683`).
- Column defaults come from `lib/user-preferences.ts:3-5`.

**user_alert_keywords**

- Unique on `(user_id, keyword)`: the `onConflict` at `AccountSettings.tsx:194` and `NewsFeed.tsx:953`.
- Ordered by `created_at` (`app/page.tsx:129`).

## Guesses and uncertain points

1. **The subscription id is bigint, against the brief's "uuid ids".** Every code path and test treats it as a number. A uuid would break `Number(subscriptionId)` in the tracking routes and the analytics maps keyed by number.
2. **The unique keys on newsletter_subscriptions are inferred.**
   - Old code upserted with `onConflict: "user_id,email"` (git 7a48409, `app/api/newsletter-subscriptions/route.ts:124-133`), so production probably has `unique (user_id, email)`. Current code no longer uses that target.
   - I chose the stricter `unique (email)` and `unique (user_id)` because current code assumes one row per email and one per user.
   - Side effect: a user who changes their auth email and then resubscribes gets a 500.
3. **The newsletter_subscriptions RLS covers only `auth.uid() = user_id`.**
   - Under that policy, a row with a null or different user_id but the same email is invisible to the subscribe lookup. The insert then fails on `unique (email)`. Production might also match on `auth.jwt()->>'email'`.
   - The update policy lets users change any column of their own row, including `last_sent_at` and `unsubscribe_token`. That follows from the routes using the user client; production may use column grants.
4. **FK behaviour is a choice, not evidence.**
   - User-owned tables (subscriptions, saved_articles, preferences, keywords) cascade on user delete.
   - The log tables (email_send_logs, newsletter_sent_articles) use `on delete set null` for `user_id` and `subscription_id`, so email-scoped history survives.
   - The event tables have no FKs at all. They are written from unauthenticated URLs, and an open can arrive before its send-log row exists.
5. **`send_log_id` on the event tables is uuid.** A legacy `sid` that is not a UUID now fails to insert; the code just logs this. Ticket `.scratch/readiness/issues/10-tracking-and-unsubscribe.md:62` also assumes UUID log ids.
6. **`ip_address` is text, not inet.** The value is copied unvalidated from x-forwarded-for, and the routes' retry-without-these-columns fallback suggests the columns were optional.
7. **Nullability guesses:** `email_format` is not null with default 'standard' (the code never writes null). Click `article_link` and `article_title` are nullable, matching the analytics types.
8. **No check constraints** on `last_status` (typed `string`; only 'sent'/'failed' are written), `custom_frequency`, or the user_preferences columns (UI values, legacy values unknown).
9. **Columns added beyond what the code references:** surrogate `id uuid` keys and `created_at` on tables that never read them. There is no `updated_at` trigger; the code sets `updated_at` itself where it needs it.
10. **Ordering:** apply this before the repo migrations. If you add it as a migration, give it a version that sorts before `20260424` both as text and as a number, e.g. `20260101_reconstructed_baseline.sql`.
11. **Not executed.** No Postgres or SQL parser was available and starting one was out of scope. The file was checked by hand only: object order, FK types (bigint→bigint, uuid→uuid), policy and grant syntax, and that both migrations' `add column if not exists` and named constraints do not collide.
