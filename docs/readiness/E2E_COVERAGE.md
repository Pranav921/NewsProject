# Browser end-to-end tests

Playwright runs the real app with fixture news and no production credentials.

## How to run

```sh
npm run test:e2e      # every public spec
npm run ui-evidence   # screenshots and manifest only; needs the local Supabase stack (below)
```

- Google Chrome must be installed (`channel: "chrome"`). No Playwright browser download is needed.
- Port 3300 must be free. The suite never reuses a running server.
- `npm run dev` may keep running: it has its own port (3000) and build folder. Stop
  `npm run dev:remote` first, because Next allows one dev server per build folder.

## What each spec covers

| Spec | Runs at | Covers |
|---|---|---|
| `e2e/smoke.spec.ts` | 1440×900 and 390×844 (touch); some tests at extra widths | Homepage lead and cards; filters and "Clear filters"; page weight (small logo, lead image only where it shows, no layout shift); security headers on `/` and `/api/news`; share buttons named after their headline; the lead headline clickable at 640, 768, 820 and 1000 px; the share menu from the keyboard and a failed copy; the lead share tray unclipped at 768–1023 px; the signed-out Save prompt; the story and source count at 320–1440 px; a dead email link opening the sign-in form; `/about` and `/privacy`; no console or page errors |
| `e2e/a11y.spec.ts` | 390 and 1440 px wide; some tests at 390 px only | axe WCAG 2 A/AA plus heading and landmark rules on `/`, `/newsletter`, `/privacy` and an unknown address (no violations allowed); the open auth panel (no serious or critical violations); the branded 404; 44 px phone hit areas; placeholder contrast of at least 4.5:1; reduced motion |
| `e2e/ui-evidence.spec.ts` | 1440×900, 820×1180, 390×844 | Screenshots in `ui-evidence/` and `ui-evidence/manifest.json`, with axe violation counts by rule id. Signed-in states are skipped under `npm run test:e2e` |
| `e2e/newsletter-signup.spec.ts` | 390 and 1440 px wide | `/newsletter` signed out: account actions, no form, no serious axe violations. Signed in (only with the local stack): resubscribing a legacy row, account settings, the failed-save message |
| `e2e/filters.spec.ts` | 1440×900 and 390×844 (touch) | Typing a search and choosing a category update the inputs at once, and the visible cards match the expected fixture subset at each step, including after "Clear filters" |
| `e2e/hydration.spec.ts` | Browser time zones America/Los_Angeles and Asia/Tokyo | The homepage hydrates with no React hydration or page error, and card times are shown in Eastern Time ("ET") |
| `e2e/new-updates.spec.ts` | 1440×900 and 390×844 (touch) | The pill shows the polled stories with no further `/api/news` request; a quietly merged recovered feed keeps the loaded cards; an active category filter is preserved |

### Accessibility allowlist

Empty. `KNOWN_VIOLATIONS` in `e2e/a11y.spec.ts` lists no rule ids: the last entries (`button-name`,
KN-24; `color-contrast`, KN-27; `select-name`, KN-28) were removed when tickets 22, 19, 23 and 15
fixed them, so any axe violation on the checked pages fails the run. Add an id only together
with a ledger entry in `AUDIT_LEDGER.md`, and remove it when that entry is fixed.

### Known noise in the output: a `caret-color` hydration warning

A full run can print `[browser] A tree hydrated but some attributes of the server rendered HTML
didn't match …` with `style={{caret-color:"transparent"}}` on an input. Seeing it is no failure.
It comes from Playwright, not the app:

- Playwright's screenshot (default `caret: "hide"`) sets that inline style on every input while it
  captures. When a capture overlaps React hydration on the dev server, React reports it.
- The `[browser]` prefix is the dev server forwarding browser console output, so the line lands
  anywhere in the log, not next to its test.
- An A/B probe settled it on 2026-12-13: 3 of 3 trials with Playwright's default produced the
  warning, against 0 of 3 with `caret: "initial"` and 0 of 3 with no screenshots
  (`docs/readiness/evidence/round2/after-39/README.md`).

Readers never run Playwright. `e2e/hydration.spec.ts` still fails on real hydration errors, because
it takes no screenshots.

## Isolation guarantees

- The dev server runs with `NODE_ENV=test`, so Next does not load `.env.local`.
- Every variable the app reads is set in `webServer.env` (`e2e/support/env.ts`), which also
  overrides the shell and other env files. Supabase points at an unused loopback port, keys are
  dummies, third-party services are blank and AI flags are false.
- The isolation guard (`assertIsolatedEnv`, `e2e/support/guard.ts`) runs when the Playwright
  config loads and again in global setup. It aborts if the Supabase URL or
  `RESEND_API_BASE_URL` is not loopback, `RESEND_API_KEY` is not a fixture key, delivery mode is
  `live`, or a Vercel, Upstash, Anthropic or Sentry variable is set.
  `tests/local-dev-env.test.mjs` proves each case.
- The backend suite and `npm run dev` build their environment with one function,
  `localServerEnv` (`e2e/backend/env.ts`), on top of the values above. They differ only in
  origin, ports, build folder and feed source, and `npm run dev` runs the same guard.
- News comes from `e2e/fixtures/news.json` through `KICKER_NEWS_FIXTURE_PATH`, which is ignored
  unless `NODE_ENV` is `test` or `development`. No publisher is contacted.
- The browser blocks every host except `127.0.0.1:3300`, and its clock is fixed at the fixture's
  `referenceTime`.
- One limit: `next/font/google` may download fonts when the dev server compiles. That request
  comes from Next, not from a test, and carries no app data.

## Backend specs (local Supabase)

Specs in `e2e/backend/` use a real Supabase in Docker on this machine, never a hosted one.
`npm run test:e2e` ignores them and needs none of this.

### How to run

```sh
npx supabase@3.6.0 start --workdir e2e   # Docker must be running; applies e2e/supabase/migrations
npm run test:e2e:all                     # public projects plus the `backend` project
npm run test:e2e:all -- backend-smoke    # one spec; the stack is still required
npx supabase@3.6.0 stop --workdir e2e
```

Ports 3300 (public app), 3301 (backend app) and 3302 (capture server) must be free.

| Spec | Covers |
|---|---|
| `e2e/backend/backend-smoke.spec.ts` | A confirmed user made through the local admin API signs in through the UI and is cleaned up |
| `e2e/backend/auth-journey.spec.ts` | Sign-up, the emailed confirmation link, sign-out, password reset and sign-in with Enter. Restart the stack after a `config.jsonc` change |
| `e2e/backend/newsletter-journey.spec.ts` | Subscribe, send, tracked and tampered links, unsubscribe, resubscribe and cleanup. See `NEWSLETTER_VERIFICATION.md` |
| `e2e/backend/saved-stories.spec.ts` | A signed-in reader opens Saved stories through the feed header at 320, 390, 768, 1024 and 1279 px (hit-tested, then clicked); "Browse all" from the empty state returns to the feed; three quick taps on different stories all save (per-article locks) |

The backend app reads the news fixture with its dates moved to the present
(`.next/e2e-news.json`), because the sender only mails recent stories.

The schema is reconstructed from the application code (`e2e/supabase/BASELINE_NOTES.md`), so these
specs do not prove anything about the production schema.

### Isolation

- `e2e/backend/global-setup.ts` reads the keys from `supabase status`, never from `.env*`.
- Before any write it refuses to start unless the Supabase URL is `http://127.0.0.1:55421`, the
  service-role key is the local stack's, delivery mode is `capture` and `RESEND_API_BASE_URL` is
  the capture server. `tests/e2e-backend.test.mjs` proves this.
- It then starts its own `next dev` on 3301 with `NODE_ENV=test`, building into `.next/e2e-backend`.
- The browser blocks every host but the backend app and the local Supabase.
- Test identities are `kicker-e2e+<run-id>@example.test`. Teardown removes the run's identities,
  even after a failure; setup removes test identities older than one hour.

### Captures and Mailpit

- Newsletter emails: one JSON file per `POST /emails` (headers and body) in `.next/e2e-captures/`,
  emptied at the start of each run. Specs read them with `capturedEmails()` in
  `e2e/backend/helpers.ts`.
- Supabase Auth emails: open Mailpit at `http://127.0.0.1:55424`. Specs use
  `mailpitMessages(address)`.

### Test identity tool

```sh
node scripts/e2e-identity.mjs inventory --email kicker-e2e+abc@example.test
node scripts/e2e-identity.mjs inventory --all-test-identities
node scripts/e2e-identity.mjs cleanup --email kicker-e2e+abc@example.test           # dry run
node scripts/e2e-identity.mjs cleanup --email kicker-e2e+abc@example.test --apply
```

- Only addresses matching `^kicker-e2e\+[a-z0-9-]+@` are accepted.
- `--apply` writes the listed ids to a manifest (`--manifest <file>`, by default under
  `.e2e-manifests/`) and then deletes only those. If it is interrupted, rerun with the same
  `--manifest`. It refuses if the identity has gained records that the manifest does not list.
- With neither `NEXT_PUBLIC_SUPABASE_URL` nor `SUPABASE_SERVICE_ROLE_KEY` set, it uses the local
  stack. It reads no env files.
- A non-loopback URL needs `--allow-remote` and an `--email` equal to `TEST_NEWSLETTER_EMAIL`,
  so `--all-test-identities` is local only.

## In CI

The `e2e` job in `.github/workflows/ci.yml` runs `npm run test:e2e` on `ubuntu-latest` with the
runner's Google Chrome and the Node version in `.nvmrc`. It needs no repository secrets.

- With `CI` set, a failed test is retried once, traces of failed attempts are kept, and an HTML
  report is written next to the list output.
- When the job fails, download the `playwright-report` artifact: it holds `playwright-report/`
  and `test-results/`.
- CI never runs the backend specs: they need Docker and the owner's schema, so run
  `npm run test:e2e:all` locally.
