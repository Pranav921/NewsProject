# Round 2 profiling findings (2026-12-13, commit 5f3f71f)

## Method

- Local production build served by `next start` on `127.0.0.1:3200`.
- The environment came from the e2e `webServerEnv` (every secret blank, Supabase at an unused
  loopback port, newsletters in dry-run) with `NODE_ENV=production` and real public RSS. No
  `.env*` file was read.
- The anonymous homepage rendered normally: 756 stories, no account notice.
- Phone means 390×844 with 4× CPU throttling, on headless Chrome under Windows 11.
- Scripts:
  - `scripts/measure-readiness.mjs` (harness);
  - `scripts/perf/profile-phone.mjs` (CDP traces);
  - `scripts/perf/html-breakdown.mjs`;
  - `scripts/perf/cold-start.mjs`;
  - `scripts/perf/dev-startup.mjs`.
- Compact summaries are in this folder. Raw traces were in `.next/performance/round2/`, which is
  not kept in git.
- M = measured, I = inferred from code.

## Baseline (harness, two runs per width)

| Metric | Desktop 1 | Desktop 2 | Phone 1 | Phone 2 |
|---|---:|---:|---:|---:|
| Homepage warm (server), ms | 176 | 167 | 186 | 142 |
| Poll, ms | 78 | 74 | 73 | 68 |
| LCP, ms | 1,232 | 684 | 5,044 | 6,364 |
| Long tasks total / longest, ms | 570 / 339 | 473 / 260 | 4,036 / 1,052 | 7,384 / 3,505 |
| Search keystroke median / p95, ms | 24 / 48 | 24 / 48 | 88 / 1,776 | 80 / 1,544 |
| Keystrokes over 100 ms (of 48) | 1 | 0 | 20 | 17 |
| Category change median, ms | 47 | 9 | 91 | 73 |
| Pill click → new stories visible, ms | 76 | 70 | 1,287 | 775 |

Other figures:
- 0 requests after the pill click in every run.
- 1,570 DOM nodes and 298 KB of JS.
- Homepage HTML 654,178 bytes (152 KB gzip, 110 KB brotli).

## Root causes

1. **Pill on a phone (M).** The new stories are painted 596–1,102 ms after the click.
   - Link normalisation (`new URL` on about 759 links, several passes) takes 166–326 ms of the
     784–1,285 ms of script.
   - Inserting stories at the top repaints the whole page: 171–379 ms of paint and composite.
   - The harness's own `innerText` polling adds 34–234 ms.
2. **Keystrokes during load (M).** The first key typed during hydration waited 3,078 ms, then
   took 3,131 ms to process.
   - The key forced React to finish hydrating the whole tree synchronously, in one 3.19 s task.
     There is no Suspense boundary between the search box and the 60 cards.
   - Later keys took 112–616 ms. No typed text was lost.
   - The harness starts typing before hydration ends, as an impatient reader would, which
     produces the high p95.
3. **HTML size (M): 654,178 bytes.**
   - Flight data is 386 KB, of which 353 KB is the 756 article tuples (summary 121 KB, link 78,
     image URL 61, title 53).
   - Markup is 258 KB. `NewsList` renders the same 30 stories twice, as a phone list (121 KB) and
     a desktop list (118 KB). Class attributes alone are 150 KB.
   - JSON-LD is 5 KB.
4. **Hydration (M).**
   - 2,029 fibers in total. About 300 belong to the 60 cards (including 60 share buttons), and
     half of those are for the list hidden at the current width.
   - The Supabase client chunk (234 KB raw) loads on the anonymous page because `NewsFeed` imports
     it statically.
   - Two `Intl.DateTimeFormat` objects built at module load cost 381 ms at 4× CPU.
5. **Filter commits (M).**
   - A category change takes 69 ms synchronously and 179 ms to the next frame. The deferred
     render is time-sliced.
   - DOM creation dominates: up to 60 cards, in two copies, remount on each change with an
     entrance animation.
6. **Phone first layout (M).** A 3.2–3.9 s style and layout task follows DOMContentLoaded. Text
   shaping (1.19 s) and font loading (about 0.7 s) are inside it, and it still took 2.0 s with
   only 5 cards. It is mostly a fixed font cost that this rig (Windows, fresh headless profile)
   probably overstates. CSS A/B tests found no single culprit.
7. **Development speed (M).**
   - `next dev` is ready in 4.1 s, but the first `/` takes 27.1 s.
   - Loading `next.config.ts` takes 9.1 s. Of that, `require("@sentry/nextjs")` takes 6.0 s
     (813 modules); the same cost hits `next build` and `next start`.
   - The Turbopack dev filesystem cache is on by default (236 MB). A stale 3.8 GB cache from the
     previous Next version is unused.
   - The repository sits in a OneDrive-synced folder.

## Production cold starts and caching (D5 evidence)

**Local (M).**
- The first request after a restart took 10.7–10.9 s: about 8.4 s of lazy config and Sentry
  loading, 0.9 s of feed fetching and 0.9 s of rendering.
- 26 of 26 feeds succeeded every time, at 340–848 ms each (up to 1.86 s cold).
- Each feed has a 12 s timeout, with no overall budget.
- 10 concurrent requests on a cold server each fetched every feed only once.

**Production (M, 12 read-only GETs over 17.9 minutes).**
- Homepage TTFB was 277–931 ms. `/api/news` took 190–813 ms, with CDN HIT or STALE when cached.
- Two of the six homepage responses came right after an idle gap, and both were degraded:
  - 16:01:36Z: 24 of 26 feeds unavailable, so **41 stories instead of about 757**.
  - 16:19:08Z, after a 10-minute gap: all 26 feeds stale.
- Production still serves the page from before ticket 18 (933–943 KB).

**Mechanism (I, from `lib/feed-cache.ts` and `lib/rss.ts`).**
- A feed's last-good stories are dropped once its last success is more than 30 minutes old.
- A refresh started in `after()` can be frozen with the instance. On thaw its 12 s timer is
  already overdue, so the feed is marked failed, with a 15 s retry delay.
- Pooled keep-alive connections that died during the freeze fail at once.
- Either way, the first reader after an idle spell can get an almost empty page.
- Vercel logs can confirm it: look for `[rss][feed][unavailable]` with `reason: "timeout"` and
  `durationMs` far above 12,000, or network reasons, right after idle periods.

**Conclusion.** There is no cold-start latency problem: the worst homepage TTFB was 931 ms. There
is a post-idle content problem, and its cause is local to each instance. See `../../D5_SHARED_CACHE.md`.
