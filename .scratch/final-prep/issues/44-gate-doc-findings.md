# 44: Fix the release gate's two documentation findings

**What to build:** The release gate (run 20261214-012350) confirmed two documentation defects against its approved criterion that the documents agree with the code. This ticket fixes only those two, and changes nothing else.

**Blocked by:** 43

**Status:** ready-for-agent

**Risk:** low

**Size:** tiny

**Milestone:** no

**Before and after:** no

## Acceptance criteria

- [ ] `docs/readiness/PRODUCTION_RUNBOOK.md` lists the security review's residual risks that stay the owner's decisions. Put the list under "Before you start", as `PRODUCTION_READINESS.md` section 8 does, and link to `docs/readiness/SECURITY_REVIEW.md`. The three items:
  - a "Signed in as …" notice on the reset and confirm pages (not built);
  - HttpOnly and Secure session cookies, and a stricter CSP (not changed);
  - reset and sign-up timing that may hint whether an account exists (not changed).
- [ ] `docs/readiness/PRODUCTION_READINESS.md` section 1 (the "Newsletter delivery" row) and `README.md` (about line 365) state the rule in `lib/newsletter-delivery-mode.ts`:
  - delivery is live by default only when `VERCEL=1`, `VERCEL_ENV=production` and `NODE_ENV=production` are all set;
  - Vercel production values without a production build refuse to send, rather than dry-running.
- [ ] [checks] `npm test` passes

## Must not change

- Every other passage of these three files.
- `lib/newsletter-delivery-mode.ts` and every other code file.

## Decisions

- Lead decision (2026-12-14): confirmed findings R0-F1 (blocker) and R0-F2 (major) of the release gate are defects against its approved criterion AC9, so they get this follow-up ticket before the gate runs again.

## Relevant files

- docs/readiness/PRODUCTION_RUNBOOK.md
- docs/readiness/PRODUCTION_READINESS.md
- README.md

## Out of scope

- Any other wording change.
