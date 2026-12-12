# Browser end-to-end tests

Playwright runs the real app with fixture news and no production credentials.

## How to run

```sh
npm run test:e2e      # every spec
npm run ui-evidence   # screenshots and manifest only
```

- Google Chrome must be installed (`channel: "chrome"`). No Playwright browser download is needed.
- Port 3300 must be free. The suite never reuses a running server.
- Stop `npm run dev` in this folder first: Next allows one dev server per project.

## What each spec covers

| Spec | Runs at | Covers |
|---|---|---|
| `e2e/smoke.spec.ts` | 1440×900 and 390×844 (touch) | Homepage lead and cards; search, category and time filters; "Clear filters"; `/about` and `/privacy`; no console or page errors |
| `e2e/a11y.spec.ts` | 390 and 1440 px wide | axe WCAG 2 A/AA on `/`, `/newsletter`, `/privacy`; fails on rule ids outside the allowlist in the spec |
| `e2e/ui-evidence.spec.ts` | 1440×900, 820×1180, 390×844 | Screenshots in `ui-evidence/` and `ui-evidence/manifest.json`, with axe violation counts by rule id |

### Accessibility allowlist

| Rule id | Ledger entry in `AUDIT_LEDGER.md` |
|---|---|
| `button-name` | KN-24 |
| `color-contrast` | KN-27 |
| `select-name` | KN-28 |

The guard is by rule id: a new instance of an allowlisted rule does not fail the run. Compare the
counts in the evidence manifest for that. Remove an id when its ledger item is fixed.

## Isolation guarantees

- The dev server runs with `NODE_ENV=test`, so Next does not load `.env.local`.
- Every variable the app reads is set in `webServer.env` (`e2e/support/env.ts`), which also
  overrides the shell and other env files. Supabase points at an unused loopback port, keys are
  dummies, third-party services are blank and AI flags are false.
- Global setup aborts before any test if the Supabase URL is not loopback or `RESEND_API_KEY`
  does not start with `re_test_fixture`. `tests/e2e-guard.test.mjs` proves both cases.
- News comes from `e2e/fixtures/news.json` through `KICKER_NEWS_FIXTURE_PATH`, which is ignored
  unless `NODE_ENV` is `test` or `development`. No publisher is contacted.
- The browser blocks every host except `127.0.0.1:3300`, and its clock is fixed at the fixture's
  `referenceTime`.
- One limit: `next/font/google` may download fonts when the dev server compiles. That request
  comes from Next, not from a test, and carries no app data.

## Not covered yet

Signed-in journeys and the newsletter journey need a local Supabase built from the owner's schema
dump. CI wiring is ticket 21.
