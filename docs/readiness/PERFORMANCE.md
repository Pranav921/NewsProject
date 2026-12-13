# Performance: baseline and before/after results

Every number here can be reproduced with the scripts in this repository.

- Local runs used one Windows 11 machine. The repository sits in a OneDrive-synced folder.
- Public RSS content changes between runs (761–771 stories), so treat single samples as
  indicative, not as controlled benchmarks.
- Raw JSON for each run is stored under `docs/readiness/evidence/`.

## How to reproduce

```bash
npm run build
node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3200   # separate terminal
node scripts/measure-readiness.mjs <label> http://127.0.0.1:3200                # desktop 1440x900
MOBILE=1 CDP_PORT=9321 node scripts/measure-readiness.mjs <label>-mobile http://127.0.0.1:3200
node scripts/probe-hydration-timezone.mjs https://www.kicker.news/ America/New_York
```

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
`scripts/probe-hydration-timezone.mjs` for America/New_York and UTC. Raw results:
`.next/performance/readiness/after-08-desktop.json` and `after-08-mobile.json`.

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

**Caveats:**
- The mobile run's "first request" (326 ms) followed the desktop run with the feed cache already
  warm, so it is not a cold-start figure.
- Publisher latency varies from run to run, and these are single runs on one machine.
