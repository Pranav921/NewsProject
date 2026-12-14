# Production readiness

Branch `readiness/product-hardening` is local only: nothing has been pushed, merged or deployed.
Every step below that touches GitHub, Vercel, Supabase, Resend, Sentry or DNS needs the owner's
approval when it runs. Overnight decisions taken without the owner are listed in
`AUTONOMOUS_DECISIONS.md`.

## 1. What changes when this branch ships

| Area | Change | Readers notice? |
|---|---|---|
| Newsletter delivery | Cron secret on every path; `dry-run` unless `VERCEL=1`, `VERCEL_ENV=production` and `NODE_ENV=production` are all set (live by default only then); Vercel production values without a production build refuse to send, rather than dry-running; at most one email per subscriber per New York day, and no repeat within the subscriber's cadence after an unclear provider response. A provider outage can delay or skip a reader's email but never duplicates it (same-key retry; a run killed between claim and send skips that day); 240 s budget, with 60 s required to claim and bounded database requests, that reports `remaining`; reads past 1,000 rows; one 429 retry with the same idempotency key; Sentry Crons check-in | Indirectly: no duplicates, no silent partial runs |
| Newsletter content | Daily and Weekly only (legacy Hourly and Custom are treated as Daily); stories published since 6 hours before the last send (`LATE_STORY_OVERLAP_MS`), so stories dated late are not missed, still capped at 2 days (daily) or 7 days (weekly); weekly emails spread their picks across the days of the week (`selectAcrossDays`); at most 40 stories, with a "See the latest headlines on Kicker News" link (`SEE_ALL_LINK_TITLE`) when there are more | Yes |
| Tracking and unsubscribe | Links trust only the send-log id; click destinations must match what was sent; unsubscribing needs a confirming POST | Yes: one extra click to unsubscribe |
| Accounts | `/auth/confirm` (code and token hash), password reset and update, a real sign-in form, plain error messages | Yes |
| News feed | Stale-while-revalidate cache that keeps last-good stories for 6 hours and limits a cold request's wait to 5 s; CDN-cacheable polls; instant "new stories" pill; non-blocking filters; Eastern Time dates; lighter page | Yes: faster |
| Reliability | Grouped Sentry errors; "account temporarily unavailable" after 4 s; graceful unsubscribe failures | During outages |
| Accessibility | Contrast, 44 px phone targets, error and 404 pages, landmarks, reduced motion, named share buttons, readable placeholders | Yes |
| Security | Security headers; origin and JSON checks; http(s)-only feed links; generic errors; redacted logs; saved-story length caps | No |
| Tooling | Next.js 16.5.1, Sentry 10.78, Playwright e2e (public and isolated backend), CI with browser tests | No |

## 2. Release stages

Stop at the first unexpected result and roll back (section 6).

| Stage | Action | Check |
|---|---|---|
| 0 | The owner reviews the branch locally: `npm ci`, `npm test`, `npm run build`, `npm run test:e2e`; with Docker, `npx supabase@3.6.0 start --workdir e2e` then `npm run test:e2e:all` | All pass |
| 1 | Take the read-only schema dump, replace the reconstructed test baseline, rerun `npm run test:e2e:all` (section 4, Database) | Backend suite passes on the real schema |
| 2 | Push the branch and open a pull request | CI `checks` and `e2e` are green |
| 3 | Vercel preview deployment | Homepage, filters, pill, sign-in and `/newsletter` work; security headers present; `/api/health/newsletter` shows `deliveryMode: "dry-run"` on preview |
| 4 | Set production variables (section 3), including the newsletter safety settings `TEST_NEWSLETTER_EMAIL` (your own address) and `NEWSLETTER_DELIVERY_MODE=dry-run`, before the merge; apply the migration; finish the Supabase Auth checklist | Vercel and Supabase show them |
| 5 | Merge to `main`; production deploy | Homepage loads; `X-Vercel-Cache: HIT` on `/api/news?checkForUpdates=1` from a browser; health shows `deliveryMode: "dry-run"` and `testGateActive: true`; no new Sentry error groups in 30 minutes |
| 6 | Staged newsletter test with one real inbox: runbook Step 9 (dry run, then remove `NEWSLETTER_DELIVERY_MODE` for one live send, still limited to `TEST_NEWSLETTER_EMAIL`) | Real inbox: arrival, spam folder, SPF/DKIM/DMARC pass, links, unsubscribe and resubscribe |
| 7 | Remove `TEST_NEWSLETTER_EMAIL` (runbook Step 9, item 7); watch the next 13:00 UTC cron | Sentry Crons check-in OK; health shows `lastSuccessfulSendAt`; `testGateActive: false` |

The steps for stages 3 to 7 are in [PRODUCTION_RUNBOOK.md](PRODUCTION_RUNBOOK.md); this table
only states the order and the checks.

### After deploy: feeds survive idle spells

In Vercel → Logs, look at the first requests after an idle period (for example the first visit of
the morning), on more than one day:

- [ ] `[rss][snapshot]`: `failedFeeds` stays near its busy-hour level. `staleFeeds` may rise, but
      `articleCount` stays close to normal instead of falling to a few dozen.
- [ ] `[rss][feed][unavailable]` with `reason: "interrupted"` (and a long `durationMs`) is a
      refresh that was paused with the instance. It is expected; the next request retries it.
- A `reason: "network"` line followed by `[rss][feed]` for the same publisher and category is the
  one-time retry succeeding.
- A cold instance can report slow feeds in `failedFeeds` once (the 5-second wait limit); later
  snapshots on that instance should include them.

A new instance has no saved copies, and copies older than 6 hours are dropped, so this does not
cover every first visit.

## 3. Environment variables (Vercel, Production)

Names only. Check them in the Vercel dashboard; never paste values into chat or commits.

| Variable | Production requirement |
|---|---|
| `VERCEL`, `VERCEL_ENV` | Set by Vercel. From stage 4 until stage 6's live send, `/api/health/newsletter` reports `deliveryMode: "dry-run"` on purpose (`NEWSLETTER_DELIVERY_MODE`). Once that variable is removed it must report `deliveryMode: "live"`; otherwise the cron only dry-runs, or fails when it is `null`. Live delivery and the production Redis keys also require a production build (`NODE_ENV=production`, set by the build; never set it by hand). The health check's database result (`ok`, `lastSuccessfulSendAt`) is cached per server instance for 30 seconds |
| `CRON_SECRET` | Set, long and random. Vercel Cron sends it automatically |
| `NEWSLETTER_DELIVERY_MODE` | `dry-run` from stage 4 (before the merge) until stage 6's live send; then unset (production defaults to `live`) or `live`. Setting `dry-run` stops all sends at once (kill switch) |
| `TEST_NEWSLETTER_EMAIL` | Your own address from stage 4 (before the merge) until stage 7; then unset. While set, every send, including the daily cron, goes only to that address |
| `RESEND_API_BASE_URL` | Unset (capture mode is for local tests only) |
| `APP_BASE_URL`, `NEXT_PUBLIC_APP_BASE_URL` | `https://www.kicker.news`; emailed links are built from them |
| `RESEND_API_KEY`, `NEWSLETTER_MAILING_ADDRESS` | Set |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Set; the service role key only on the server |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Set. Required in production: sign-in, sign-up, password reset and change, emailed links and newsletter sign-up fail closed without it (ticket 40) |
| `REDIS_KEYSPACE` | Unset, or `prod-legacy` (runbook Step 5) |
| `NEXT_PUBLIC_SENTRY_DSN` (the only variable that turns Sentry on, for error reporting and newsletter Crons check-ins; `SENTRY_DSN` is not read), `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_AUTH_TOKEN` | Set; the auth token only at build time. Dashboard setting: Sentry "Prevent Storing of IP Addresses" (runbook Step 5) |
| `AI_*`, `ANTHROPIC_API_KEY` | Unchanged by this branch; AI features stay off unless deliberately enabled |
| Sponsor and analytics `NEXT_PUBLIC_*` | Unchanged |

## 4. Checklists outside the repository

### CI and deploys

CI (`.github/workflows/ci.yml`) runs lint, type check, unit tests, the build and a production
dependency audit (high and above) in `checks`, and the public browser suite in `e2e`. It does not
block a merge or a deploy by itself. To make it do so:

- [ ] **First run passes.** Push the branch and open a pull request: `checks` and `e2e` are green.
- [ ] **`main` is protected** (GitHub → Settings → Rules or Branches): changes need a pull request,
      the `checks` and `e2e` status checks must pass, direct pushes and force pushes are blocked,
      and administrators cannot bypass the rule.
- [ ] **Vercel production deploys only from `main`** (Project → Settings → Git: the Production
      Branch is `main`). Do not deploy to production from a local checkout (`vercel --prod`).
- [ ] **The production commit is recorded** after each production deploy (the Vercel deployment
      page shows it):

      Commit: `________` · Date: `________`

The Node version is set in `.nvmrc` and `package.json` `engines` (change both together). Vercel
only honors the major version, so production runs the latest release of that major.

The local production audit (`npm audit --omit=dev --audit-level=high`, 2026-12-13) exits 0:
5 moderate advisories (Sentry build tooling, fixed only by a major Sentry upgrade) and 1 low.

### Supabase Auth

The exact settings and template text are in [PRODUCTION_RUNBOOK.md](PRODUCTION_RUNBOOK.md),
Step 4 and Step 3. This checklist is the same list, not a second version:

- [ ] **Confirm email** is on.
- [ ] **Custom SMTP** is configured. The default SMTP only delivers to team members.
- [ ] **Minimum password length** is 8.
- [ ] **Secure password change** is on (a password change then needs a recent sign-in;
      see the residual risks below).
- [ ] **Site URL** is `https://www.kicker.news`; the redirect allowlist has
      `https://www.kicker.news/auth/confirm` and
      `https://www.kicker.news/auth/confirm?next=/account/update-password`.
- [ ] **Confirm signup** and **Reset password** templates use the `token_hash` links from the
      runbook. Leave Magic link and Invite user alone.

`/auth/confirm` is an interstitial page: opening it verifies nothing, and its one button (labels in runbook Step 4) posts
to the app, which verifies the token. Mail scanners open every link in an email, so a link that
verified on opening would be used up before the reader clicked it. The default
`{{ .ConfirmationURL }}` link gets no scanner protection.

The app also needs `APP_BASE_URL=https://www.kicker.news`: the emailed links are built from it.

### Security headers

`next.config.ts` sends these with every page and API response:

- `Content-Security-Policy: frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=(), interest-cohort=()`
- `X-Frame-Options: DENY`

The app does not set HSTS itself. In Vercel:

- [ ] **HSTS** is confirmed on the production domain: `curl -sI https://www.kicker.news` shows a
      `Strict-Transport-Security` header.

### Database

In the production Supabase project:

- [ ] `supabase/migrations/20261213_add_saved_article_length_limits.sql` is applied. It is the only
      migration on this branch: a `NOT VALID` check constraint that leaves existing rows alone. The
      browser writes saved stories directly, so until it is applied their length limits hold only
      in the app. It sets a 5 s lock timeout, so it fails instead of blocking `saved_articles`
      behind a long transaction; if it times out, run the whole file again at a quiet time.
- [ ] `email_send_logs.id` is a `uuid`; tracking links depend on it.
- [ ] Both earlier repo migrations (`20260424`, `20261030`) are applied (audit KN-46).
- [ ] The read-only schema dump replaces the local test baseline: run
      `npx supabase db dump --schema-only` against production, save it as
      `e2e/supabase/migrations/20260101_reconstructed_baseline.sql`, review it for secrets, then
      `npx supabase@3.6.0 db reset --workdir e2e` and `npm run test:e2e:all`. Compare its RLS
      policies with `e2e/supabase/BASELINE_NOTES.md`.

### Email, monitoring and privacy

- [ ] Resend: the `kicker.news` domain is verified, SPF, DKIM and DMARC pass, and the plan's limits
      cover the subscriber list.
- [ ] Sentry: the `newsletter-send` Crons monitor appears after the first run, with alerts for
      missed or failed check-ins; Crons is available on the current plan.
- [ ] The privacy page's wording and retention periods are reviewed (ticket 10 rewrote it; it does
      not list Anthropic as a processor while AI features are off).

## 5. Newsletter: staged test for one account

See `NEWSLETTER_VERIFICATION.md`, "Staged production plan". It uses only the address in
`TEST_NEWSLETTER_EMAIL`, starts with a `dry-run` send, and ends by removing that variable.

## 6. Rollback

The rollback table is in [PRODUCTION_RUNBOOK.md](PRODUCTION_RUNBOOK.md#rollback). In short:
disable cron jobs first (Vercel → **Schedules** → **Cron Jobs**), because a promoted older
deployment runs the old sender, which ignores `NEWSLETTER_DELIVERY_MODE` and keeps the settings it
was built with; then promote the previous Vercel deployment. On the new code, set
`NEWSLETTER_DELIVERY_MODE=dry-run` to stop sends,
revert bad code on `main`, drop the length-limit constraint if the migration causes trouble, and
restore the previous Supabase Auth email settings. The branch has no destructive migration and
changes no existing data, so rolling back code never needs a data restore.

## 7. Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| The production schema differs from the reconstructed test schema | Medium | Medium: a query could fail in production that passed locally | Stage 1 (dump and rerun) |
| `VERCEL_ENV` is not `production` at runtime | Low | High: the newsletter only dry-runs | Health shows `deliveryMode`; check at stage 5 |
| `TEST_NEWSLETTER_EMAIL` is left set | Low | High: nobody else receives the newsletter | Stage 7 removes it; health shows `testGateActive` |
| Supabase's default SMTP is still in use | High until configured | High: confirmation and reset emails don't reach readers | Custom SMTP before announcing sign-up |
| The Vercel CDN does not cache polls | Low | Low: each poll costs a function call | Check `X-Vercel-Cache` at stage 5 |
| Homepage HTML is about 522 KB (target 500 KB; 111 KB with Brotli) | Certain | Low on slow phones | Accepted by the owner on 2026-12-13; see "Limitations the owner accepted" in [PERFORMANCE.md](PERFORMANCE.md) |
| Pill on a slow phone takes about 0.6 s from click to new stories (4× CPU) | Certain on slow phones | Low | Accepted by the owner on 2026-12-13 (PERFORMANCE.md) |
| Keystrokes in the first ~9 s on a slow phone wait for hydration | Certain on slow phones | Low | Accepted by the owner on 2026-12-13 (PERFORMANCE.md) |
| Free-plan limits (Sentry Crons, Resend, Upstash) | Medium | Medium | Check the plans before promoting the site |
| Delivery is proven only by a local capture server | Certain until stage 6 | Medium | Stage 6 proves one real inbox |

## 8. Decisions

Decided:

- **D5, shared feed cache: no shared snapshot for now.** Degraded pages come from each instance's
  own state; the fix is in the code, not in Upstash. Revisit when production logs still show
  degraded snapshots after ticket 35, when several instances regularly show readers different
  stories, or when a deploy-time cold fetch becomes slow. Details: [D5_SHARED_CACHE.md](D5_SHARED_CACHE.md).
- **D7, advertising inquiries: done (ticket 27).** The page offers a `mailto:latest@kicker.news`
  link; the form that discarded inquiries is deleted.
- **Accepted by the owner (2026-12-13):** homepage HTML about 522 KB, and the slow-phone pill
  (about 0.6 s at 4× CPU). See "Limitations the owner accepted" in [PERFORMANCE.md](PERFORMANCE.md).

Still open (owner decisions):

- **D6:** protect `main` and deploy only from it (section 4, CI and deploys).
- **D8:** a true "past week" for weekly emails needs a stored article history (schema and
  infrastructure). Until then the weekly email describes the stories it contains.
- **Privacy decisions:** `app/privacy/page.tsx` now describes what the code does (tickets 48
  and 50). Retention periods, the legal contact, rights wording and the other open points are
  listed with recommendations in [PRIVACY_DECISIONS.md](PRIVACY_DECISIONS.md).
- **KN-47 and KN-54:** Upstash as a hard dependency of sign-in; per-email rate limits or CAPTCHA.

Security residual risks, owner decisions (full list in [SECURITY_REVIEW.md](SECURITY_REVIEW.md#residual-risks-design-or-dashboard-settings-not-code-defects)):

- A "Signed in as …" notice on the confirm page. Not built; the new-password page has one
  (ticket 47).
- Secure session cookies on HTTPS: done (ticket 47).
- HttpOnly session cookies and a script-blocking CSP: deferred by the owner on 2026-12-14.
  The open risk and the cache-friendly alternatives are in `SECURITY_REVIEW.md`.
- Reset and sign-up timing may hint whether an account exists. Not changed.
