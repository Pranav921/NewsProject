# 04: Isolated Playwright end-to-end harness with fixture news and UI evidence

**What to build:** A repeatable browser test suite that runs the real app with no production
credentials and no network dependency on publishers. Approved tooling is Playwright with axe. The
harness has three parts:

- A smoke journey.
- An evidence journey that saves screenshots and a manifest for UI reviews.
- An accessibility scan that guards against new violation types.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

**Risk:** medium

**Size:** medium

**Milestone:** no

**Before and after:** no

## Acceptance criteria

- [ ] [critical] `npm run test:e2e` runs Playwright against a Next dev server on port 3300, started by `playwright.config.ts` `webServer` with `NODE_ENV=test`. In test mode Next does not load `.env.local` (see `node_modules/@next/env`). Every variable the app reads comes from the explicit `webServer.env` or a committed `.env.test` with fixture-only values. Supabase URLs point at an unused loopback port. Resend, Upstash, Anthropic, Sentry and analytics values are empty or dummy. AI flags are false.
- [ ] [critical] A guard in Playwright global setup aborts the run before any test when it detects either of these:
  - the app's configured Supabase URL is not loopback;
  - a `RESEND_API_KEY` that does not start with `re_test_fixture`.
  A unit test or a documented manual check proves the guard trips.
- [ ] [critical] A news fixture mode serves articles from a committed JSON file (`e2e/fixtures/news.json`, about 60 deterministic articles with fixed `publishedAt` values relative to a frozen reference, across several sources and categories, one breaking lead). It is selected by `KICKER_NEWS_FIXTURE_PATH` for both the homepage render and `/api/news`.
  - It is ignored unless `NODE_ENV` is `test` or `development`.
  - A unit test shows it is ignored when `NODE_ENV=production`.
  - The RSS parser in `lib/rss.ts` is unchanged.
- [ ] `e2e/smoke.spec.ts` passes at desktop (1440×900) and mobile (390×844, touch) on installed Google Chrome (`channel: "chrome"`; no browser download). It checks:
  - the homepage renders the fixture lead and cards;
  - search, category and time filters narrow the list and "Clear filters" restores it;
  - `/about` and `/privacy` render;
  - no console errors or page errors.
- [ ] `npm run ui-evidence` runs `e2e/ui-evidence.spec.ts`. It saves PNG screenshots into `ui-evidence/` and writes `ui-evidence/manifest.json` in the workflow format (`{"captures":[{"file","state","label","viewport","journey","action","measurements"}]}`). Each capture's measurements include the axe violation count by rule id. It captures at least these states:
  - `home-desktop` (1440×900)
  - `home-tablet` (820×1180)
  - `home-mobile` (390×844)
  - `filters-active-mobile`
  - `newsletter-page-mobile`
- [ ] `e2e/a11y.spec.ts` runs axe (`@axe-core/playwright`, WCAG 2 A/AA tags) on `/`, `/newsletter` and `/privacy` at 390 and 1440 px. It fails only on rule ids outside a documented allowlist of currently known violations. Each allowlisted id cites its ledger entry in `docs/readiness/AUDIT_LEDGER.md`.
- [ ] `ui-evidence/`, `test-results/` and `playwright-report/` are git-ignored. `docs/readiness/E2E_COVERAGE.md` explains how to run the suite, what each spec covers, and the isolation guarantees.
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes

## Must not change

- Production and development behaviour when `KICKER_NEWS_FIXTURE_PATH` is unset.
- The existing `scripts/validate-*.mjs` checks keep working.

## Decisions

- Playwright and axe as dev dependencies (owner decision D1, 2026-12-12).
- Use the installed Google Chrome channel, so no Playwright browser download is needed.
- Isolation from production comes from `NODE_ENV=test`, which stops Next loading `.env.local`.

## Constraints

- Tests must not reach the network except `127.0.0.1:3300`. Block or route any other host in
  Playwright (`context.route`).
- Keep each spec independent and under 60 s.

## Relevant files

- package.json
- playwright.config.ts
- e2e/
- lib/rss.ts
- lib/news-api.ts
- app/page.tsx
- app/api/news/route.ts
- .gitignore
- docs/readiness/E2E_COVERAGE.md

## Dependencies

- `@playwright/test@^1.66.0` (dev)
- `@axe-core/playwright@^4.14.1` (dev)

## Verification

- `npm run test:e2e` locally, then `npm run ui-evidence`, then inspect `ui-evidence/manifest.json`.

## Checks

- e2e

## Security

- The suite must never load production credentials. The guard and `NODE_ENV=test` together enforce
  this.

## Out of scope

- Signed-in journeys and the newsletter journey against a real local Supabase (a later ticket,
  once the owner provides the schema dump).
- CI wiring (ticket 21).
