# 41: Documentation matches the code: Sentry, setup and safe local development

**What to build:** A read-only audit (2026-12-13) found stale and contradictory documentation, a personal email address in a tracked doc, one test fixture that trips the secret scanner, and one small Sentry inconsistency in code. Every item below names the file and what is true in the code today. Verify each against the code before changing it, and do not copy wording that contradicts the code. This part corrects the Sentry documentation, the setup instructions and every doc that runs `npm run dev` with `.env.local`.

**Blocked by:** 29 (the Sentry enable rule must be final before the docs describe it)

**Status:** ready-for-agent

**Risk:** low

**Size:** medium

**Milestone:** no

**Before and after:** no

## Acceptance criteria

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
- Ticket 29 was split into 29, 41 and 42 on 2026-12-14 because the workflow flagged it as too big for one run (21 relevant files). The criteria are unchanged, only regrouped.
- Answer to the builder's question in run 20261214-005818 (2026-12-14): yes. Before the rerun the lead replaces the `# Optional rate limiting` comment in `.env.example` with the lines below. The builder leaves `.env.example` alone. The wording differs from the proposal because `lib/ratelimit.ts` and its seven callers refuse more than the auth routes, and the emailed-link step redirects instead of returning 503:
  ```
  # Rate limiting (Upstash). Required in production: when NODE_ENV=production (Vercel, or a local `npm start`)
  # and these are unset or Upstash is unreachable, sign-in, sign-up, password reset and change, newsletter
  # sign-up and the AI briefing return 503, and emailed links open the expired-link page.
  # Optional under `npm run dev`, which allows the requests and logs a warning.
  ```
- The rerun's builder also fixes the two minor mismatches the same review found, both under the first criterion: `README.md` (about 458) must say the Sentry build plugin loads when `VERCEL=1`, `SENTRY_AUTH_TOKEN` or `NEXT_PUBLIC_SENTRY_DSN` is set (`shouldUseSentryBuildPlugin` in `next.config.ts`); `PROJECT_OVERVIEW.md` (about 1301) must say Sentry sanitizer registration and cron check-ins are done in code, with only verification on a deployment still open.

## Relevant files

- docs/AI_BRIEFING.md
- docs/AI_EDITORIAL_REVIEW.md
- docs/AI_PREDEPLOY_REVIEW.md
- docs/ASK_KICKER_AI.md
- docs/FOLLOW_UP_ISSUES.md
- docs/PERFORMANCE_REVIEW.md
- docs/ASK_KICKER_EVAL.md
- docs/REDIS_KEYSPACES.md
- docs/readiness/AUDIT_LEDGER.md
- PROJECT_OVERVIEW.md
- README.md
- .env.example

## Out of scope


- Rewriting git history to remove the author address from old commits.
- Turning analytics on or changing the privacy page.
