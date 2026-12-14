# 35: The first reader after an idle spell still gets a full homepage

**What to build:** Round 2 profiling (`docs/readiness/evidence/round2/PROFILE_FINDINGS.md`) made 12
read-only production requests. Both homepage responses that came right after an idle gap were
degraded: one showed **41 stories instead of about 757** (24 of 26 feeds unavailable), and one
had all 26 feeds stale.

The cause is in each server instance (`docs/readiness/D5_SHARED_CACHE.md`):
- `lib/feed-cache.ts` drops a feed's last-good stories once its last success is more than
  30 minutes old (`cachedResult` and the failure branch both use `1800000`).
- A refresh started in `after()` can be frozen with the instance. On thaw its
  `AbortSignal.timeout(12000)` (`lib/rss.ts`) is already overdue, or its pooled keep-alive
  connection is dead, so the refresh fails.
- The feed is then marked failed with a 15 s retry delay, and readers get an empty feed.
- Feed fetches also have no overall budget: one hanging feed can hold a cold homepage for 12 s.

Fix the cause in the existing in-memory cache. The owner's D5 question (a shared Redis cache) is
answered in `docs/readiness/D5_SHARED_CACHE.md`: not now.

**Blocked by:** none

**Status:** ready-for-agent

**Risk:** high

**Size:** medium

**Milestone:** no

**Before and after:** no

## Acceptance criteria

- [ ] [critical] A failed or interrupted refresh never removes a feed's last-good stories while
  they are younger than 6 hours. The stories are served flagged stale, so `feedStatus.staleFeeds`
  and the existing quiet notice report them. After 6 hours without a success the feed is
  dropped, as the 30-minute rule does today.

  The 90 s freshness and refresh interval and the 20 s forced-refresh floor are unchanged.
- [ ] [critical] An attempt whose wall-clock duration exceeds its timeout by more than 5 seconds
  (the instance was paused) is recorded as interrupted, not failed. It sets no retry delay, so
  the next read starts a new attempt at once. It is logged as
  `[rss][feed][unavailable]` with `reason: "interrupted"` and its `durationMs`.
- [ ] An attempt that fails with a connection-level error (socket closed or reset, or `fetch`
  failing with a network cause, but not DNS, TLS or HTTP status failures) is retried once at once
  with a fresh connection before it counts as failed.
- [ ] When a request has to wait for feeds (no usable copy), it waits at most 5 seconds in total.
  Feeds that finish in time are used. The rest keep loading in the background through the
  existing `defer`, so a later request benefits, and they are reported as unavailable for this
  response. Concurrent requests still share one in-flight load per feed.
- [ ] Unit tests in `tests/feed-cache.test.mjs` (create it or extend the existing one), using the
  injectable clock and fake loaders, cover:
  - a 45-minute idle followed by a failed refresh, which keeps the stories as stale;
  - the 6-hour expiry;
  - an interrupted attempt (the clock jumps 10 minutes during a load), which is not recorded as
    failed and is retried on the next read;
  - a connection reset retried once and then succeeding;
  - a DNS failure not retried;
  - the 5-second budget returning ready feeds while a slow feed finishes in the background;
  - in-flight deduplication still holding.
- [ ] `docs/readiness/PRODUCTION_READINESS.md` says how to confirm the fix in Vercel logs after
  deploy (`[rss][snapshot]` `failedFeeds` and `staleFeeds` after idle periods;
  `reason: "interrupted"`). `PROJECT_OVERVIEW.md` describes the new freshness rules.
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes

## Must not change

- The public `/api/news` response shape and cache headers, the per-feed last-good behaviour for
  short failures, the feed list, the pill and poll behaviour, and the newsletter's use of the
  snapshot.

## Decisions

- D5 (owner approved local work if justified): the evidence points to this in-instance fix
  instead of a shared Redis snapshot (`docs/readiness/D5_SHARED_CACHE.md`).
- Lead decision B8: 6 hours of stale-but-flagged stories is better than an empty feed. Every
  story keeps its own publish time.

## Constraints

- No new dependencies and no Redis. Keep `createFeedCache`'s injectable clock.

## Relevant files

- lib/feed-cache.ts
- lib/rss.ts
- app/page.tsx
- app/api/news/route.ts
- tests/feed-cache.test.mjs
- docs/readiness/PRODUCTION_READINESS.md
- PROJECT_OVERVIEW.md

## Out of scope

- A shared or persistent cache, more feeds, or changing the CDN headers.
