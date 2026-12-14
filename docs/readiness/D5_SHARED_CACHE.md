# D5: shared news cache in Upstash, decision and evidence (2026-12-13)

**Decision: do not add a shared Redis news snapshot now.** Fix the cause of the degraded pages
in each instance instead (ticket 35). Revisit if the conditions at the end are met.

The owner approved building a shared cache locally if the evidence justified it. It does not
yet, for the reasons below. The evidence is in `evidence/round2/PROFILE_FINDINGS.md` and
`evidence/round2/production-gets.json`.

## What a shared cache would fix

| Question | Evidence | Shared snapshot helps? |
|---|---|---|
| Cold-start latency | Worst production homepage TTFB 931 ms across 12 requests spread over 18 minutes, idle gaps included. Locally, fetching all 26 feeds takes about 0.9 s on a cold server. | No: there is no latency problem to fix. |
| Content after idle | 2 of 2 homepage responses after an idle gap were degraded: one showed 41 stories instead of about 757, and one had all 26 feeds stale. | Only partly. It hides the problem when another instance refreshed recently. With low traffic there is usually one instance, which reads back its own equally old snapshot. |
| Cross-instance consistency | Each instance refreshes on its own schedule. `/api/news` is already shared through Vercel's CDN (`s-maxage=60`, `stale-while-revalidate=300`). | Slightly: readers on different instances could see different refresh times for up to 90 s. Nobody has reported this. |
| Concurrent requests | 10 concurrent cold requests fetched each feed once (`lib/feed-cache.ts` deduplicates in-flight loads). | No. |
| Partial RSS failures | Per-feed last-good copies already exist. The 30-minute expiry is what empties feeds (ticket 35). | No: the fix is in the expiry and retry rules. |

## Cause of the degraded pages (local to each instance)

`lib/feed-cache.ts` drops a feed's last-good stories once its last success is more than
30 minutes old. A refresh started in `after()` can be frozen with the instance. On thaw its
timer is overdue, or its pooled connection is dead, so the refresh fails, the feed is marked
failed, and the next reader gets an empty feed for 15 s.

Ticket 35 fixes this:
- it keeps last-good copies (flagged stale) much longer;
- it treats an interrupted attempt as interrupted, not failed;
- it retries a dead connection once.

A shared snapshot written by the same instance would carry the same failure.

## Cost if built later

The snapshot is 410 KB of JSON (129 KB gzipped).

| Item | Estimate |
|---|---|
| Commands | One read per instance per refresh check (at most every 90 s), plus one write and one lock per refresh. With 2 instances active all day, about 3,800 a day, so 115K a month. That fits the free tier (500K a month) and costs about $0.23 a month on pay-as-you-go. |
| Bandwidth | About 11 GB a month at 129 KB per read and write. That is above the free tier's 10 GB, and well inside pay-as-you-go's free 200 GB. Checking a small version key first and reading the snapshot only when it changed would cut this sharply. |
| Storage | One 129 KB key, plus a lock key. Negligible. |

Pricing from Upstash's published pricing on 2026-12-13:
- Free tier: 500K commands, 10 GB bandwidth and 256 MB per month.
- Pay-as-you-go: $0.20 per 100K commands; bandwidth free to 200 GB.

Which plan this project uses was not checked. That needs the owner's Upstash console.

## Revisit when

- Vercel logs still show degraded snapshots after ticket 35 is deployed (search
  `[rss][snapshot]` for high `failedFeeds` or `staleFeeds`); or
- traffic regularly runs several instances at once and readers notice different stories across
  page loads; or
- a deploy-time cold fetch becomes slow (feeds or count grow).

A design that fits the existing rules if it is built:
- keys under `kicker:<environment>:news:v1:` from `lib/redis-keyspace.ts`;
- the memory cache stays first;
- Redis reads and writes have a 300 ms bound and fall back to the memory cache on any error;
- one refresher at a time through `SET NX PX`;
- per-feed entries, so partial failures keep their last-good copies.
