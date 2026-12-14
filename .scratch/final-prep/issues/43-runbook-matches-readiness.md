# 43: The runbook gives the same Sentry rule and rollout checks as the readiness document

**What to build:** Ticket 42's review (run 20261214-011052) confirmed two places where `docs/readiness/PRODUCTION_RUNBOOK.md` and `docs/readiness/PRODUCTION_READINESS.md` still give different answers. Ticket 42's second criterion requires them to agree. This ticket fixes only those two places, in the runbook, and changes nothing else.

**Blocked by:** 42

**Status:** ready-for-agent

**Risk:** low

**Size:** tiny

**Milestone:** no

**Before and after:** no

## Acceptance criteria

- [ ] The runbook's Step 5 Sentry row (about line 160) gives the whole Sentry rule, as `PRODUCTION_READINESS.md` section 3 does:
  - `NEXT_PUBLIC_SENTRY_DSN` alone turns on error reporting and the newsletter Crons check-ins;
  - `SENTRY_DSN` is not read, so a project that sets only `SENTRY_DSN` reports nothing;
  - a change takes effect after a redeploy.
- [ ] The runbook's after-deploy and after-test checks match the readiness document's rollout table (stages 5 and 7):
  - Step 8, item 6 adds the cache check from stage 5: a repeat request to `https://www.kicker.news/api/news?checkForUpdates=1` within a minute shows `X-Vercel-Cache: HIT`, because `app/api/news/route.ts` sends `public, s-maxage=60` when the feeds are healthy;
  - Step 9, item 8 adds the check from stage 7: `/api/health/newsletter` shows `"testGateActive":false` after `TEST_NEWSLETTER_EMAIL` was removed.
- [ ] [checks] `npm test` passes

## Must not change

- Every other runbook step, its order and its "You / Claude" labels.
- `PRODUCTION_READINESS.md`, which already gives these answers.

## Decisions

- Lead decision (2026-12-14): the owner asked for the runbook to be confirmed accurate and complete before the release gate. These two findings were confirmed minor defects against ticket 42's approved criterion, so they get this follow-up ticket rather than staying open.

## Relevant files

- docs/readiness/PRODUCTION_RUNBOOK.md
- docs/readiness/PRODUCTION_READINESS.md

## Out of scope

- Any other wording change in either document.
