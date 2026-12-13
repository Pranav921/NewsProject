# 29: Documentation and repository hygiene

**What to build:** A read-only audit (2026-12-13) found stale and contradictory documentation, a
personal email address in a tracked doc, one test fixture that trips the secret scanner, and one
small Sentry inconsistency in code. This ticket fixes them. Every item below names the file and
what is true in the code today. Verify each against the code before changing it, and do not
copy wording that contradicts the code.

**Blocked by:** 26, 28 (and runs after 37, 38 and 39, so the documents describe the final code)

**Status:** ready-for-agent

**Risk:** medium

**Size:** medium

**Milestone:** no

**Before and after:** no

## Acceptance criteria

- [ ] [critical] No tracked file contains a personal email address. The one known case is the
  "Commit author configuration" line in `docs/AI_EDITORIAL_REVIEW.md` (about line 173); replace
  it with the GitHub account name `Pranav921` and "address omitted". `latest@kicker.news`,
  `example.com` fixtures and the commented Supabase template placeholders stay.
  `tests/security-hardening.test.mjs` switches its `example.co.uk` fixture to `example.com`.
- [ ] [critical] `tests/ask-eval.test.mjs` uses `"ask-eval-SENTINEL-not-a-real-key"` instead of
  its key-shaped fixture (about line 72). Every assertion is unchanged, including the `SENTINEL`
  absence checks. `python "C:/Users/prana/.claude/skills/efficient-dev/cycle.py" --scan-secrets`
  reports no hit in `tests/`. No value is assembled at run time to look like a real key, and the
  scanner is not changed or allowlisted.
- [ ] Sentry documentation matches the code: `@sentry/nextjs` 10.78; the `lib/sentry.ts`
  allowlist registered in all three runtimes; errors keeping type and cleaned frames and grouping
  by code location (ticket 12); the `/monitoring` tunnel; cron monitoring through the explicit
  check-in in `app/api/send-newsletter/route.ts`. Correct at least:
  - `docs/AI_BRIEFING.md` (about 214–215);
  - `docs/AI_EDITORIAL_REVIEW.md` (about 167–168 and 212–215);
  - `docs/AI_PREDEPLOY_REVIEW.md` (about 184–186);
  - `docs/ASK_KICKER_AI.md` (about 466–470 and the 10.51 version at about 714);
  - `docs/FOLLOW_UP_ISSUES.md` (about 28 and 40);
  - `PROJECT_OVERVIEW.md` (about 959–961 and 1242–1243);
  - `docs/readiness/PRODUCTION_READINESS.md` and `docs/readiness/AUDIT_LEDGER.md` (KN-39)
    where they treat `SENTRY_DSN` as the setting that enables reporting.

  Historical review documents may keep their original findings, but must add a dated note saying
  what was resolved later and by which ticket.
- [ ] Code: `getSentryEnabled()` in `lib/sentry.ts` and the three Sentry init files agree on
  which variable enables Sentry, so setting only `SENTRY_DSN` can no longer turn on check-ins
  while the SDK is not initialised. Choose `NEXT_PUBLIC_SENTRY_DSN`, which the inits already
  read. The inert `automaticVercelMonitors` option in `next.config.ts` is removed. `README.md`
  and `.env.example` describe `SENTRY_DSN` accurately. Unit tests cover the enable rule.
- [ ] Setup instructions are current:
  - `README.md` names Node 24.12 (`.nvmrc`);
  - the script lists in `README.md` and `PROJECT_OVERVIEW.md` include `test:e2e`,
    `test:e2e:all`, `ui-evidence` and ticket 26–28's local commands, with a link to
    `docs/readiness/E2E_COVERAGE.md`;
  - the stale test count ("148 tests across 21 files") and the CI description match
    `package.json` and `.github/workflows/ci.yml`;
  - `.env.example`'s "Optional rate limiting" comment matches `lib/ratelimit.ts` (Upstash is
    required in production);
  - `PROJECT_OVERVIEW.md`'s environment section lists `NEWSLETTER_DELIVERY_MODE`,
    `RESEND_API_BASE_URL` and `REDIS_KEYSPACE`.
- [ ] Every doc that tells people to run `npm run dev` with `.env.local` (README, `PROJECT_OVERVIEW.md`, `docs/AI_BRIEFING.md`, `docs/PERFORMANCE_REVIEW.md`, `docs/ASK_KICKER_EVAL.md`, `docs/REDIS_KEYSPACES.md`) uses the safe default from ticket 26. Where a procedure truly needs production data, it says `npm run dev:remote` and why. Historical entries in `docs/readiness/AUDIT_LEDGER.md` stay as written.
- [ ] Feature descriptions match the code:
  - feed counts (README and `PROJECT_OVERVIEW.md` say "30 feeds from 18 source names"; count
    the active feeds in `lib/feeds.ts`);
  - the removed "Export my data / Delete my account" placeholders (README, about 415–422; both
    are now manual through `latest@kicker.news`);
  - `PROJECT_OVERVIEW.md`'s API table (add `/api/ai/ask`, `/api/auth/reset-password`,
    `/api/auth/update-password` and `/auth/confirm`; correct `/api/unsubscribe` and the legacy
    tracking rows);
  - the migration list, which now includes `20261213_add_saved_article_length_limits.sql`;
  - the "Last reviewed" line;
  - the Ask Kicker status lines in `PROJECT_OVERVIEW.md` and `docs/ASK_KICKER_AI.md`, which
    contradict each other.
- [ ] The production documents agree with the code and with each other:
  - `docs/readiness/PRODUCTION_RUNBOOK.md` (step-by-step) and `docs/readiness/PRODUCTION_READINESS.md` (what ships and why) give the same answers for:
    - Vercel variables, including the Sentry enable rule above;
    - Supabase Auth settings and templates;
    - the interstitial button labels;
    - the staged real-inbox test;
    - rollback.
  - `PRODUCTION_READINESS.md` links to the runbook for the steps instead of repeating them differently.
  - Section 7's page-weight and phone rows match `docs/readiness/PERFORMANCE.md`.
  - Section 8 records D5 as decided (`docs/readiness/D5_SHARED_CACHE.md`: no shared snapshot for now, with the conditions for revisiting) and D7 as done (ticket 27). Questions still open stay listed as the owner's decisions: D8, privacy wording and retention, the 500 KB target, KN-47 and KN-54.
  - Every `npm run` command the runbook names exists in `package.json`.
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes

## Must not change

- `app/privacy/page.tsx` (corrections are proposed to the owner in
  `docs/readiness/PRIVACY_REVIEW.md`, not applied).
- Git history: no rewrites.
- Runtime behaviour other than the Sentry enable rule.

## Decisions

- Owner's brief, section 6. Lead decision B4: privacy wording is proposed, not changed, because
  it is the owner's legal statement and some answers (retention, whether AI is on) are theirs.

## Relevant files

- docs/AI_EDITORIAL_REVIEW.md
- docs/AI_BRIEFING.md
- docs/AI_PREDEPLOY_REVIEW.md
- docs/ASK_KICKER_AI.md
- docs/FOLLOW_UP_ISSUES.md
- docs/PERFORMANCE_REVIEW.md
- docs/ASK_KICKER_EVAL.md
- docs/REDIS_KEYSPACES.md
- docs/readiness/PRODUCTION_READINESS.md
- docs/readiness/PRODUCTION_RUNBOOK.md
- docs/readiness/D5_SHARED_CACHE.md
- docs/readiness/PERFORMANCE.md
- docs/readiness/AUDIT_LEDGER.md
- PROJECT_OVERVIEW.md
- README.md
- .env.example
- lib/sentry.ts
- next.config.ts
- tests/ask-eval.test.mjs
- tests/security-hardening.test.mjs

## Out of scope

- Rewriting git history to remove the author address from old commits.
- Turning analytics on or changing the privacy page.
