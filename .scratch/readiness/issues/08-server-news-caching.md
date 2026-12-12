# 08: Stale-while-revalidate news cache and CDN-cacheable polls

**What to build:** Make the homepage and update polls stop waiting on publishers:

- **Feed cache.** It is process-local today. Once its 90 s freshness lapses, the next visitor
  waits for the slowest publisher. After this change it serves the last good copy immediately and
  refreshes in the background.
- **Lead image.** Enhancing the lead image no longer blocks the response.
- **Polls.** They stop sending a unique timestamp, so the CDN can serve them.
- **Forced refreshes.** These are throttled per feed, so anonymous `?fresh=1` loops cannot fan
  out to every publisher.

**Blocked by:** 07

**Status:** ready-for-agent

**Risk:** high

**Size:** medium

**Milestone:** yes (performance)

**Before and after:** no

## Acceptance criteria

- [ ] [critical] In `lib/feed-cache.ts`, a cached feed that is older than 90 s but within the 30-minute last-good window is returned immediately. One background refresh then runs, shared by concurrent readers, and its result replaces the entry. The 15 s failure backoff, last-good expiry and single-flight behaviour are unchanged. A fake-clock unit test shows:
  - a stale read resolves without awaiting a slow load (for example a 10 s loader);
  - a later read returns the refreshed data;
  - a failed refresh keeps the last good copy.
- [ ] [critical] Background work in route handlers and the homepage uses Next 16's `after()` (or the documented equivalent in `node_modules/next/dist/docs/`), so it keeps running after the response on Vercel.
- [ ] [critical] Lead-image enhancement never delays a response. When the image for the current lead is cached it is used. Otherwise the response uses the RSS image, and enhancement runs in the background for later requests.
- [ ] [critical] Update polls request `/api/news?checkForUpdates=1` with no per-request timestamp, and their response carries `Cache-Control: public, s-maxage=60, stale-while-revalidate=300`, or `s-maxage=15` when some feeds failed or are stale. `no-store` remains only for the explicit fresh/refresh path and the 503 no-articles case. Manual refresh keeps its cache-busting parameters. `tests/news-client.test.mjs` and `tests/news-api.test.mjs` are updated.
- [ ] A forced refresh (`fresh=1` or `refresh=1`) refetches a feed only when its last successful load is older than 20 s, otherwise it serves the cached copy. A unit test shows two forced refreshes within 20 s cause one load per feed.
- [ ] The proxy matcher in `proxy.ts` excludes `/api/` and `/monitoring`. `lib/supabase/session-policy.ts` already skips them; check the Next 16 proxy docs, and confirm that route handlers still authenticate from cookies.
- [ ] `PROJECT_OVERVIEW.md` §5.3–5.5 and `docs/PERFORMANCE_REVIEW.md` "limits" describe the new caching behaviour accurately.
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes
- [ ] [checks] `npm run build` passes

## Must not change

- Feed parsing, article identity, dedupe and newest-first ordering.
- The API response shape (`articles`, `feedStatus`) and the 503 + Retry-After behaviour when no articles are available.
- Feed health reporting (failed/stale counts and issues).

## Decisions

- Serving a last-good copy for up to 30 minutes, refreshed in the background, is acceptable. The UI already reports stale feeds through `feedStatus`.
- A shared cross-instance cache (Upstash) is deferred until these changes are measured (owner decision D5).

## Relevant files

- lib/feed-cache.ts
- lib/rss.ts
- lib/article-images.ts
- lib/news-api.ts
- lib/news-client.ts
- app/api/news/route.ts
- app/page.tsx
- proxy.ts
- lib/supabase/session-policy.ts
- tests/performance-regressions.test.mjs
- tests/news-api.test.mjs
- tests/news-client.test.mjs
- PROJECT_OVERVIEW.md
- docs/PERFORMANCE_REVIEW.md

## Verification

- The lead re-runs `node scripts/measure-readiness.mjs` against a production build after the run.
- Target: warm homepage p95 under 400 ms. A stale cache must not make any request wait on a publisher.

## Browser journeys

- e2e/smoke.spec.ts
- e2e/new-updates.spec.ts

## Security

- This closes the unthrottled anonymous fan-out to publishers (KN-52).

## Out of scope

- The Upstash shared snapshot (D5).
- The cold-start deadline, payload trimming and image weight.
