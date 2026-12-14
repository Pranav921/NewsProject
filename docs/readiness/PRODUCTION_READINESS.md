# Production readiness

Branch `readiness/product-hardening` is local only: nothing has been pushed, merged or deployed.
Every step below that touches GitHub, Vercel, Supabase, Resend, Sentry or DNS needs the owner's
approval when it runs. Overnight decisions taken without the owner are listed in
`AUTONOMOUS_DECISIONS.md`.

## 1. What changes when this branch ships

| Area | Change | Readers notice? |
|---|---|---|
| Newsletter delivery | Cron secret on every path; `dry-run` unless `VERCEL=1` and `VERCEL_ENV=production`; at most one email per subscriber per New York day, and no repeat within the subscriber's cadence after an unclear provider response. A provider outage can delay or skip a reader's email but never duplicates it (same-key retry; a run killed between claim and send skips that day); 240 s budget, with 60 s required to claim and bounded database requests, that reports `remaining`; reads past 1,000 rows; one 429 retry with the same idempotency key; Sentry Crons check-in | Indirectly: no duplicates, no silent partial runs |
| Newsletter content | Daily and Weekly only (legacy Hourly and Custom are treated as Daily); window since the last send, capped at 2 days (daily) or 7 days (weekly); at most 40 stories plus a "see all" link | Yes |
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
| 4 | Set production variables (section 3), apply the migration, finish the Supabase Auth checklist | Vercel and Supabase show them |
| 5 | Merge to `main`; production deploy | Homepage loads; `X-Vercel-Cache: HIT` on `/api/news?checkForUpdates=1` from a browser; health shows `deliveryMode: "live"`; no new Sentry error groups in 30 minutes |
| 6 | Staged newsletter test with the one approved account (`NEWSLETTER_VERIFICATION.md`, stages 1–9) | Real inbox: arrival, spam folder, SPF/DKIM/DMARC pass, links, unsubscribe and resubscribe |
| 7 | Remove `TEST_NEWSLETTER_EMAIL`; watch the next 13:00 UTC cron | Sentry Crons check-in OK; summary `remaining: 0`; health shows `lastSuccessfulSendAt` and `testGateActive: false` |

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
| `VERCEL`, `VERCEL_ENV` | Set by Vercel. `/api/health/newsletter` must report `deliveryMode: "live"`; otherwise the cron only dry-runs, or fails when it is `null`. Live delivery and the production Redis keys also require a production build (`NODE_ENV=production`, set by the build; never set it by hand). The health check's database result (`ok`, `lastSuccessfulSendAt`) is cached per server instance for 30 seconds |
| `CRON_SECRET` | Set, long and random. Vercel Cron sends it automatically |
| `NEWSLETTER_DELIVERY_MODE` | Unset (production defaults to `live`) or `live`. Setting `dry-run` stops all sends at once (kill switch) |
| `TEST_NEWSLETTER_EMAIL` | Unset, except during stage 6. While set, every send, including the daily cron, goes only to that address |
| `RESEND_API_BASE_URL` | Unset (capture mode is for local tests only) |
| `APP_BASE_URL`, `NEXT_PUBLIC_APP_BASE_URL` | `https://www.kicker.news`; emailed links are built from them |
| `RESEND_API_KEY`, `NEWSLETTER_MAILING_ADDRESS` | Set |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Set; the service role key only on the server |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `REDIS_KEYSPACE` | Set; sign-in and sign-up rate limits depend on Upstash |
| `NEXT_PUBLIC_SENTRY_DSN` (the variable that enables reporting; `SENTRY_DSN` is unused), `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_AUTH_TOKEN` | Set; the auth token only at build time |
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

In the production Supabase project:

- [ ] **Confirm email** is on.
- [ ] **Custom SMTP** is configured. The default SMTP only delivers to team members, so real
      readers would get no confirmation or reset email.
- [ ] **Site URL** is `https://www.kicker.news`.
- [ ] **Redirect allowlist** contains `https://www.kicker.news/auth/confirm`. Password reset links
      add a query string, so also add
      `https://www.kicker.news/auth/confirm?next=/account/update-password`.
- [ ] **Minimum password length** is 8.
- [ ] **Email templates** (Confirm signup, Reset password) are reviewed: sender, wording and link.
      The default `{{ .ConfirmationURL }}` link works, but only in the browser that asked for it.
      For links that also work on another device, use:
  - Confirm signup: `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email`
  - Reset password:
    `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/account/update-password`

  The `token_hash` templates are still required. `/auth/confirm` is an interstitial page: opening
  it verifies nothing, and its one button posts to the app, which verifies the token. Mail
  scanners such as Safe Links open every link in an email, so a link that verified on opening
  would be used up before the reader clicked it. It would also let anyone sign a victim into the
  sender's account just by sending them a link. The default `{{ .ConfirmationURL }}` link gets no
  scanner protection: it verifies at Supabase as soon as it is opened.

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

| Problem | Action | Time |
|---|---|---|
| Any regression after deploy | Vercel → Deployments → the previous production deployment → Promote (instant rollback) | about 1 minute |
| Newsletter misbehaving | Set `NEWSLETTER_DELIVERY_MODE=dry-run` and redeploy, or remove the cron from `vercel.json` | about 2 minutes |
| Bad code on `main` | `git revert` the merge commit and push; Vercel deploys the revert | about 5 minutes |
| Migration problem | `alter table public.saved_articles drop constraint saved_articles_length_limits;` | seconds |
| Auth email problems | Restore the previous Supabase Auth templates and redirects; `{{ .ConfirmationURL }}` still works | minutes |

The branch has no destructive migration and changes no existing data, so rolling back code never
needs a data restore.

## 7. Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| The production schema differs from the reconstructed test schema | Medium | Medium: a query could fail in production that passed locally | Stage 1 (dump and rerun) |
| `VERCEL_ENV` is not `production` at runtime | Low | High: the newsletter only dry-runs | Health shows `deliveryMode`; check at stage 5 |
| `TEST_NEWSLETTER_EMAIL` is left set | Low | High: nobody else receives the newsletter | Stage 7 removes it; health shows `testGateActive` |
| Supabase's default SMTP is still in use | High until configured | High: confirmation and reset emails don't reach readers | Custom SMTP before announcing sign-up |
| The Vercel CDN does not cache polls | Low | Low: each poll costs a function call | Check `X-Vercel-Cache` at stage 5 |
| Homepage HTML is 658 KB (target 500 KB) | Certain | Low to medium on slow phones | Owner decision: load older stories on demand (changes search and filters) |
| Keystrokes in the first seconds on a slow phone wait for hydration | Certain on slow phones | Low | Same as above |
| Free-plan limits (Sentry Crons, Resend, Upstash) | Medium | Medium | Check the plans before promoting the site |
| Delivery is proven only by a local capture server | Certain until stage 6 | Medium | Stage 6 proves one real inbox |

## 8. Open owner decisions

- D5: a shared feed snapshot in Upstash across server instances (decide after production measurements).
- D6: protect `main` and deploy only from it (section 4, CI and deploys).
- D7: advertising inquiries are discarded: replace the form with a contact email or remove it.
- The 500 KB page-weight target (risks above).
- KN-47 and KN-54: Upstash as a hard dependency of sign-in; per-email rate limits or CAPTCHA.
- The privacy page's retention periods (KN-37).
