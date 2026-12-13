# After ticket 37 (commit 3dd3a23)

These runs used the same isolated production build, server and harness as `../after-36/` (including the two harness fixes described there).

| Metric | Baseline (5f3f71f) | After 36 (79e19e7) | After 37 (3dd3a23) |
|---|---|---|---|
| Homepage HTML | 653,814–653,897 B | 665,854–666,417 B | **519,985–520,061 B** |
| Articles in the markup | 60 (two lists) | 60 | **30 (one list)** |
| DOM nodes after load | 1,570–1,572 | 1,575–1,576 | **1,044** |
| JS downloaded | 298 KB | 240 KB | 240 KB |
| LCP, desktop | 684–1,232 ms | 736–952 ms | 612–1,308 ms |
| LCP, phone | 5,044–6,364 ms | 4,708–6,512 ms | 6,560–6,996 ms |
| Keystroke median / p95 after load, desktop | 24 / 48 ms | 24 / 48 ms | **16 / 24 ms** |
| Keystroke median / p95 after load, phone | 80–88 / 1,544–1,776 ms | 64–72 / 456–1,264 ms | 64–80 / 432–1,232 ms |
| Keystrokes over 100 ms, phone (of 48) | 17–20 | 12 | 8–19 |
| Category change p95, phone | 115–116 ms | 80–98 ms | 97–140 ms |
| Pill click to visible, desktop (harness) | 70–76 ms | 53–80 ms | 60–82 ms |
| Pill click to visible, phone (harness) | 775–1,287 ms | 796–845 ms | 884–1,246 ms |
| Console errors | 0 | 0 | 0 |

The phone profiler (`profiles/after37-*.summary.json`, 390×844, 4× CPU) gives three results.

**Typing during load.** Hydration finished at 8.5–9.5 s, against 10.7–11.0 s after 36 and 10.6–11.4 s at baseline. Long tasks during the typing window totalled 8.3–9.1 s, against 10.6–11.5 s after 36. The longest task fell from 3.9–4.0 s to 3.3–3.4 s. One run still had a 4.1 s interaction behind hydration; the other's worst was 760 ms.

**Pill.** These figures are the time between the click and new stories becoming visible, measured with user timing marks:

| Baseline | After 36 | After 37 |
|---|---|---|
| 596–1,102 ms | 603–621 ms | 700–705 ms |

JS self time rose from 721–749 ms to 817–826 ms. The cause is in the code: each card's `animate` prop is `page.entering.has(link)`. `entering` starts as the first 30 links, and a pill click replaces it with only the arrivals. So every existing card's prop flips, and all 30 memoised cards re-render and change their class attribute, instead of only the three new ones. Ticket 39 fixes this.

**Phone LCP.** LCP did not improve. A direct probe found FCP at 4.7 s and LCP at 5.6 s on the lead headline, although the HTML arrives in about 150 ms and DOMContentLoaded comes at about 2.5 s. The round 2 profile attributes this to a 3.2–3.9 s style, layout and font task after DOMContentLoaded (`../PROFILE_FINDINGS.md`, root cause 6). That task is mostly a fixed text-shaping and font cost, which this rig (Windows, fresh headless profile) probably overstates, and CSS A/B tests found no single culprit. Ticket 37 does not address it, and no further work is planned without field data.

**Reading.**

- Ticket 37 reached its structural goals: 146 KB less HTML (−22%), one story list, 34% fewer DOM nodes, desktop typing twice as fast at p95, and hydration about 1.5–2 s earlier on a phone.
- The homepage is now about 520 KB, against the owner's practical target of 500 KB.
- Keystrokes during the first seconds on a slow phone can still wait behind the remaining hydration work.
- The rest of the HTML is mostly article data that search and filters use (`html-breakdown.json`):
  - The serialized data is 378 KB, of which 361 KB is the 770 article rows.
  - Markup is now about 140 KB; class attributes fell from 151 KB to 53 KB.
  - Compressed, the page is 146 KB with gzip or 111 KB with Brotli.
- Getting under 500 KB would mean sending fewer article rows at first. That changes how search and filters cover the feed, so it stays the owner's decision (`../../../PRODUCTION_READINESS.md`).
