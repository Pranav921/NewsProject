# 46: Fix the release gate's two stale documentation references

**What to build:** The release gate (run 20261214-021719) confirmed two passages that describe code this round changed. This ticket corrects only those two passages, and changes nothing else.

**Blocked by:** 45

**Status:** ready-for-agent

**Risk:** low

**Size:** tiny

**Milestone:** no

**Before and after:** no

## Acceptance criteria

- [ ] `docs/readiness/MARKETING_READINESS.md` (about line 36) no longer names `app/auth/confirm/route.ts`, which this round removed. It says instead that `app/auth/confirm/page.tsx` and `app/auth/confirm/verify/route.ts` carry a `next` destination through the confirm form (checked by `safeNextPath`). Sign-up still passes none: `app/api/auth/signup/route.ts` sets `emailRedirectTo: authConfirmUrl()` without one. The rest of that bullet stays as it is.
- [ ] `docs/readiness/PRODUCTION_READINESS.md` section 1, the "Newsletter content" row, matches `lib/newsletter.ts` and `lib/personalization.ts`:
  - stories published since 6 hours before the last send (`LATE_STORY_OVERLAP_MS`), so stories dated late are not missed, still capped at 2 days (daily) or 7 days (weekly);
  - weekly emails spread their picks across the days of the week (`selectAcrossDays`);
  - at most 40 stories, with a "See the latest headlines on Kicker News" link (`SEE_ALL_LINK_TITLE`) when there are more.
- [ ] [checks] `npm test` passes

## Must not change

- Every other passage of both documents, and all code.

## Decisions

- Lead decision (2026-12-14): confirmed findings R0-F1 and R0-F2 of the release gate are defects against its approved criterion AC9, so they get this follow-up ticket.

## Relevant files

- docs/readiness/MARKETING_READINESS.md
- docs/readiness/PRODUCTION_READINESS.md

## Out of scope

- Any other wording change, including the UI review's minor copy suggestions.
