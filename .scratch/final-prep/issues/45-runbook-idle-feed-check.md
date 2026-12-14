# 45: The runbook's after-idle feed check matches the readiness document

**What to build:** The release gate (run 20261214-015917) confirmed one remaining disagreement between the production documents. Runbook Step 8, item 6 says that after an idle spell `failedFeeds` "should stay near 0". `PRODUCTION_READINESS.md` ("After deploy: feeds survive idle spells", about lines 43–52) says it stays near its busy-hour level, and that a cold instance can report slow feeds once. The readiness wording matches the feed-cache design (`lib/feed-cache.ts`: 6-hour last-good copies, interrupted attempts not counted). This ticket changes only that runbook item.

**Blocked by:** 44

**Status:** ready-for-agent

**Risk:** low

**Size:** tiny

**Milestone:** no

**Before and after:** no

## Acceptance criteria

- [ ] Runbook Step 8, item 6's after-idle check says what `PRODUCTION_READINESS.md` says:
  - `failedFeeds` stays near its busy-hour level, not near 0;
  - `articleCount` stays close to normal instead of falling to a few dozen;
  - a cold instance can report slow feeds once.
  It links to that section of `PRODUCTION_READINESS.md` for the full list of log lines.
- [ ] [checks] `npm test` passes

## Must not change

- Every other runbook passage, and `PRODUCTION_READINESS.md`.

## Decisions

- Lead decision (2026-12-14): confirmed finding R0-F1 of the release gate is a defect against its approved criterion AC9, so it gets this follow-up ticket before the gate runs again.

## Relevant files

- docs/readiness/PRODUCTION_RUNBOOK.md
- docs/readiness/PRODUCTION_READINESS.md

## Out of scope

- Any other wording change.
