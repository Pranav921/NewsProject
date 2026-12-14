# Performance: baseline and before/after results

Every number here can be reproduced with the scripts in this repository.

- Local runs used one Windows 11 machine. The repository sits in a OneDrive-synced folder.
- Public RSS content changes between runs (761–771 stories), so treat single samples as
  indicative, not as controlled benchmarks.
- Raw JSON for the baseline runs and the pre-18 phone A/B runs is in `docs/readiness/evidence/`;
  the after-08 and after-18 runs are recorded only in the tables below.

## How to reproduce

```bash
npm run build
node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3200   # separate terminal
node scripts/measure-readiness.mjs <label> http://127.0.0.1:3200                # desktop 1440x900
MOBILE=1 CDP_PORT=9321 node scripts/measure-readiness.mjs <label>-mobile http://127.0.0.1:3200
node scripts/probe-hydration-timezone.mjs https://www.kicker.news/ America/New_York
```

Round 2 (below) replaced `npm run build` and `next start` with an isolated build that reads no
secret from `.env` files:

```bash
node scripts/perf/serve-isolated.mjs . build
node scripts/perf/serve-isolated.mjs . start 3200                               # separate terminal
node scripts/measure-readiness.mjs <label> http://127.0.0.1:3200 <out-dir>
MOBILE=1 node scripts/measure-readiness.mjs <label>-mobile http://127.0.0.1:3200 <out-dir>
node scripts/perf/profile-phone.mjs pill|type|category|load http://127.0.0.1:3200 <label>
node scripts/perf/html-breakdown.mjs http://127.0.0.1:3200/ <out.json>
node scripts/perf/dev-startup.mjs <label> 3210
```

`next build` empties `.next/`, where the profilers write, so copy results out before the next build.

`measure-readiness.mjs` sends no credentials. It blocks analytics, Sentry, AI, auth and newsletter
endpoints. It measures four things:

- **Server timings:** plain `fetch` of the homepage (cold, then warm), the poll request and the
  forced refresh.
- **Page load:** navigation timing, LCP, CLS, long tasks, DOM size and JS bytes.
- **Filter latency:**
  - Search uses trusted CDP key events and the browser's Event Timing interaction duration, which
    is the INP basis.
  - Category and time-window changes are measured from the change event to the next frame.
- **New-updates pill:** after page load it injects 3 synthetic articles into `/api/news`
  responses, waits for the real poll, then times the pill click until the first synthetic
  headline is visible. In the baseline this includes the real `fresh=1` round trip that the click
  triggers.

## Baseline (2026-12-12, commit 24df74d)

### Production, read-only curl (no JavaScript executed)

| Request | Result |
|---|---|
| `https://www.kicker.news/` | 200. TTFB 0.33–0.50 s. 165 KB gzipped (942 KB decoded). `no-store`. |
| `/api/news?checkForUpdates=1` (no `t=`) | 0.18–0.60 s. 128 KB gzipped (418 KB decoded). CDN HIT after the first request. |
| `/api/news?fresh=1&refresh=1` (what the pill click requests) | **0.55–0.77 s**, `no-store`, CDN MISS every time. |
| Feed health | 771 articles, 0 failed feeds. |

The real client adds a unique `t=` to every poll, so in practice the CDN cannot serve polls.
The figure above is what polls would cost without that parameter.

### Local production build (`next build` + `next start`)

| Metric | Desktop 1440×900 | Mobile 390×844, 4× CPU | Target |
|---|---:|---:|---:|
| Homepage, first request after start (server) | 2,636 ms | — | — |
| Homepage, warm (server, median) | 271 ms (947 KB) | 397 ms | — |
| Poll `/api/news?checkForUpdates=1`, warm | 73–83 ms (418 KB) | — | — |
| Forced refresh `fresh=1&refresh=1` (median) | 417–444 ms | — | — |
| LCP | 1,080 ms | not reported | — |
| CLS | 0 | 0 | <0.1 |
| Long tasks on load (total / longest) | 440 / 262 ms | **4,508 / 2,159 ms** | — |
| JS downloaded | 318 KB | 318 KB | — |
| **Search keystroke** (median / p95 / max) | 120 / 248 / 352 ms | **1,240 / 3,264 / 6,392 ms** | <100 ms |
| **Category change** (median) | 176 ms | **2,589 ms** | <100 ms |
| Time-window change (median) | 79 ms | 741 ms | <100 ms |
| **Pill click → new stories visible** | **1,427 ms** | **3,090 ms** | <200 ms |
| Requests after pill click | 1 (`/api/news?fresh`) | 1 | 0 |

### Local development (`next dev`)

| Metric | Result |
|---|---|
| Ready | 3.7 s |
| First homepage request (compile + RSS) | 26.1 s (server-reported 7.0 s of route work) |
| Warm homepage | 1.08–1.15 s, mostly application code |
| Warm poll | 0.11–0.12 s |

### Hydration

`scripts/probe-hydration-timezone.mjs` against production:

| Browser time zone | Result |
|---|---|
| America/New_York | **1 React #418 hydration error** |
| UTC | 0 errors |

## Results after optimization

The rows below are filled in as each ticket lands. They use the same scripts on the same machine.

| Ticket | Metric | Before | After |
|---|---|---:|---:|
| 06 | Pill click → new stories visible, desktop | 1,427 ms | **73 ms** |
| 06 | Pill click → new stories visible, mobile 4× CPU | 3,090 ms | **831 ms** |
| 06 | Requests after pill click | 1 | **0** |
| 07 | Search keystroke, desktop (median / p95 / max) | 120 / 248 / 352 ms | **24 / 48 / 48 ms** (0 of 48 over 100 ms) |
| 07 | Search keystroke, mobile 4× CPU (median / p95 / max) | 1,240 / 3,264 / 6,392 ms | **72** / 1,392 / 1,608 ms (15 of 48 over 100 ms) |
| 07 | Category change (median), desktop / mobile | 176 / 2,589 ms | **12 / 69 ms** |
| 07 | Time-window change (median), desktop / mobile | 79 / 741 ms | **12 / 58 ms** |
| 07 | React #418 hydration errors, America/New_York | 1 (production) | **0** (local build; UTC also 0) |
| 08 | Homepage, warm (server median), desktop | 271 ms | **185 ms** |
| 08 | Poll `/api/news?checkForUpdates=1`, warm | 73–83 ms | 67–69 ms; now one stable URL with `public, s-maxage=60, stale-while-revalidate=300` |
| 08 | Homepage, first request after start (cold feed cache) | 2,636 ms | 2,158 ms |
| 08 | Forced refresh (median) | 417–444 ms | 70–74 ms; anonymous forced refreshes now reuse the cache for 20 s, and a real refresh took 1,049 ms |
| — | LCP, desktop | 1,080 ms | 1,284 ms (not improved; the lead image is ticket 18) |
| — | Long tasks on load, mobile (total / longest) | 4,508 / 2,159 ms | 4,907 / 1,779 ms (unchanged; page weight is ticket 18) |
| — | JS downloaded | 318 KB | 285 KB |
| — | CLS | 0 | 0 |

Measured 2026-12-13 on commit be8f1c1: `npm run build`, `next start` on 127.0.0.1:3200, then
`node scripts/measure-readiness.mjs` (desktop, then `MOBILE=1`) and
`scripts/probe-hydration-timezone.mjs` for America/New_York and UTC. The raw JSON of the
after-08 and after-18 runs was written to `.next/`, which later builds cleared, so the tables here
are the record of those runs. The two pre-18 phone runs of the A/B below are committed as
`docs/readiness/evidence/perf-pre-18-mobile.json` and `perf-pre-18-mobile-2.json`.

**Against the targets:**
- New stories after the pill click: met on desktop (73 ms against 200 ms). On a throttled phone it
  takes 831 ms, because rendering the new cards is the remaining cost; no network request is
  involved any more.
- Filtering under 100 ms: met on desktop at every percentile. On a throttled phone the median is
  met (72 ms search, 69 ms category), but 15 of 48 keystrokes still exceed 100 ms. They coincide
  with the long tasks of the 957 KB page, which ticket 18 reduces.
- Cached updates under 200 ms: the warm poll is 67–69 ms on the server. In production, the stable
  poll URL lets the CDN answer polls. That needs a check after deployment:
  `X-Vercel-Cache: HIT` on `/api/news?checkForUpdates=1` from a browser.

### After ticket 18 (page weight)

Measured 2026-12-13 on commit 71d51ee, with the same scripts and server setup.

| Metric | After 08 (be8f1c1) | After 18 (71d51ee) | Ticket 18 target |
|---|---:|---:|---:|
| Decoded homepage HTML, live feeds | 957 KB | **658 KB** | under 500 KB: **not met** |
| LCP, desktop | 1,284 ms | **868 ms** | no worse than 1,080 ms: met |
| DOM nodes on the homepage | 2,726 | **1,501** | — |
| Transfer on load, desktop | 608 KB | 519 KB | — |
| Search keystroke, desktop (median / p95) | 24 / 48 ms | 24 / 40 ms | — |
| Category change, desktop (median) | 12 ms | 20 ms | — |
| Pill click → visible, desktop | 73 ms | 77 ms | — |
| Warm homepage (server median) | 185 ms | 189 ms | — |

Client article props for 770 articles serialize to under 350 KB (unit test
`tests/page-weight.test.mjs`). The remaining HTML is the server-rendered cards plus that payload.
Reaching 500 KB would mean not sending every article in the first response (for example,
loading older stories when the reader scrolls or searches). That changes how search and filters
work, so it is left to the owner (see PRODUCTION_READINESS.md).

**Throttled phone, A/B on the same machine at the same time.** The phone figures (390 px, 4× CPU)
swing widely from run to run. To tell a regression from noise, the lead measured the commit
before ticket 18 (b567a23) twice, right after measuring ticket 18 twice:

| Phone metric | Before 18, run 1 | Before 18, run 2 | After 18, run 1 | After 18, run 2 |
|---|---:|---:|---:|---:|
| DOMContentLoaded | 7,248 ms | 2,821 ms | 3,486 ms | 2,883 ms |
| LCP | 6,452 ms | 6,208 ms | 6,556 ms | 6,648 ms |
| Long tasks (total / longest) | 4,655 / 1,248 ms | 6,656 / 3,466 ms | 6,790 / 3,007 ms | 6,982 / 3,700 ms |
| Search keystroke (median / p95) | 72 / 248 ms | 96 / 2,168 ms | 96 / 1,376 ms | 88 / 1,208 ms |
| Category change (median) | 80 ms | 79 ms | 96 ms | 67 ms |

Ticket 18 shows no measurable phone regression. The same code ran slower overnight than at
00:20 (phone LCP 4,876 ms then), so compare phone numbers only within one table. On a throttled
phone the median filter interaction stays under 100 ms. Keystrokes during the first seconds after
load still wait behind hydration long tasks; that remains the main phone performance gap.

**Caveats:**
- The mobile run's "first request" (326 ms) followed the desktop run with the feed cache already
  warm, so it is not a cold-start figure.
- Publisher latency varies from run to run, and these are single runs on one machine.

## Round 2 (2026-12-13): profiling, then tickets 36, 37, 38 and 39

The owner's second brief asked for three things: root causes found by browser profiling, no speculative changes, and equivalent before and after runs. The round 2 baseline and its profiling are in `evidence/round2/PROFILE_FINDINGS.md` (commit 5f3f71f). Every number below has a file in `evidence/round2/`.

**Method.** All measurements use an isolated production build (see "How to reproduce"):

- **Build.** `next build` and `next start` with the e2e `webServerEnv`: secrets blanked, Supabase at an unused loopback port, newsletters in dry-run. The build fetches real public RSS.
- **Harness.** `measure-readiness.mjs`, run twice at desktop (1440×900) and twice at phone settings (390×844, 4× CPU).
- **Phone profiler.** `profile-phone.mjs`, for typing during load and for the pill, twice each.
- **Dev startup.** `dev-startup.mjs`, twice before and twice after ticket 38.

While measuring ticket 36, two harness bugs were fixed: the pill wait timed out on a throttled phone, and LCP was read as 0 on a busy phone page. Both change only when a value is read, not what is timed (`evidence/round2/after-36/README.md`).

### Results

| Metric | Baseline (5f3f71f) | After 36 | After 37 | After 39 (43b45f9) |
|---|---:|---:|---:|---:|
| Homepage HTML | 654 KB | 666 KB | **520 KB** | 522 KB |
| Story lists in the markup | 2 (60 cards) | 2 | **1 (30 cards)** | 1 (30 cards) |
| DOM nodes after load | 1,570 | 1,576 | **1,044** | 1,047 |
| JS downloaded (Vercel-style build) | 298 KB | **240 KB** | 240 KB | 240 KB |
| Keystroke p95 after load, desktop | 48 ms | 48 ms | **24 ms** | 24 ms |
| Keystroke p95 after load, phone | 1,544–1,776 ms | 456–1,264 ms | 432–1,232 ms | 640–1,232 ms |
| Keystrokes over 100 ms, phone (of 48) | 17–20 | 12 | 8–19 | 18–26 |
| Phone hydration finished, typing during load | 10.6–11.4 s | 10.7–11.0 s | **8.5–9.5 s** | 8.9–9.1 s |
| Pill click to visible, phone (user timing) | 596–1,102 ms | 603–621 ms | 700–705 ms | **562–602 ms** |
| Pill click to visible, desktop (harness) | 70–76 ms | 53–80 ms | 60–82 ms | 64–75 ms |
| LCP, desktop | 684–1,232 ms | 736–952 ms | 612–1,308 ms | 664–976 ms |
| LCP, phone | 5.0–6.4 s | 4.7–6.5 s | 6.6–7.0 s | 5.2–6.0 s |
| Console errors | 0 | 0 | 0 | 0 |

Since ticket 38, a local build without Sentry variables skips the Sentry build plugin and downloads 258 KB of JS. The same code built on the plugin path, as Vercel builds it, downloads 240 KB (`evidence/round2/after-39/README.md`). Sentry's browser runtime showed no measurable interaction cost in a CPU profile.

**Dev startup (ticket 38)** (`evidence/round2/dev-38/README.md`):

| | "Ready in" | `next.config.ts` load | First `GET /` |
|---|---:|---:|---:|
| Baseline (5f3f71f) | 4.1 s | 9.1 s | 27.1 s |
| Before 38 | 3.5–4.0 s | 8.4–9.2 s | 21.5–25.3 s |
| After 38 | 3.6–4.8 s | **0.26–0.34 s** | **13.1–17.5 s** |

### What each ticket did

- **36:** measured quick wins. Link normalisation runs once instead of in several passes per pill click, the pill no longer remounts on every poll, and date formatters are created only when first used. Signed-out visitors no longer download the Supabase browser client until they open sign-in.
- **37:** one story list for every width instead of two, and search that works while the page loads. This cut the HTML by 22% and DOM nodes by a third, and brought phone hydration about 1.5–2 s earlier.
- **38:** development and local builds no longer import the Sentry config tooling.
- **39:** fixed the pill regression ticket 37 introduced. Cards already on screen no longer re-render when new stories arrive.

### Limitations the owner accepted (2026-12-13)

- **Homepage size, about 522 KB** (111 KB with Brotli). Most of the rest is the 772 article rows that search and filters use (362 KB). Going lower means sending fewer rows at first, which changes what search covers. No obvious low-risk saving remains.
- **The pill on a slow phone takes about 0.6 s** from click to new stories visible (4× CPU, user timing); the harness measures 0.85 s including its own layout reads. The remaining cost is painting and laying out the merged list. Removing it would need list virtualization or deferred rendering, which is disproportionate for this gain.
- **Typing in the first ~9 s on a 4×-throttled phone** can wait behind hydration. Keystrokes after hydration are fast on desktop (p95 24 ms) and noisy on the throttled phone.
- **Phone LCP of about 5–6 s** on this rig comes from a style, layout and font task after DOMContentLoaded (`evidence/round2/PROFILE_FINDINGS.md`, root cause 6). It is probably overstated by a fresh headless Windows profile. Act on it only with field data (for example, Vercel Speed Insights).

### Caveats

- One Windows laptop (i7-1355U, 16 GB) in a OneDrive-synced folder, often under heavy memory pressure from other applications. During ticket 39, Windows had 32.7 GB committed against 15.7 GB of RAM, and the same browser suite took between 13 and 30 minutes. Compare numbers only within one table.
- Live RSS content differs between runs (761–772 stories).
