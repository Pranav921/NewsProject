# 33: Production-only behaviour needs a production build; the health check and migration are gentler

**What to build:** Three small hardening items from the independent review (2026-12-13).

1. **Live email and production Redis keys from a local machine.** Live delivery
   (`lib/newsletter-delivery-mode.ts`) and the production Redis keyspace (`lib/redis-keyspace.ts`)
   need only `VERCEL=1` and `VERCEL_ENV=production`. `vercel env pull --environment=production`
   can write both into a local env file. After that, `npm run dev:remote` or a local
   `next start` would send real email to every subscriber, given one authorised request, and use
   production Redis keys. Ticket 26 stops the default `npm run dev` from loading env files, but
   other paths remain. Requiring a production build (`NODE_ENV=production`) as well closes every
   development server.
2. **`/api/health/newsletter` runs a service-role database query on every public request.** The
   endpoint is public on purpose: the owner's uptime monitor and the release checklist read its
   `deliveryMode`. But nothing limits how often it hits the database.
3. **Migration `20261213_add_saved_article_length_limits.sql` can queue behind long
   transactions.** `alter table … add constraint` takes a brief ACCESS EXCLUSIVE lock. Without a
   lock timeout, it can wait behind a long transaction while blocking every read and write of
   `saved_articles`.

**Blocked by:** none

**Status:** ready-for-agent

**Risk:** high

**Size:** medium

**Milestone:** no

**Before and after:** no

## Acceptance criteria

- [ ] [critical] `resolveNewsletterDeliveryMode` allows `live` only when `VERCEL=1`,
  `VERCEL_ENV=production` and `NODE_ENV=production` all hold, or through the existing
  `TEST_NEWSLETTER_EMAIL` gate for a non-production live test.
  - With Vercel production values but any other `NODE_ENV`, it refuses
    (`ok: false`, with a reason naming the missing production build), so the run fails loudly
    instead of sending or silently dry-running.
  - Dry-run, capture, and the test gate's behaviour in a real production build are unchanged.
- [ ] [critical] `getRedisKeyspace` returns the production keyspace only when `NODE_ENV` is
  `production`. `VERCEL_ENV=production` with another `NODE_ENV` throws a clear error naming the
  rule. Preview, development and the local `REDIS_KEYSPACE=dev` rules are unchanged.
- [ ] Unit tests in the existing delivery-mode and keyspace test files cover:
  - each new refusal;
  - the unchanged production case (all three values set);
  - preview;
  - a local env with pulled production values plus `NODE_ENV=development`.
- [ ] `/api/health/newsletter` keeps its response fields and status codes. Its database check is
  cached per server instance for 30 seconds, so repeated requests within that time make no
  database call. Unit tests in `tests/newsletter-routes.test.mjs` cover the cache, including the
  first request after expiry querying again.
- [ ] The migration sets a short lock timeout before altering the table, for example
  `set lock_timeout = '5s';`, so it fails fast rather than blocking `saved_articles`. A comment
  says what to do if it times out (run it again at a quiet time). The copy in
  `e2e/supabase/migrations/` is updated identically. The migration stays re-runnable and
  `NOT VALID`.
- [ ] `docs/readiness/PRODUCTION_READINESS.md` and `PROJECT_OVERVIEW.md` describe the new rules:
  production build required for live delivery and production Redis keys; the health check's
  30-second cache; the migration's lock timeout.
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes

## Must not change

- Production behaviour in a real Vercel production deployment, preview behaviour, the e2e
  suites' isolation, the health endpoint's response shape, and the migration's constraint.

## Decisions

- Independent review findings 3, 9 and 8(a) (2026-12-13). The health endpoint stays public
  because the release checklist and the uptime monitor rely on it.

## Constraints

- No new dependencies. No schema change beyond the migration's lock timeout line.

## Relevant files

- lib/newsletter-delivery-mode.ts
- lib/redis-keyspace.ts
- app/api/health/newsletter/route.ts
- supabase/migrations/20261213_add_saved_article_length_limits.sql
- e2e/supabase/migrations/20261213_add_saved_article_length_limits.sql
- tests/newsletter-routes.test.mjs
- docs/readiness/PRODUCTION_READINESS.md
- PROJECT_OVERVIEW.md

## Out of scope

- Authentication on the health endpoint, and changes to production environment variables.
