# Kicker News readiness audit: issue ledger

Started 2026-12-12 on branch `readiness/product-hardening`, created from `24df74d`, which is
the same commit as `origin/main`. Six independent read-only audits covered:

- functional correctness
- UI/UX and accessibility
- performance
- the newsletter
- security and privacy
- production operations

The lead verified the highest-impact claims directly. Each entry is labelled:

- **Confirmed:** traced in code, measured, or reproduced.
- **Hypothesis:** needs runtime, dashboard or credential access to prove.
- **Suggestion:** subjective.

Severity uses this scale: S1 critical, S2 high, S3 medium, S4 low.

Status values:

- **open**
- **planned (ticket NN)**
- **fixed (commit)**
- **owner**: needs the owner's dashboard, credentials or decision
- **deferred**

Detailed audit notes and file:line evidence come from the audit reports. The key references
are kept in each entry.

## Status on 2026-12-13

Every planned ticket (01–25) is done and committed locally; nothing is pushed. Items marked
**fixed** were closed by the ticket named. Still open: KN-18 (the schema dump), KN-19 and KN-57's
branch protection (D6), KN-36 (D7), KN-46 (production migration state), KN-47 and KN-54 (owner
decisions), KN-58 (deferred), the 500 KB page-weight target (PERFORMANCE.md) and the owner
retention decision in KN-37. Overnight decisions are in `AUTONOMOUS_DECISIONS.md`.

## Directly verified by the lead

| Check | Result |
|---|---|
| Local `.env.local` vs production Supabase project | **Same project.** The public Supabase URL compiled into the local build matches the production client bundle. `.env.local` itself was not read. |
| Production hydration in a US time zone | **React error #418** (hydration text mismatch) on `https://www.kicker.news/` with the browser time zone set to America/New_York. There are 0 errors with a UTC browser time zone. |
| Current branch upstream | The work branch tracked `origin/main`, so `git push` would have updated production. The last 4 commits reached `main` by direct push (`git reflog origin/main`). Work now happens on a local branch with no upstream. |
| Baseline checks | `npm test` 255/255 pass, `npm run lint` passes, `npx tsc --noEmit` passes, `npm run build` passes (107 s). |
| Production feeds | `/api/news` reports 771 articles, `failedFeeds: 0`. |

## S1–S2: fix before acquiring users

### KN-01 Local development can email production subscribers (S1, confirmed) — fixed (tickets 01–02, commits 0ab070e and da7d3ca)
- **Evidence:** `app/api/send-newsletter/route.ts:37-44` skips cron auth when `NODE_ENV === "development"`. `next dev` binds 0.0.0.0. `.env.local` targets the production Supabase project (verified above) and holds a Resend key (name present).
- **Reproduction:** run `npm run dev`, then `GET http://localhost:3000/api/send-newsletter`. This sends real email to every eligible production subscriber, with localhost links, and sets `last_sent_at` so they miss the real send. **Not executed.**
- **Acceptance:**
  - `CRON_SECRET` is required in every environment.
  - Non-production runs default to a dry-run that makes no provider call and no DB writes.
  - Captured delivery goes only to a loopback capture URL.
  - Live delivery outside production is limited to one test address.

### KN-02 Overlapping runs send duplicate emails; post-send DB failures resend (S2, confirmed) — fixed (ticket 03, commit f071763; same-day retry path closed by ticket 25, commit 80a8ec1)
- **Evidence:**
  - No claim or lock (`route.ts:56-67`).
  - `last_sent_at` is written only after Resend returns (`:257-264`).
  - The idempotency key is `crypto.randomUUID()` (`:221`).
  - Post-send write errors are only logged, and the run returns 200.
  - An in-memory reproduction showed two Resend POSTs for one subscriber.
- **Acceptance:** two concurrent invocations give exactly one provider call per subscriber. After a provider success followed by failed DB writes, a rerun does not resend. The run reports partial failure.

### KN-03 Unsubscribe token race mails an unsaved token (S3, confirmed) — fixed (ticket 03, commit f071763)
- **Evidence:** `ensureUnsubscribeToken` (`route.ts:629-645`) returns its own token even when the `.is(null)` guard prevented the write. Confirmed by in-memory reproduction.
- **Acceptance:** every mailed token equals the stored token, including under concurrency.

### KN-04 Sent-history guard fails open and is silently truncated (S2, confirmed; KN-REL-004) — fixed (ticket 03, commit f071763)
- **Evidence:** a lookup error returns an empty set (`route.ts:761-766`). The query is unbounded and unordered, so PostgREST max-rows (1,000 by default) truncates it after 2–3 large sends.
- **Acceptance:**
  - The lookup is bounded to the relevant window and paginated.
  - On error the subscriber is skipped with `sent-history-unavailable`.
  - Tests cover a DB error and more than 1,000 rows.

### KN-05 Advertised frequencies are not delivered (S2, confirmed) — fixed (tickets 09 and 15)
- **Evidence:**
  - The only schedule is a daily cron at 13:00 UTC (`vercel.json`).
  - Hourly, weekly and custom use rolling intervals against the previous run's start (`lib/newsletter.ts:141-145`).
  - The UI offers Hourly/Daily/Weekly/Custom (`NewsletterSignup.tsx:21-26`, `AccountSettings.tsx:57-65`).
- **Actual delivery:**

  | Frequency | Actually receives |
  |---|---|
  | Hourly | 1 per day |
  | Custom 1–23 h | 1 per day |
  | Weekly | every 7th day, slipping to the 8th when a run starts milliseconds earlier than the last |
  | Custom N ≥ 24 h | every ⌈N/24⌉ days, sometimes 1 day later |

### KN-06 Every email covers only the last 24 hours (S2, confirmed) — fixed (ticket 09)
- **Evidence:**
  - `getRecentNewsletterArticles` uses a fixed 24 h window (`lib/newsletter.ts:148-167`).
  - The subject says "from the last 24 hours" and the heading says "Your daily roundup" for every frequency.
  - Weekly readers get about 1/7 of their week.
  - A failed day is never recovered.
  - A manual send blocks that New York day's cron.
- Nothing in the code, tests or copy indicates this is intended.

### KN-07 Default "all missed" email is uncapped and exceeds Gmail's clip limit (S2, confirmed) — fixed (ticket 09)
- **Evidence:** `lib/personalization.ts:149-158`. Measured with the real renderer:

  | Articles | Standard | Compact |
  |---|---|---|
  | 50 | 71 KB | 46 KB |
  | 100 | 139 KB | 89 KB |
  | 760 | 1.05 MB | — |

- The postal address and open pixel sit at the end, so Gmail hides them once it clips the message (about 102 KB, an external fact).

### KN-08 Newsletter failures are invisible (S2, confirmed) — fixed (ticket 11)
- **Evidence:**
  - The run always returns 200 (`route.ts:314`) and logs to the console only.
  - `automaticVercelMonitors` is inert. It sits under webpack options and Next 16 builds with Turbopack, so KN-OBS-002 is confirmed.
  - `/api/health` and `/api/health/newsletter` always report ok.
  - When `TEST_NEWSLETTER_EMAIL` is set, everyone else is filtered out silently.

### KN-09 Serial, unbounded send loop (S2 at scale, confirmed; external limits unverified) — fixed (ticket 11)
- **Evidence:**
  - One subscriber at a time, with 5–6 sequential DB calls plus Resend.
  - No `maxDuration` and no Resend timeout.
  - Oldest-first ordering with no resume cursor.
  - The subscriber query is unpaginated (max-rows cap).
  - The click-history queries use one global `.limit(500)` across all subscribers (`route.ts:461-484`).
- **Impact:** a run cut short starves the same tail of subscribers every day.

### KN-10 Newsletter signup dead-ends for signed-out visitors; placeholder copy (S2, confirmed) — fixed (ticket 15)
- **Evidence:** `/newsletter` shows signed-out visitors a submittable form, and the API answers 401 "must be logged in" (`app/api/newsletter/subscribe/route.ts:33-38`). The page has no sign-up link. The email field is ignored. The success copy says "Newsletter sending can be added later."
- **Impact:** this is the main acquisition journey.

### KN-11 Saved stories unreachable below 1280 px (S2, confirmed) — fixed (ticket 17)
- **Evidence:** the only control has `hidden xl:flex` (`NewsFeed.tsx:1020-1067`). The Saved empty-state action leaves the shell tab stuck on "saved".

### KN-12 Lead story cannot be clicked at 640–1023 px (S2, confirmed in code) — fixed (ticket 08 retry, commit 6d275e1; hit-test in e2e/smoke.spec.ts)
- **Evidence:** the headline link is `sm:pointer-events-none` (`LeadStoryCard.tsx:135`), and "Read article" is `lg:` only (`:183`).

### KN-13 "N new updates" re-fetches every publisher on click; failures lose updates (S2, measured) — fixed (ticket 06)
- **Evidence:**
  - The poll already returns the full article objects; the client keeps only the links (`NewArticlesPrompt.tsx:67`).
  - Clicking requests `fresh=1&refresh=1`, which bypasses the feed cache and the CDN.
  - Click-to-visible time: 1,427 ms on desktop and 3,090 ms on mobile at 4× CPU, against a 200 ms target. Production's refresh request alone takes 0.55–0.77 s.
  - On failure, HANDLED is already written, so the updates are silently dropped, with an unhandled rejection and no feedback.

### KN-14 Filtering is slow, especially on phones (S2, measured) — fixed (ticket 07)
- **Measured, local production build, Event Timing interaction duration:**

  | Interaction | Desktop | Mobile at 4× CPU | Target |
  |---|---|---|---|
  | Search keystroke, median | 120 ms | 1,240 ms (p95 3,264 ms) | <100 ms |
  | Category change | 176 ms | 2,589 ms | <100 ms |

- **Causes:**
  - The search is undeferred.
  - Every render sorts the whole list to find the lead.
  - Each card creates 3 `Intl.DateTimeFormat` objects.
  - The mobile and desktop trees are both rendered (120 action groups).
  - Nothing is memoized.

### KN-15 Hydration mismatch for every non-UTC visitor (S2, confirmed in production) — fixed (ticket 07)
- **Evidence:** card dates are formatted without a `timeZone` during SSR (`lib/news-presentation.ts:51-76`). Production shows React #418 with a New York browser time zone. React then discards the server HTML and re-renders on the client.

### KN-16 Homepage waits for the slowest publisher after 90 s (S2, confirmed; measured cold 2.6 s locally) — fixed (ticket 08)
- **Evidence:**
  - The page is force-dynamic and awaits all 26 feeds, which have a 12 s timeout each (`app/page.tsx:22-48`).
  - The feed cache has no stale-while-revalidate.
  - Lead-image enhancement sits on the critical path.
  - Polls carry a unique `t=` and can never be served by the CDN.
  - Partial failures switch the response to `no-store`.

### KN-17 Framework and SDK versions have critical and high advisories (S2, confirmed) — fixed (ticket 05)
- **Evidence:** `npm audit --omit=dev` reports 2 critical, 9 high, 16 moderate and 1 low. The affected packages are next 16.2.0 (RSC DoS, cache poisoning, proxy bypass) and @sentry/nextjs 10.51.0 (tunnel bypass). Fixes are non-major: next ≥ 16.5.1, @sentry/nextjs > 10.75.1.

### KN-18 Database schema, RLS and constraints are not in the repo (S2, confirmed absent; policies are a hypothesis) — partly fixed: ticket 13 built the isolated local stack on a schema reconstructed from the code (decision A3); the owner's schema dump is still needed
- **Evidence:** only two `alter table` migrations exist.
- **Consequences:**
  - The database cannot be rebuilt.
  - An isolated test database cannot be built.
  - RLS can't be reviewed. This matters because subscription writes go through the user's anon client, so the email column may be user-writable (SEC-02), and tracking tables hold email, IP and user agent (SEC-03).

### KN-19 Releases bypass review (S2, confirmed) — owner (D6)
- The work branch tracked `origin/main`, the last 4 commits were pushed directly, and CI does not gate deploys.
- Which commit production runs is unverified.

## S3: fix before or soon after launch

| ID | Finding | Status | Plan |
|---|---|---|---|
| KN-20 | Click tracking is an open redirect. Legacy `/api/email-click` does no validation (`newsletter/click/route.ts:56,103`; `email-click/route.ts:11,34`). | confirmed | fixed: ticket 10 |
| KN-21 | Anyone can forge open/click events for any subscriber, polluting analytics and personalization. Email addresses appear in tracking URLs (`open/route.ts:26-46`, `click/route.ts:47-75`). | confirmed | fixed: ticket 10 |
| KN-22 | A GET or HEAD on the unsubscribe URL unsubscribes immediately, so link scanners can unsubscribe readers (`unsubscribe/route.ts:8-10,53-59`). | confirmed path; scanner behaviour external | fixed: ticket 10 |
| KN-23 | No security headers (CSP/frame-ancestors, nosniff, referrer). RSS `javascript:` links are blocked only by React. | confirmed | fixed: ticket 20 |
| KN-24 | Share button has no accessible name, a malformed menu role and loses focus. Lead share tray icons have 1.24:1 contrast and the tray clips at 768–1023 px. | confirmed | fixed: ticket 22 (name), ticket 17 (rest) |
| KN-25 | "Sign in to save" feedback renders off-screen. The auth panel opens without scrolling or focus. | confirmed in code | fixed: ticket 17 |
| KN-26 | The auth panel is not a form (Enter does nothing). Sign-up uses `current-password`. There is no password reset. There is no email-confirmation callback route, so the link likely lands on `/?code=` signed out. | confirmed; callback is a hypothesis | fixed: ticket 14 |
| KN-27 | Muted text `#a09890` is 2.84:1 on white. It is used for Save labels, metadata, the search placeholder and counts. | confirmed (computed) | fixed: ticket 19 |
| KN-28 | Newsletter and advertise forms: placeholder-only labels, weak focus, silent errors, 14 px inputs that trigger iOS zoom. | confirmed | fixed: ticket 15 |
| KN-29 | New-updates pill has no live region and no pending/error state. Focus drops to `<body>`. The header is not sticky. | confirmed | fixed: ticket 06 |
| KN-30 | Mobile touch targets are 28–34 px. | confirmed | fixed: ticket 19 |
| KN-31 | Errors show Next's developer page ("Application error: a client-side exception"). There is no branded 404. | confirmed | fixed: ticket 19 |
| KN-32 | The public homepage has no h1. Story titles are not headings. Header and footer sit inside `<main>`. `/account` has two h1s. | confirmed | fixed: ticket 19 |
| KN-33 | A preferred source is overwritten with "All Sources" during an outage or coverage change, and persisted by a mount-time upsert (`NewsFeed.tsx:753-757, 631-666`). | confirmed | fixed: ticket 17 |
| KN-34 | A recovered feed, or a different server instance, floods "N new updates" with old stories. | confirmed | fixed: ticket 06 |
| KN-35 | Resubscribe resets article mode and format, and fails for custom frequency (DELETE keeps `frequency=custom` and clears hours). | confirmed | fixed: ticket 15 |
| KN-36 | Advertise form discards inquiries ("can be wired next"). | confirmed | owner decision D7 (where inquiries go) |
| KN-37 | Privacy page omits IP/user-agent storage, processors and retention. Auth logs record email addresses. | confirmed | fixed: ticket 10 (copy and logs); owner retention decision |
| KN-38 | Login CSRF via a text/plain form. Newsletter state routes rely on SameSite only. | confirmed | fixed: ticket 20 |
| KN-39 | Sentry events are rebuilt into one stack-less fingerprint, so all errors collapse into one issue. `SENTRY_DSN` is documented but unused. | confirmed | fixed: ticket 12 |
| KN-40 | Config validation: a missing `APP_BASE_URL` aborts the run mid-loop after writing tokens. Unsubscribe and click return 500 without the service key. Upstash is documented as "optional" but login needs it. Several env vars are inert. | confirmed | fixed: tickets 11 (APP_BASE_URL) and 12 |
| KN-41 | When Supabase is slow, signed-in users wait 10–60 s, then see the logged-out view. Unsubscribe reports "invalid link" on DB errors. | confirmed | fixed: ticket 12 (unsubscribe wording in ticket 10) |
| KN-42 | Signed-in page loads run serially. Preferences are upserted on every mount. | confirmed | fixed: ticket 18 |
| KN-43 | Every poll re-renders the full feed even when nothing changed. | confirmed | fixed: ticket 07 |
| KN-44 | The HTML payload is 947 KB, because all ~770 articles are serialized. | measured | fixed: ticket 18 |
| KN-45 | The logo PNG is 696 KB, rendered at 32–36 px. The lead image is forced to `w=1600` and lazy-loaded above the fold. | confirmed | fixed: ticket 18 |
| KN-46 | Missing migration `20261030` would silently empty saved stories and subscriptions. | confirmed path; whether production is migrated is unknown | owner |
| KN-47 | Upstash is a hard dependency for login and signup. `.env.example` ships an uncommented `REDIS_KEYSPACE=dev`. | confirmed | docs fixed (ticket 12); owner decision open |

## S4: polish and hardening

| ID | Finding | Plan |
|---|---|---|
| KN-48 | Email analytics "Articles delivered" includes skipped and failed runs (`email-analytics/route.ts:250`). | fixed: ticket 09 |
| KN-49 | Saves use one global lock, so other taps are dropped silently. Save errors revert silently. The logout error is never rendered. Copy-link rejection is unhandled. | fixed: ticket 17 |
| KN-50 | The unsubscribe success heading contradicts the invalid/error status. Send-history times show UTC without saying so. | fixed: ticket 10 (heading); ticket 15 (send-history time zone) |
| KN-51 | Reduced motion is only partly honoured. The loading skeleton is mismatched. The Refresh button's visible label and accessible name differ. | fixed: ticket 19 |
| KN-52 | Anyone can force a full refetch of every feed with `/api/news?fresh=1`. | fixed: ticket 08 |
| KN-53 | Cron secret comparison is not constant-time. | fixed (ticket 01, commit 0ab070e) |
| KN-54 | Rate limiting is per IP only, with no per-email limit and no CAPTCHA. | owner decision |
| KN-55 | Defence in depth: `admin.ts` lacks `server-only`, raw PostgREST errors reach clients, saved-article writes have no length caps. | fixed: ticket 20 |
| KN-56 | The analytics page fetches its own API over HTTP with the user's cookies. Canonical/OG/metadataBase use different URL sources. | fixed: ticket 18 (direct call, one URL helper) |
| KN-57 | CI: Node is not pinned, there are no browser tests, and CI does not block deploys. | fixed: ticket 21 (CI scripts); owner: branch protection (D6) |
| KN-58 | Unused Supabase and AI code ships to anonymous visitors. Sentry tracing runs at 10%. | deferred |
| KN-59 | The "N stories · M sources" counter beside the filters is hidden at 768–1279 px, so tablet and small-laptop readers get no result count while filtering (found by ticket 04's evidence journey). | fixed: ticket 17 |

## Hypotheses needing the owner or live access

- RLS enabled on all 8 tables, and which columns `authenticated` can write (SEC-02/03).
- Supabase Auth settings:
  - Confirm-email is on.
  - Custom SMTP is configured. Supabase's default SMTP only sends to project team members, so real signups would get **no confirmation email**.
  - Site URL and redirect allowlist are set.
  - Password policy is set.
- Supabase API max-rows, backups/PITR, and whether migration `20261030` is applied.
- Vercel:
  - Which commit production runs.
  - Plan (Hobby: one cron per day, non-commercial use) and Fluid compute.
  - Function duration limit.
  - Cron timing jitter.
  - `VERCEL_ENV` exposed at runtime.
  - `REDIS_KEYSPACE` unset in production.
  - `TEST_NEWSLETTER_EMAIL` unset.
  - `CRON_SECRET` set.
- Resend: domain authentication (SPF/DKIM/DMARC), plan rate limit and daily quota, and whether bounce and complaint handling exists (no webhook is in the repo).
- Sentry: events actually arrive, alert rules exist, and IP storage is off.
- Link scanners prefetching unsubscribe links (KN-22).

## Verified sound (no action)

- Identity:
  - `getUser()` is used everywhere identity matters. `getSession()` is never used.
  - Subscription email always comes from the session.
- AI routes are fully inert when off: 503 before any work.
- Polling:
  - Overlapping polls are prevented.
  - Stale poll results cannot be applied.
  - Manual refresh keeps stories on failure.
- Content safety:
  - RSS text is rendered as text.
  - Image URLs are restricted to http(s).
  - Email HTML escapes every field.
- Newsletter logic:
  - The daily eligibility rule is DST-safe.
  - Personalization falls back to all_missed below 5 unique clicks.
- Unsubscribe and secrets:
  - The unsubscribe token carries 122 random bits.
  - List-Unsubscribe headers are present.
  - No secrets are committed.
  - Sentry `beforeSend` is registered in all runtimes.
- No image-driven layout shift: CLS measured 0 on desktop and mobile.

## Owner decisions

D1–D4 were answered on 2026-12-12 with the recommended option (see `.scratch/readiness/spec.md`). D5–D7 remain open.

| ID | Decision | Recommendation | Status |
|---|---|---|---|
| D1 | Browser test tooling for the end-to-end suite and UI evidence | Add `@playwright/test` and `@axe-core/playwright` as dev dependencies. Playwright browsers are already cached on this machine. | approved |
| D2 | Newsletter frequencies, article window and size cap (KN-05/06/07) | Offer Daily and Weekly only on the existing daily cron. Treat existing Hourly/Custom subscribers as Daily in code, with no database change. Cover the period since the last send, capped at 2 days (daily) or 7 days (weekly). Cap each email at 40 stories plus a "see all" link. | approved |
| D3 | Security upgrades (KN-17) | next 16.2.0 → 16.5.x (with matching eslint-config-next) and @sentry/nextjs → latest 10.x. Both are non-major. | approved |
| D4 | Isolated database for real end-to-end tests (KN-18) | Local Supabase in Docker, built from a schema-only dump of production that the owner runs (read-only). | approved; stack built on a reconstructed schema (A3); dump pending |
| D5 | Shared cross-instance news cache in the existing Upstash | Decide after measuring the in-process stale-while-revalidate cache and the CDN-cacheable polls (ticket 08). | open: ticket 08 measured, see PERFORMANCE.md |
| D6 | Release process | Owner action: protect `main` (PR plus green CI) and record the production deployment commit. | open (owner action) |
| D7 | Advertising inquiries (KN-36): the form discards submissions | Replace the form with a plain contact email address, or remove the page until inquiries have a destination. No new service. | open |
