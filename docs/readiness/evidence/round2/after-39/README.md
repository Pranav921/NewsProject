# After ticket 39 (commit 43b45f9)

These runs used the same isolated production server, port and harness as `../after-37/`, on the code committed as 43b45f9. The harness and pill runs were taken on the identical working tree just before the commit; the review that followed changed nothing.

One build difference: since ticket 38, a local build skips the Sentry build plugin when no Sentry variable is set, and the isolated environment blanks them. Earlier rounds were built with the plugin. The effect is covered under "JS 258 KB versus 240 KB" below.

| Metric | After 37 (3dd3a23) | After 39 (43b45f9) |
|---|---|---|
| Homepage HTML | 519,985–520,061 B | 521,488–522,649 B (live feeds vary) |
| Articles in the markup | 30 | 30 |
| DOM nodes after load | 1,044 | 1,045–1,047 |
| JS downloaded | 240 KB | 258 KB local build without the plugin; **240 KB** with the plugin, as Vercel builds |
| LCP, desktop | 612–1,308 ms | 664–976 ms |
| LCP, phone | 6,560–6,996 ms | 5,200–6,016 ms |
| Keystroke median / p95 after load, desktop | 16 / 24 ms | 16 / 24 ms |
| Keystroke median / p95 after load, phone | 64–80 / 432–1,232 ms | 88–104 / 640–1,232 ms |
| Keystrokes over 100 ms, phone (of 48) | 8–19 | 18–26 |
| Category change p95, phone | 97–140 ms | 96–99 ms |
| Pill click to visible, desktop (harness) | 60–82 ms | 64–75 ms |
| Pill click to visible, phone (harness) | 884–1,246 ms | 849–879 ms |
| Console errors | 0 | 0 |

Files: `after39-{desktop,mobile}-{1,2}.json`.

**Pill (phone profiler, 390×844, 4× CPU, two runs each).**

| | Baseline | After 36 | After 37 | After 39 |
|---|---|---|---|---|
| Click to visible, user timing | 596–1,102 ms | 603–621 ms | 700–705 ms | **562–602 ms** |
| JS self time in the window | — | 721–749 ms | 817–826 ms | **686–719 ms** |
| Click to visible, profiler (innerText check) | — | — | 1,417–1,457 ms | 1,132–1,139 ms |

Ticket 39 removes the after-37 regression. Cards already on screen keep their props when the pill merges new stories, so React skips them, and the click is now faster than after 36. The browser test added in `e2e/new-updates.spec.ts` checks that their class attributes do not change. Files: `profile-pill-{1,2}.txt`, `profiles/after39-pill-*.summary.json`.

**Typing during load (phone profiler).** Hydration finished at 8.9–9.1 s, against 8.5–9.5 s after 37 and 10.6–11.4 s at baseline. Long tasks in the window totalled 8.5–8.8 s, against 8.3–9.1 s; the longest was 4.0–4.1 s, against 3.3–3.4 s. Ticket 39 did not target this, and the figures sit inside this machine's run-to-run range. Files: `profile-type-{1,2}.txt`.

**HTML breakdown** (`html-breakdown.json`). 521,488 B total; 146 KB gzip, 111 KB Brotli. Flight data 395 KB, of which 362 KB is 772 article rows; markup 117 KB. The owner accepted this size on 2026-12-13.

**JS 258 KB versus 240 KB.** The same tree, built with the Sentry plugin path, downloads 240 KB, the same as after 36 and 37 (`after39-plugin-desktop-*.json`). That build used `EXTRA_ENV` with a placeholder DSN on an `.invalid` host, so nothing could be sent. The 18 KB is the local no-plugin build, not ticket 39. Vercel builds set `VERCEL=1` and keep the plugin.

**Sentry runtime cost: none found.** Desktop harness runs on the Sentry-enabled build showed keystroke p95 of 344–824 ms. Those runs coincided with memory pressure: 2.8 GB free of 15.7 GB, and a warm-up fetch of 190–973 ms against 131 ms. A no-plugin run at the same time also reached 552 ms (`after39-desktop-3.json`). The phone CPU profile of a category change settles it (`profile-category-{plugin,noplugin}.txt`):

- Sentry-enabled: 49 ms synchronous, 149 ms to the next frame.
- Without Sentry: 81 ms synchronous, 204 ms to the next frame.
- No Sentry function appears among the top self-time functions in either profile.

**The recurring hydration warning is a test artifact** (`hydration-caret-probe.txt`). The browser suite's output includes a React warning ("A tree hydrated but some attributes … didn't match"). The mismatched attribute is `style={{caret-color:"transparent"}}` on inputs. It has appeared since ticket 17, in passing runs. Its origin:

- No project code sets `caret-color` (searched `app/`, `components/`, `lib/`, `e2e/`).
- Playwright's screenshot, with its default `caret: "hide"`, sets an inline `caret-color: transparent !important` on every input, textarea and contenteditable while it captures, then restores it (`node_modules/playwright-core/lib/coreBundle.js`, the `hideCaret` branch near line 23590). If React hydrates during that window, it reports the inline style as a server/client mismatch.
- The `[browser]` prefix is the Next dev server forwarding browser console messages, so the warning lands wherever the dev server's output is flushed, not next to its test. The screenshot-taking specs that run against the dev server and render signed-in inputs are `e2e/backend/newsletter-journey.spec.ts` and `e2e/ui-evidence.spec.ts`; the warnings name exactly those pages' components (`NewsFeed`'s read-only newsletter email, `AccountSettings`).
- A/B on the isolated dev server (`scripts/perf/dev-isolated.mjs`, then `scripts/perf/hydration-caret-probe.mjs`): full-page screenshots back to back for 6 s after DOMContentLoaded, three rounds:

  | Screenshot mode | Trials with the mismatch |
  |---|---|
  | Playwright default (`caret: "hide"`) | 3 of 3, each on an `<input>` |
  | `caret: "initial"` | 0 of 3 |
  | No screenshots | 0 of 3 |

Readers never run Playwright, so the warning cannot occur for them. It is harmless to the product.

**Browser suite on this code, outside the workflow** (preserved at the owner's request):

- `e2e-full-suite-independent-run.log`: the full suite on the same code at 19:30, with no time limit. 75 passed and 6 skipped (phone-project skips by design), in 13.5 min.
- `e2e-five-failed-tests-run-alone.log`: the five tests that failed in a slow review run (the hydration typing test and four signed-out newsletter tests), run alone at 23:18 on the same code. All passed, in 4–5 s each.

The workflow's own run then passed the full suite in 788 s (report `.git/efficient-dev/runs/20261213-232027-39-review-follow-ups-narrower-feed-retry/report.md`). The earlier failures and timeouts matched the machine's memory pressure: 32.7 GB committed against 15.7 GB of RAM, and the local auth service answering `/user` in 4–14 s.
