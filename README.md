# Kicker News

Kicker News is a Next.js 16 App Router news app that aggregates trusted RSS and Atom feeds into a clean public homepage, then layers on personalized features for signed-in users.

## Project Overview

The app has two main modes:

- A public news feed for signed-out visitors
- A personalized dashboard for signed-in users

Core article identity is based on `article.link`, which is treated as the canonical article key throughout the app.

## Tech Stack

- Next.js 16 App Router
- React
- TypeScript
- Tailwind CSS
- Supabase Auth and Postgres
- Resend
- Vercel

## Core Features

- Public news feed
- Authenticated dashboard
- Saved articles
- Custom alerts and smart alert matching
- Newsletter subscriptions and preferences
- One-click unsubscribe flow
- Email analytics
- Public SEO and marketing pages

## Local Setup

1. Clone the repository
2. Install dependencies. Use Node 24.12 (the version in `.nvmrc` and `package.json` `engines`).

```bash
npm install
```

3. Start the development server (no env file needed)

```bash
npm run dev
```

## Local development

`npm run dev` starts the app at `http://localhost:3000` with an isolated environment. It never
loads `.env.local`: it runs `next dev` with `NODE_ENV=test`, sets or blanks every variable in
`.env.example`, and builds into `.next/local-dev`, so it can run beside the browser tests. AI,
analytics, Sentry and Upstash are off, and newsletters are never live. News comes from the real
public RSS feeds; `npm run dev -- --fixture` uses `e2e/fixtures/news.json` instead.

It starts in one of two modes:

- **Local accounts mode**, when the local Supabase stack is running. Sign-up, sign-in and saved
  stories work against the stack at `http://127.0.0.1:55421`, with keys read from
  `supabase status`.
- **Offline mode**, when it is not (for example, Docker is closed). Public pages work; accounts
  are unavailable.

```bash
npm run stack:start    # needs Docker Desktop; then restart npm run dev
npm run stack:status
npm run stack:stop
```

Restart the stack after a change to `e2e/supabase/config.jsonc`.

**Mailpit** is the stack's local inbox at `http://127.0.0.1:55424`. Nothing leaves your machine:
auth emails arrive there, and newsletters are captured by a loopback server, kept in
`.next/local-dev/captures` (emptied at each start) and forwarded there too.

### Test accounts

These work on the local stack only, and only on `kicker-local+<name>@example.com` addresses.

```bash
npm run local:accounts -- create alex    # confirmed account; the password is printed once
npm run local:accounts -- list
npm run local:accounts -- delete kicker-local+alex@example.com
npm run local:accounts -- delete --all
```

Deleting removes the auth user and every row the account owns, and reports what it removed.

### Local newsletters

With `npm run dev` running in local accounts mode, sign in as a test account, subscribe on
`/newsletter`, then trigger a send from a second terminal:

```bash
npm run local:newsletter               # sends to subscriptions that are due
npm run local:newsletter -- --reset    # first makes local test accounts due again
```

Read the result in Mailpit at `http://127.0.0.1:55424`. `--reset` clears `last_sent_at` for
`kicker-local+` and `kicker-e2e+` subscriptions only.

### Checking the local setup

`npm run dev:check` starts its own server on a free port from 3390 to 3399, signs up a
disposable account, confirms it, signs in, resets the password, receives a captured
newsletter, then deletes the account and stops the server. It prints a pass or fail line per
step and exits non-zero on any failure. The stack must be running.

These three commands read the local keys from `supabase status`, and refuse to run when the
shell already holds a different Supabase URL or service-role key.

**`npm run dev:remote`** is plain `next dev` with `.env.local`. Avoid it: that file points at the
production database, so sign-ups and edits are real, and it holds real email and Redis
credentials. Use it only on purpose.

The local schema is a **reconstruction** from the application code
(`e2e/supabase/BASELINE_NOTES.md`) until the owner's schema dump replaces it, so it can differ
from production.

## Environment Variables

For `dev:remote` and local production builds, copy `.env.example` to `.env.local` and fill in the
values you need. Deployments take theirs from Vercel.

### Supabase

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`

### Resend

- `RESEND_API_KEY`

### App URL

- `APP_BASE_URL`
- `NEXT_PUBLIC_APP_BASE_URL`

### Optional Observability

- `NEXT_PUBLIC_SENTRY_DSN` (turns Sentry on: error reporting and the newsletter check-ins)
- `SENTRY_AUTH_TOKEN`
- `SENTRY_ORG`
- `SENTRY_PROJECT`

`SENTRY_DSN` is not used by the app, and setting it alone does not turn Sentry on.

### Cron and Newsletter

- `CRON_SECRET`
- `TEST_NEWSLETTER_EMAIL`
- `NEWSLETTER_DELIVERY_MODE`
- `RESEND_API_BASE_URL` (capture mode only)
- `NEWSLETTER_MAILING_ADDRESS`

### Upstash Redis (required for login and sign-up)

- `UPSTASH_REDIS_REST_URL`
- `UPSTASH_REDIS_REST_TOKEN`

Rate limiting fails closed: in production, login and sign-up return 503 when these
are missing or Upstash cannot be reached.

### Optional Analytics (currently inert)

- `NEXT_PUBLIC_PLAUSIBLE_DOMAIN`
- `NEXT_PUBLIC_GA_MEASUREMENT_ID`
- `NEXT_PUBLIC_POSTHOG_KEY`

### Inert `NEXT_PUBLIC_*` variables

Setting these has no visible effect today:

- `NEXT_PUBLIC_PLAUSIBLE_DOMAIN`, `NEXT_PUBLIC_GA_MEASUREMENT_ID` and
  `NEXT_PUBLIC_POSTHOG_KEY`: the app loads no Plausible, Google Analytics or PostHog
  script, so no events reach those providers.
- `NEXT_PUBLIC_IN_FEED_SPONSOR_ENABLED`: the in-feed sponsor card is not rendered.

### Optional Sponsors

- `NEXT_PUBLIC_IN_FEED_SPONSOR_ENABLED`
- `NEWSLETTER_TOP_SPONSOR_LABEL`
- `NEWSLETTER_TOP_SPONSOR_TITLE`
- `NEWSLETTER_TOP_SPONSOR_DESCRIPTION`
- `NEWSLETTER_TOP_SPONSOR_CTA_TEXT`
- `NEWSLETTER_TOP_SPONSOR_CTA_URL`
- `NEWSLETTER_MID_SPONSOR_LABEL`
- `NEWSLETTER_MID_SPONSOR_TITLE`
- `NEWSLETTER_MID_SPONSOR_DESCRIPTION`
- `NEWSLETTER_MID_SPONSOR_CTA_TEXT`
- `NEWSLETTER_MID_SPONSOR_CTA_URL`

## Common Commands

```bash
npm run dev            # isolated local dev server (never loads .env.local)
npm run dev:remote     # next dev with .env.local: production data, deliberate use only
npm run dev:check      # sign-up, reset and newsletter checks against the local stack
npm run local:accounts # local test accounts (kicker-local+ addresses only)
npm run local:newsletter # send due local newsletters to Mailpit
npm run lint
npx tsc --noEmit
npm test               # unit tests (Node test runner, mocked services, no network)
npm run test:e2e       # public browser specs
npm run test:e2e:all   # all browser projects; needs the local Supabase stack (npm run stack:start)
npm run ui-evidence    # screenshots and axe counts in ui-evidence/
npm run build
```

Browser test coverage, the local stack and each project are described in
[docs/readiness/E2E_COVERAGE.md](docs/readiness/E2E_COVERAGE.md).

## RSS Feed Architecture

- Feed configuration lives in `lib/feeds.ts`
- RSS and Atom parsing plus normalization live in `lib/rss.ts`
- API consumers read article data through `getAllNewsItems(...)`
- `article.link` is the canonical article identity used for feed dedupe, saved articles, alerts, and newsletter tracking

Do not change `lib/rss.ts` unless parser behavior actually needs to change.

## How to Add or Edit RSS Feeds

Update `lib/feeds.ts` when adding or editing sources.

Each feed entry should include:

- a user-facing source name
- the RSS or Atom URL
- the coverage value used by the feed filters

When editing feeds:

- keep the source naming stable unless there is a real product reason to rename it
- preserve any metadata used by filters
- avoid parser changes unless the feed format truly requires it

### Topics and newsletter ordering

The catalog includes 26 active feeds from 14 source names. New publishers include Ars
Technica, TechCrunch, NASA, ScienceDaily, PBS NewsHour, and Deutsche Welle.
Dedicated topic feeds expand BBC, Guardian, and NPR coverage. Publisher feed
references: [BBC](https://support.bbc.co.uk/platform/feeds/NewsFeeds.htm),
[Guardian](https://www.theguardian.com/help/feeds), and
[NASA](https://www.nasa.gov/rss-feeds/).

`lib/news-categories.ts` defines ten categories: business, education,
entertainment/culture, environment, general news, health, politics, science/space,
sports, and technology. Dedicated feeds supply the category; general feeds use
recognized RSS/Atom topic metadata and fall back to general news. Categories are
preserved when identical links appear in multiple feeds and when stories are saved.
Older saved articles without topic metadata appear under General News.

The category menu works alongside search, source, coverage, time, and saved-story
filters. Account → Newsletter → Newsletter order lets subscribers choose
**Group by category**. Category sections are alphabetical and preserve the existing
recency or personalized ranking within each section. Both HTML layouts and plain
text emails use the same order; existing subscribers keep their current order.

Before deploying these changes, apply
`supabase/migrations/20261030_add_newsletter_sort_order.sql` in Supabase. It adds
`newsletter_subscriptions.sort_order` (default `default`, optional `category`) and
the nullable `saved_articles.category` field. Deploy the migration before the app.

Additional validation commands (Node 24):

```bash
# Verify topic feeds over the network; --all checks every active feed;
# --retired re-checks the four retired endpoints (see docs/RSS_FEED_HEALTH.md).
node --experimental-strip-types scripts/validate-news-feeds.mjs
node --experimental-strip-types scripts/validate-news-feeds.mjs --all
node --experimental-strip-types scripts/validate-news-feeds.mjs --retired

# Real-component browser checks, using installed Chrome and a temporary local route.
# Override CHROME_PATH when Chrome is installed elsewhere.
node scripts/validate-news-ui.mjs
node scripts/validate-news-ui.mjs --live-homepage
```

The browser check uses local ports 3100 and 9311, mocks newsletter saves, checks
seven viewport widths from 320px to 1920px, saved-story filtering, and both header
variants with pending updates. `--live-homepage` also checks the actual homepage
with live news. It removes its temporary route and generated route types on exit. It does
not sign in, write account data, or send email. Live feed availability varies.
The four endpoints that always failed (CNN, USA Today, Reuters U.S., Reuters World)
were confirmed permanently retired by their publishers on November 15, 2026 and are
no longer fetched; evidence and the re-check procedure are in
[docs/RSS_FEED_HEALTH.md](docs/RSS_FEED_HEALTH.md). Feed failures remain isolated,
requests time out after 12 seconds, and a partial outage shows a compact notice
listing the affected publishers instead of a banner.

`node scripts/validate-dashboard-ui.mjs` checks the signed-in dashboard's **News
Feed** / **AI Hub** sections (ports 3104/9315): tabs and keyboard, `?view=ai` direct
links, Back/Forward, state and scroll preservation, the feed-health notice and three
widths, with every `/api/*` request intercepted in the browser.

## AI News Briefing (disabled by default)

The signed-in dashboard can show **View AI Briefing**, an on-demand, shared briefing
with up to five sourced items. It reuses RSS ingestion and story deduplication.
Results summarize bounded publisher metadata, not full articles. Claude calls use
Anthropic's official TypeScript SDK and Messages API server-side, with structured
output, validated input references, Redis caching,
generation leases, authenticated-user limits, and global attempt budgets.

See [AI Briefing setup and tests](docs/AI_BRIEFING.md),
[AI development provenance](docs/AI_DEVELOPMENT.md), and
[separate repository follow-up issues](docs/FOLLOW_UP_ISSUES.md).
Keep `AI_BRIEFING_ENABLED=false` until paid testing is approved. Production also
requires `AI_BRIEFING_PRODUCTION_VERIFIED=true` after rollout review and approval.
Configure private `ANTHROPIC_API_KEY`, `AI_BRIEFING_PROVIDER=anthropic`, and
`AI_BRIEFING_MODEL=claude-haiku-5-5`. This model ID and structured JSON compatibility
were verified against official Anthropic documentation; account access still needs
the separately approved live smoke test. Existing private environment files are
not modified automatically.

## Newsletter System Overview

Newsletter delivery uses:

- `newsletter_subscriptions` for subscription state
- `app/api/send-newsletter/route.ts` for send orchestration
- `lib/newsletter.ts` for subject lines, HTML/text rendering, unsubscribe URLs, and tracking URLs
- `lib/newsletter-deduplication.ts` for cross-source story deduplication
- Resend for delivery

The send route is responsible for:

- eligibility checks
- merging matching recent stories across sources before per-user selection, preferring a non-paywalled version when available
- ranking and personalization selection
- dedupe against previously sent articles
- unsubscribe handling
- open and click tracking integration

There are two cadences, counted in New York calendar days: **daily** (one email
per day) and **weekly** (one every 7 days). Stored `hourly` and `custom`
subscriptions are delivered daily.

Each email covers the stories published since 6 hours before that subscriber's
previous send, capped at 2 days (daily) or 7 days (weekly); a first email covers
24 hours or 7 days. Stories already sent are not repeated. The RSS feeds hold
only a few days of stories and none are stored, so a weekly email covers only
what is still in the feeds, and its wording names only the period its stories
span. A weekly email takes stories from each day in turn, at most 5 per source.
An email lists at most 40 stories, says how many more there were, and links to
the latest headlines on the site. Clicks on 3 or more links of one email within
10 seconds are treated as a link scanner and ignored by personalization.

The sender reads available subscription columns and defaults missing optional
preferences, so a pending category migration cannot stop scheduled email delivery.
The category settings migration is still required to save category preferences.
For a targeted delivery check, `/api/send-newsletter?email=<subscriber-email>`
uses the same cron authorization and only considers that active subscription.
Normal cadence checks and previously sent article exclusions still apply.

Every send request needs `Authorization: Bearer <CRON_SECRET>`, including local
ones. Local runs default to dry-run: no provider call, no database writes, and a
per-subscriber report without email addresses. Live email is never sent from a
local machine except to `TEST_NEWSLETTER_EMAIL`, which also requires
`NEWSLETTER_DELIVERY_MODE=live`. Only Vercel production
(`VERCEL=1`, `VERCEL_ENV=production` and `NODE_ENV=production`, which a production
build sets) is live by default. Vercel production values without a production build
refuse to send rather than dry-run. Never set `VERCEL_ENV` in local env files.

`NEWSLETTER_DELIVERY_MODE=capture` is for local end-to-end tests. It sends the
same provider request as live mode to `${RESEND_API_BASE_URL}/emails` (a local
capture server) and performs the normal database writes. `RESEND_API_KEY` must
be set, and a placeholder value is enough. Capture is loopback-only: both
`RESEND_API_BASE_URL` (`http` or `https`) and `NEXT_PUBLIC_SUPABASE_URL` must
use `localhost`, `127.0.0.1` or `[::1]`, so it needs a local Supabase. It is
always refused when `VERCEL_ENV=production`. `NEXT_PUBLIC_SUPABASE_URL` is fixed
at build time, so build the app against the local Supabase too.

Each provider request times out after 15 seconds. A rate limit (429) is retried
once with the same idempotency key. After an unclear response (timeout, network
error or 5xx), the send is recorded as delivered but unconfirmed, and retried
once with the same key and body before the run ends. Three unclear responses in
a row stop the run from claiming more subscribers. The guarantee: at most one
email per subscriber per New York day, and no repeat within the subscriber's
cadence after an unclear provider response. A provider outage can delay or skip
a reader's email but never duplicates it.

A run first checks its configuration (`APP_BASE_URL` must be an absolute
http(s) URL, in every mode), then processes subscribers least recently sent
first. It has a 240-second time budget (`maxDuration` is 300): no subscriber is
claimed with less than 60 seconds of it left. The summary's `remaining` counts those not started, and
the run returns 500 when it is above zero. They are not re-run the same day.

**Owner check:** confirm in the Resend dashboard that your plan's daily, monthly
and per-second limits cover your subscriber count.

New York Times articles are labeled "Subscription required" in both newsletter
email formats.

Deliverability checklist:

- configure SPF, DKIM, and DMARC on the sending domain
- keep `List-Unsubscribe` and `List-Unsubscribe-Post` enabled
- keep the hidden preheader text in place for inbox previews
- verify the unsubscribe link works in both browser and one-click mail client flows
- set `NEWSLETTER_MAILING_ADDRESS` in production so the footer includes your mailing address

## Supabase Overview

Supabase handles:

- authentication
- saved articles
- user preferences
- alert keywords
- newsletter subscriptions
- send logs
- click and open analytics

Keep user-scoped queries scoped by `user_id` or the authenticated user session.

## Deployment Notes

- Deploy on Vercel
- Add all required production environment variables before going live
- Configure `CRON_SECRET` for scheduled newsletter sends
- Verify your Resend sender/domain setup before relying on production email delivery
- Review legal pages and privacy copy before marketing the site

## Monitoring and Health Checks

### Sentry

Sentry (`@sentry/nextjs` 10.78) is configured through the official Next.js SDK pattern using:

- `instrumentation.ts`
- `instrumentation-client.ts`
- `sentry.server.config.ts`
- `sentry.edge.config.ts`
- `next.config.ts` (the `/monitoring` tunnel route)
- `lib/sentry.ts`, the privacy allowlist registered in all three runtimes

Cron monitoring is an explicit check-in in `app/api/send-newsletter/route.ts`, not
automatic Vercel monitors.

Required env vars for a real Sentry project:

- `NEXT_PUBLIC_SENTRY_DSN`

Optional build-time source map upload vars:

- `SENTRY_AUTH_TOKEN`
- `SENTRY_ORG`
- `SENTRY_PROJECT`

Source map upload stays optional and only runs in builds on Vercel with the auth token
configured. Local and CI builds never upload, even if `.env.sentry-build-plugin` holds a token.

Local builds skip the Sentry build plugin, so `next.config.ts` loads faster; Vercel builds use it.
The Sentry build plugin loads when `VERCEL=1`, `SENTRY_AUTH_TOKEN` or `NEXT_PUBLIC_SENTRY_DSN`
is set (`shouldUseSentryBuildPlugin` in `next.config.ts`). Error reporting and Crons check-ins
are enabled only by `NEXT_PUBLIC_SENTRY_DSN`, which is the variable the app reads. `SENTRY_DSN`
is not used and does nothing.

Errors group by exception type and code location. Reports carry stack frames with
app-relative paths, never messages, request data or user details.

### Newsletter Crons monitor

With Sentry enabled, each newsletter run checks in to the Sentry Crons monitor
`newsletter-send` (`0 13 * * *` UTC, matching `vercel.json`): in progress, then
ok or error. A missed or failed run raises an alert. The first check-in creates
the monitor; set up alert notifications in Sentry.

### UptimeRobot

Use these public endpoints for uptime checks:

- `/api/health`
- `/api/health/newsletter`

`/api/health` is the best default monitor target because it is fast, public, and does not touch private user data.
It reports liveness only: it stays 200 while Supabase is down.

Point the external uptime monitor's dependency check at `/api/health/newsletter`.
It reports `appBaseUrlConfigured`, `resendConfigured`,
`testGateActive` (`TEST_NEWSLETTER_EMAIL` is set), `deliveryMode` and
`lastSuccessfulSendAt`. It returns 503 with `ok: false` when the database cannot
be read, and exposes no addresses or ids.

## Testing Checklist

Before deploying, run:

```bash
npm run lint
npx tsc --noEmit
npm test
npm run build
```

Suggested manual checks:

- public homepage loads and articles render
- authenticated dashboard loads saved articles, alerts, and newsletter settings
- newsletter settings can be updated
- unsubscribe flow works
- email analytics page loads for authenticated users

## Safety Notes

- Never commit real secrets
- Keep service-role keys server-side only
- Keep user data access scoped correctly
- Treat `article.link` as canonical identity
- Test before deploying changes that touch feeds, newsletters, or auth

## Account Hygiene Roadmap

The account settings page does not offer self-service data export or account deletion.
Both are handled manually: send a request to `latest@kicker.news`.

## Local performance diagnostics

For shared Upstash databases, read [Redis keyspaces](docs/REDIS_KEYSPACES.md).
Local Redis use requires server-only `REDIS_KEYSPACE=dev`. Vercel Preview gets a
separate prefix; production retains legacy keys pending an approved rollover.
Logical key separation does not isolate credentials or free-tier resource usage.

See [the performance review](docs/PERFORMANCE_REVIEW.md) for measured improvements,
remaining authentication checks and local testing instructions. With the local
server running and AI disabled, `node scripts/profile-local.mjs after` measures
Chrome rendering, checks pagination/filtering and mocks a failed login. It does
not submit credentials or call the AI provider. Raw reports are ignored under
`.next/performance/`.

For final AI review evidence, costs, blockers and the disabled-first deployment
sequence, see [AI pre-deployment review](docs/AI_PREDEPLOY_REVIEW.md).

Ask Kicker AI lets signed-in readers ask cited questions about recent coverage. It is
enabled exactly when the AI Briefing is (`AI_BRIEFING_ENABLED`, plus
`AI_BRIEFING_PRODUCTION_VERIFIED` in production) and needs no variables of its own. It
reuses the Anthropic key, `AI_BRIEFING_MODEL` (must be `claude-haiku-5-5`) and Upstash,
with its own separate Redis keys, quotas, budgets and private cache.
Mocked browser check: `node scripts/validate-ask-kicker-ui.mjs`.
Zero-cost evaluation: `node --experimental-strip-types scripts/eval-ask-kicker.mjs`; the
paid procedure and its approval checkpoints are in [ASK_KICKER_EVAL.md](docs/ASK_KICKER_EVAL.md).
See [Ask UI, verification and remaining production steps](docs/ASK_KICKER_AI.md#stage-d-dashboard-interface-disabled-by-default).
