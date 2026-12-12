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
| | | | |
