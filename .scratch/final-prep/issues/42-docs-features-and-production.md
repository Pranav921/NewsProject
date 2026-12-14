# 42: Documentation matches the code: features and production documents

**What to build:** A read-only audit (2026-12-13) found stale and contradictory documentation, a personal email address in a tracked doc, one test fixture that trips the secret scanner, and one small Sentry inconsistency in code. Every item below names the file and what is true in the code today. Verify each against the code before changing it, and do not copy wording that contradicts the code. This part corrects the feature descriptions and makes the production documents agree with the code and with each other.

**Blocked by:** 41 (README and PROJECT_OVERVIEW.md are edited there first)

**Status:** ready-for-agent

**Risk:** low

**Size:** medium

**Milestone:** no

**Before and after:** no

## Acceptance criteria

- [ ] Feature descriptions match the code:
  - feed counts (README and `PROJECT_OVERVIEW.md` say "30 feeds from 18 source names"; count
    the active feeds in `lib/feeds.ts`);
  - the removed "Export my data / Delete my account" placeholders (README, about 415–422; both
    are now manual through `latest@kicker.news`);
  - `PROJECT_OVERVIEW.md`'s API table (add `/api/ai/ask`, `/api/auth/reset-password`,
    `/api/auth/update-password`, `/auth/confirm` and `/auth/confirm/verify`, a POST whose form
    body carries the link's fields, rate-limited since ticket 40; correct `/api/unsubscribe` and
    the legacy tracking rows);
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
  - Section 8 records D5 as decided (`docs/readiness/D5_SHARED_CACHE.md`: no shared snapshot for now, with the conditions for revisiting) and D7 as done (ticket 27). It records the owner's 2026-12-13 acceptance of the homepage at about 522 KB and of the slow-phone pill (about 0.6 s at 4x CPU), linking to "Limitations the owner accepted" in `docs/readiness/PERFORMANCE.md`. Questions still open stay listed as the owner's decisions: D8, privacy wording and retention, KN-47 and KN-54.
  - `PRODUCTION_READINESS.md` links to `docs/readiness/SECURITY_REVIEW.md` and lists its residual risks that are owner decisions (a "signed in as" notice, HttpOnly/Secure session cookies and a stricter CSP, reset timing). It states that Upstash is required in production for sign-in, sign-up, reset, emailed links and newsletter sign-up, which fail closed without it (ticket 40). It points out the two dashboard settings the runbook now names: Supabase "Secure password change" and Sentry "Prevent Storing of IP Addresses".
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
- Ticket 29 was split into 29, 41 and 42 on 2026-12-14 because the workflow flagged it as too big for one run (21 relevant files). The criteria are unchanged, only regrouped.
- "The Sentry enable rule above" is the one ticket 29 made final (commit 06cc071): `NEXT_PUBLIC_SENTRY_DSN` alone turns Sentry on, for error reporting and the newsletter cron check-ins; `SENTRY_DSN` is not read and enables nothing. A Vercel project that sets only `SENTRY_DSN` reports nothing. `.env.example` already says so; the builder leaves `.env*` files alone.

## Relevant files

- README.md
- PROJECT_OVERVIEW.md
- docs/ASK_KICKER_AI.md
- docs/readiness/PRODUCTION_READINESS.md
- docs/readiness/PRODUCTION_RUNBOOK.md
- docs/readiness/D5_SHARED_CACHE.md
- docs/readiness/PERFORMANCE.md
- docs/readiness/SECURITY_REVIEW.md
- docs/readiness/E2E_COVERAGE.md
- package.json

## Out of scope


- Rewriting git history to remove the author address from old commits.
- Turning analytics on or changing the privacy page.
