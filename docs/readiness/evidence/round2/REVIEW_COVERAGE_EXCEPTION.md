# Review-coverage exception: round 2 measurement files (owner-approved)

**Approved by the owner on 2026-12-14**, for the round 2 release gate (run
`20261214-023447`, `--review-only --base 5f3f71f --release`). That gate ended NEEDS ATTENTION on
review coverage alone: its reviewers never read the 73 files listed below line by line.

**Scope.** The exception covers exactly these 73 files, as they are at commit 88ba78c. It covers
no other file, no later version of these files, and no future gate. The workflow's coverage rule
was not changed: every other changed file in that gate (code, tests, configuration and documents,
189 files) was read by a reviewer. A change to any listed file needs review again.

**What the files are.** Raw output from the measurement harness (`scripts/measure-readiness.mjs`),
CPU-profile summaries, Playwright logs and one hydration probe. Each folder's `README.md` and
`PROFILE_FINDINGS.md` explain them, and those summaries *were* reviewed. The owner asked for the
raw files to be kept, so they were not trimmed to pass the check.

## Verification by the lead (2026-12-14)

| Check | Result |
|---|---|
| Location and type | All 73 are under `docs/readiness/evidence/round2/`: 58 JSON (every one parses), 13 text profile summaries, 2 Playwright logs. 753,136 characters in all. |
| Credentials | None. No JWTs, bearer tokens, API-key prefixes (Stripe, Resend, Supabase, AWS, GitHub, Slack) or cookie values. The repository-wide `cycle.py --scan-secrets` also reports no possible credentials. |
| Personal data | None of a real person. The only email address is `kicker-e2e+…-journey@example.test`, a disposable address the browser tests create and delete (`after-39/e2e-full-suite-independent-run.log`). The only IP address is `127.0.0.1` (63 files). No user IDs, no home-folder paths. The one match for "password" is the name of a browser test. |
| Supports the reported numbers | The `PERFORMANCE.md` round 2 table matches the files. Homepage HTML 653,897 → 522,649 bytes; DOM nodes 1,570 → 1,047; JS 298 → 258 KB (local build) and 240 KB (plugin build, `after39-plugin-desktop-*.json`); desktop keystroke p95 48 → 24 ms; desktop LCP 684–1,232 → 664–976 ms; phone keystroke p95 1,544–1,776 → 640–1,232 ms; phone LCP 5.0–6.4 → 5.2–6.0 s; 0 console errors (`baseline-*.json`, `after-39/after39-{desktop,mobile}-{1,2}.json`). The noisier runs (`after39-desktop-3/4`, the plugin runs) were taken under memory pressure and are disclosed in `after-39/README.md`. |

## The 73 files

- `docs/readiness/evidence/round2/after-36/profiles/after36-type-2.summary.json`
- `docs/readiness/evidence/round2/after-37/after37-desktop-1.json`
- `docs/readiness/evidence/round2/after-37/after37-desktop-2.json`
- `docs/readiness/evidence/round2/after-37/after37-mobile-1.json`
- `docs/readiness/evidence/round2/after-37/after37-mobile-2.json`
- `docs/readiness/evidence/round2/after-37/html-breakdown.json`
- `docs/readiness/evidence/round2/after-37/html-breakdown.txt`
- `docs/readiness/evidence/round2/after-37/profile-pill-1.txt`
- `docs/readiness/evidence/round2/after-37/profile-pill-2.txt`
- `docs/readiness/evidence/round2/after-37/profile-type-1.txt`
- `docs/readiness/evidence/round2/after-37/profile-type-2.txt`
- `docs/readiness/evidence/round2/after-37/profiles/after37-pill-1.summary.json`
- `docs/readiness/evidence/round2/after-37/profiles/after37-pill-2.summary.json`
- `docs/readiness/evidence/round2/after-37/profiles/after37-type-1.summary.json`
- `docs/readiness/evidence/round2/after-37/profiles/after37-type-2.summary.json`
- `docs/readiness/evidence/round2/after-39/after39-desktop-1.json`
- `docs/readiness/evidence/round2/after-39/after39-desktop-2.json`
- `docs/readiness/evidence/round2/after-39/after39-desktop-3.json`
- `docs/readiness/evidence/round2/after-39/after39-desktop-4.json`
- `docs/readiness/evidence/round2/after-39/after39-mobile-1.json`
- `docs/readiness/evidence/round2/after-39/after39-mobile-2.json`
- `docs/readiness/evidence/round2/after-39/after39-plugin-desktop-1.json`
- `docs/readiness/evidence/round2/after-39/after39-plugin-desktop-2.json`
- `docs/readiness/evidence/round2/after-39/after39-plugin-desktop-3.json`
- `docs/readiness/evidence/round2/after-39/after39-plugin-desktop-4.json`
- `docs/readiness/evidence/round2/after-39/e2e-five-failed-tests-run-alone.log`
- `docs/readiness/evidence/round2/after-39/e2e-full-suite-independent-run.log`
- `docs/readiness/evidence/round2/after-39/html-breakdown.json`
- `docs/readiness/evidence/round2/after-39/html-breakdown.txt`
- `docs/readiness/evidence/round2/after-39/hydration-caret-probe.txt`
- `docs/readiness/evidence/round2/after-39/profile-category-noplugin.txt`
- `docs/readiness/evidence/round2/after-39/profile-category-plugin.txt`
- `docs/readiness/evidence/round2/after-39/profile-pill-1.txt`
- `docs/readiness/evidence/round2/after-39/profile-pill-2.txt`
- `docs/readiness/evidence/round2/after-39/profile-type-1.txt`
- `docs/readiness/evidence/round2/after-39/profile-type-2.txt`
- `docs/readiness/evidence/round2/after-39/profiles/after39-category-noplugin.summary.json`
- `docs/readiness/evidence/round2/after-39/profiles/after39-category-plugin.summary.json`
- `docs/readiness/evidence/round2/after-39/profiles/after39-pill-1.summary.json`
- `docs/readiness/evidence/round2/after-39/profiles/after39-pill-2.summary.json`
- `docs/readiness/evidence/round2/after-39/profiles/after39-type-1.summary.json`
- `docs/readiness/evidence/round2/after-39/profiles/after39-type-2.summary.json`
- `docs/readiness/evidence/round2/baseline-desktop-1.json`
- `docs/readiness/evidence/round2/baseline-desktop-2.json`
- `docs/readiness/evidence/round2/baseline-mobile-1.json`
- `docs/readiness/evidence/round2/baseline-mobile-2.json`
- `docs/readiness/evidence/round2/cold-start-local.json`
- `docs/readiness/evidence/round2/dev-38/dev-after38-1.json`
- `docs/readiness/evidence/round2/dev-38/dev-after38-2.json`
- `docs/readiness/evidence/round2/dev-38/dev-before38-transcribed.json`
- `docs/readiness/evidence/round2/dev-startup.json`
- `docs/readiness/evidence/round2/fiber-census-phone.json`
- `docs/readiness/evidence/round2/first-layout-breakdown.json`
- `docs/readiness/evidence/round2/html-breakdown.json`
- `docs/readiness/evidence/round2/production-gets.json`
- `docs/readiness/evidence/round2/profiles/r2-category-1.json`
- `docs/readiness/evidence/round2/profiles/r2-load-2.json`
- `docs/readiness/evidence/round2/profiles/r2-load-3.json`
- `docs/readiness/evidence/round2/profiles/r2-load-5cards.json`
- `docs/readiness/evidence/round2/profiles/r2-load-nobalance.json`
- `docs/readiness/evidence/round2/profiles/r2-load-noclamp.json`
- `docs/readiness/evidence/round2/profiles/r2-load-nofade.json`
- `docs/readiness/evidence/round2/profiles/r2-load-nofonts.json`
- `docs/readiness/evidence/round2/profiles/r2-load-nohit-2.json`
- `docs/readiness/evidence/round2/profiles/r2-load-nohit.json`
- `docs/readiness/evidence/round2/profiles/r2-load-notransform.json`
- `docs/readiness/evidence/round2/profiles/r2-pill-3.json`
- `docs/readiness/evidence/round2/profiles/r2-pill-4.json`
- `docs/readiness/evidence/round2/profiles/r2-pill-textcontent-1.json`
- `docs/readiness/evidence/round2/profiles/r2-pill-textcontent-2.json`
- `docs/readiness/evidence/round2/profiles/r2-type-1.json`
- `docs/readiness/evidence/round2/profiles/r2-type-2.json`
- `docs/readiness/evidence/round2/profiles/r2-type-focus-1.json`
