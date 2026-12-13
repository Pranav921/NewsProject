# After ticket 36 (commit 79e19e7)

These runs use the same isolated production build and the same harness as the round 2 baseline at 5f3f71f (`../baseline-*.json`). The server was `next build` and `next start` on 127.0.0.1:3200, with the e2e `webServerEnv`, real RSS feeds and no `.env` files.

| Metric | Baseline desktop | After 36 desktop | Baseline phone | After 36 phone |
|---|---|---|---|---|
| Homepage HTML | 653,897 B | 665,855–665,884 B | 653,814 B | 665,854–666,417 B |
| JS downloaded | 298 KB | 240 KB | 298 KB | 240 KB |
| Total transfer | 759 KB | 491 KB | 546–547 KB | 491 KB |
| LCP | 684–1,232 ms | 736–952 ms | 5,044–6,364 ms | 4,708–6,512 ms |
| Long tasks at load (count / total) | 3 / 473–570 ms | 2 / 400–420 ms | 12 / 4,036–7,384 ms | 7–12 / 2,184–5,566 ms |
| Keystroke median / p95 (after load) | 24 / 48 ms | 24 / 48 ms | 80–88 / 1,544–1,776 ms | 64–72 / 456–1,264 ms |
| Keystrokes over 100 ms | 0–1 of 48 | 0 of 48 | 17–20 of 48 | 12 of 48 |
| Pill click to visible | 70–76 ms | 53–80 ms | 775–1,287 ms | 796–845 ms |
| Console errors | 0 | 0 | 0 | 0 |

The phone profiler (`profiles/after36-*.summary.json`; baseline in `../profiles/r2-pill-*` and `r2-type-*`) found:

- Pill click to visible: 1,127–1,271 ms. The baseline was 1,135–1,869 ms.
- Long tasks: 7 in each run, still including one 3.5–3.8 s hydration task.
- Hydration finished at about 10.7–11.0 s while typing during load. The baseline was 10.6–11.4 s.

**Reading.** Ticket 36 removed about 58 KB of JavaScript from the anonymous page, and fewer keystrokes are slow on a phone after load. Phone LCP and hydration did not change. The page still sends two copies of the story list (mobile 123 KB, desktop 121 KB; see `html-breakdown.json`) and hydrates both. Ticket 37 targets that. The HTML grew by about 12 KB, from ticket 27's lead "Read article" action and wording changes.

**Harness fixes made while measuring.** Both fixes change only when the harness reads a value. Neither changes what it times.

1. **Pill wait.** The pill check ignores visibility signals within 30 s of its effect mounting, and on a 4x-throttled phone that mount happens after hydration. The old harness sent one signal 31 s after navigation, then waited 60 s, but the next timed poll is 180 s away. In the first after-36 phone runs it timed out ("Timed out: pill appears"). The harness now sends the signal on each 200 ms wait cycle until the pill appears. The app allows at most one check every 30 s, so this cannot add extra checks.
2. **LCP read.** The harness stored LCP from an observer callback, and Chrome runs those callbacks at low priority. On a busy throttled page the callback had not run when the harness read the value, so it recorded LCP as 0. A direct probe on the same build showed FCP at 4.7 s and LCP at 5.6 s; the LCP element was the lead headline link. The harness now asks a buffered observer at read time and waits up to 5 s.

The baseline desktop and phone runs recorded both values without these fixes, so they stay comparable.
