# 34: A schema check proves the production schema has everything the code relies on

**What to build:** The production database schema has never been seen in this repository. The
local test database starts from a reconstructed baseline written to fit the code
(`e2e/supabase/migrations/20260101_reconstructed_baseline.sql`, decision A3). So the backend
browser tests are partly circular until the owner supplies a schema-only dump.

The independent review (2026-12-13) listed what the code relies on that no migration in
`supabase/migrations/` creates:
- **Tables:** `newsletter_subscriptions`, `email_send_logs`, `newsletter_sent_articles`,
  `email_open_events`, `email_click_events`, `saved_articles`, `user_preferences` and
  `user_alert_keywords`.
- **Columns, with their types:** for example `last_sent_at` as a timestamp, and
  `email_send_logs.id` as a uuid.
- **Unique constraints** that `onConflict` and `maybeSingle` need.
- **Row-level security** policies for the tables the browser and the user client write.

This ticket adds a single machine-readable list of those requirements and a command that checks
the running local database against it. The owner's step then becomes mechanical:
1. replace the baseline with the dump;
2. reset the local database;
3. run `npm run schema:check`;
4. run the full browser suite.

**Blocked by:** none

**Status:** ready-for-agent

**Risk:** medium

**Size:** medium

**Milestone:** no

**Before and after:** no

## Acceptance criteria

- [ ] `e2e/supabase/required-schema.json` (or a `.ts` module) lists every requirement, each with a
  one-line reason and the code that needs it:
  - every table and column the application code reads or writes, with its type family (text,
    timestamp, uuid, boolean, integer, jsonb);
  - every unique constraint or index that an `onConflict` target or a one-row lookup depends on;
  - whether row-level security is enabled, and which operations need a policy, for each table
    the browser or the user-scoped client touches.

  It is built by reading the code (`app/`, `lib/`, `scripts/e2e-identity.mjs`), not copied from
  the reconstructed baseline.
- [ ] `npm run schema:check` queries the running local stack's database through
  `docker exec supabase_db_kicker-news-e2e psql …` (no new dependencies). It reads
  `information_schema`, `pg_indexes`, `pg_constraint` and `pg_policies`, then prints one line
  per requirement (pass or fail) and exits non-zero if any fail.
  - It refuses to run unless the container is the local e2e stack, and connects to nothing
    else.
  - It prints no data rows.
- [ ] The comparison logic is a pure function with unit tests in
  `tests/schema-check.test.mjs`, using fixture query results:
  - a missing table;
  - a missing column;
  - a wrong type family;
  - a missing unique constraint;
  - RLS disabled;
  - a missing policy for a required operation;
  - a full pass.
- [ ] Against today's reconstructed baseline, `npm run schema:check` passes. The lead runs it
  after the ticket.
- [ ] `e2e/supabase/BASELINE_NOTES.md` gives the owner's exact procedure:
  1. take the schema-only dump (read-only);
  2. replace the baseline file;
  3. remove the copies of migrations the dump already contains (`20260424` and `20261030`),
     keeping unapplied ones such as `20261213`;
  4. `npx supabase@3.6.0 db reset --workdir e2e`;
  5. `npm run schema:check`;
  6. `npm run test:e2e:all`.

  It also says what a failure means (the code assumes something production lacks: stop and
  report before deploying).
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes

## Must not change

- The reconstructed baseline itself (it stays labelled as a reconstruction), the browser suites
  and the application code.

## Decisions

- Independent review area 8(b) and decision A3: the reconstruction must be checked against
  production before release, and the check should be mechanical.

## Constraints

- No new dependencies. Never connect to a hosted database.

## Relevant files

- e2e/supabase/BASELINE_NOTES.md
- e2e/supabase/migrations/20260101_reconstructed_baseline.sql
- scripts/e2e-identity.mjs
- package.json

## Out of scope

- Running the dump (the owner does, with the production database password), or changing
  production.
