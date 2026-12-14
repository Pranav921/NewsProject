# Kicker News: launch marketing plan (draft, nothing published)

Prepared 2026-12-14 from a read-only look at the repository (branch `readiness/product-hardening`). Nothing was posted, sent or signed up for. Product claims name the file they come from.

**Wait before promoting.** The hardened branch is not deployed, and sign-up confirmation emails need Supabase custom SMTP, which is not configured (`docs/readiness/PRODUCTION_READINESS.md`, risks). The newsletter requires a confirmed account, so a lost confirmation is a lost subscriber. Start after the rollout is finished: `docs/readiness/ROLLOUT_WALKTHROUGH.md` steps 3, 4 and 12–14, including the real-inbox sign-up and newsletter test.

## 1. Value proposition

**Kicker News puts today's U.S. and world headlines from 14 well-known publishers in one clean, newest-first feed you can read free without an account, plus an optional Daily or Weekly email that never resends a story.**

- **Named, official sources.** 26 RSS/Atom feeds from BBC News, The New York Times, NPR, The Guardian, CBS News, NBC News, Al Jazeera, Sky News, Ars Technica, TechCrunch, NASA, ScienceDaily, PBS NewsHour and Deutsche Welle (`lib/feeds.ts`). Duplicate links are removed and the feed is sorted newest first (`lib/rss.ts`). Cards show the publisher and time; New York Times stories are labeled "Subscription required".
- **An email that respects the inbox.** Daily or Weekly, up to 40 stories. The same story from several outlets is merged into one, preferring a version without a paywall; stories already sent are not repeated; optional "Group by category"; unsubscribe link in every email (README, `app/newsletter/page.tsx`).
- **Tools when you want them.** A free account adds saved stories, keyword alerts ("Alert match"), and filters by 10 categories, source, U.S./international coverage, time and search (`lib/news-categories.ts`, `components/NewsFeed.tsx`).

Do not promote the AI Briefing or Ask Kicker AI: both are off by default (README).

## 2. Target audiences

| Segment | Why Kicker fits | Where they gather |
|---|---|---|
| Busy readers who want one calm daily scan | One feed, one email, no repeats, no sign-in to read | LinkedIn, newsletter-recommendation threads |
| Tech and science followers | Ars Technica, TechCrunch, NASA, ScienceDaily, BBC and Guardian tech/science feeds | Hacker News, tech circles on Mastodon and Bluesky |
| "No algorithm" and RSS fans | Public feed is newest first from official feeds, with no ranking | r/rss, the fediverse, Hacker News |
| Readers who want U.S. and world news side by side | Coverage filter; BBC, Al Jazeera, Sky, DW next to NPR, PBS, CBS, NBC | Students, educators, world-affairs groups (which ones the owner can reach is unknown) |

## 3. Organic channels, ranked for a one-person launch

1. **Newsletter-led growth** (low effort, highest payoff). The email brings readers back. First fix the path (`docs/readiness/MARKETING_READINESS.md` backlog 4, 7, 8): keep newsletter intent through sign-up, add "Forwarded this? Get it free" and UTM tags to email links, and show a sample issue and the send time on `/newsletter` (cron at 13:00 UTC, 8 a.m. New York in winter). Engineering builds it; the owner writes the copy.
2. **Communities** (low effort, spiky payoff). Show HN suits Kicker: HN prefers things people can try without signing up, and the public feed needs no account. Indie Hackers and r/SideProject accept project posts. **Caution:** most subreddits ban or limit self-promotion; read each one's rules. Post as yourself, say you built it, answer comments, post once per community, and never ask friends to upvote (HN and Product Hunt penalize vote rings).
3. **Social posting** (medium effort, slow payoff). Pick one or two platforms. Shares from the site currently credit only the publisher (`components/ShareArticleButton.tsx`); backlog item 9 adds "via Kicker News". No Kicker social profile exists in the code.
4. **SEO** (cheap hygiene, slow payoff). In place: a 7-page sitemap, `robots.txt` blocking private paths, canonical URLs, Open Graph and Twitter cards, and Organization, WebSite and ItemList structured data (`lib/seo.ts`, `app/page.tsx`). Missing: subpage titles repeat the brand, sitemap dates change on every request, no image sizes in page metadata, `/unsubscribe/success` not `noindex`, no `sameAs`. The real limit: about 7 indexable pages, with headlines that also live on publisher sites. Category pages or a newsletter archive would help but are large jobs and need a legal check on reusing headlines.
5. **Partnerships with sources** (high effort, low odds). Big publishers rarely partner with small aggregators. Check each publisher's RSS terms first; later, swap mentions with small independent newsletters. Never imply a publisher endorses Kicker.

## 4. Content ideas

| # | Idea | Channel | Effort |
|---|---|---|---|
| 1 | Launch post: what Kicker is and why you built it | Show HN, Indie Hackers | S |
| 2 | "How Kicker picks stories" explainer | Social; link from `/about` | S |
| 3 | Sample newsletter issue (a real past issue) | `/newsletter`, social | M (page change) |
| 4 | "The 14 sources we read", one line on each | Social | S |
| 5 | "Why four feeds disappeared": CNN, USA Today and Reuters retired their RSS (`docs/RSS_FEED_HEALTH.md`) | HN, developer communities | M |
| 6 | 20-second screen recording of the category, source and coverage filters | Social | S |
| 7 | Tip: "Group by category" in your newsletter settings | Social, email footer | S |
| 8 | Weekly science and space roundup of NASA and ScienceDaily headlines, linked to the publishers | Social | S, recurring |
| 9 | Ask current subscribers to forward the email | Newsletter | S (owner sends) |

### DRAFT – NOT PUBLISHED: Show HN post

> **Show HN: Kicker News – U.S. and world headlines from 14 publishers, newest first**
>
> [Owner: one or two sentences on your real reason for building it.]
>
> Kicker News reads 26 official RSS and Atom feeds (BBC, The New York Times, NPR, The Guardian, NASA, Ars Technica and others), removes duplicate links and shows everything newest first. You don't need an account to read. Each story shows its publisher and links straight to the original.
>
> A free account adds saved stories, keyword alerts and a Daily or Weekly email that merges the same story across outlets and doesn't resend stories you already got.
>
> Built with Next.js, Supabase, Resend and Vercel. I'd like to hear which sources you'd add. [link]

### DRAFT – NOT PUBLISHED: "How Kicker picks stories"

> Nobody at Kicker News picks stories by hand, and the site doesn't rank them. We read 26 official feeds from 14 publishers, drop duplicate links and show everything newest first. Topics come from the publisher's own feed or labels, never guessed from the headline. New York Times stories are marked "Subscription required".
>
> The email works a little differently. When several outlets cover the same story, you get one copy, a version without a paywall when there is one. Nothing you've already received is sent again. Personalization starts only after enough of your own clicks, and it stays cautious.

### DRAFT – NOT PUBLISHED: social post

> Today's news from BBC, NPR, The Guardian, NASA and 10 more publishers, in one feed. Newest first, and no sign-in needed to read. [link with UTM tags]

## 5. Conversion funnel with existing analytics

**Correction to the brief:** `/email-analytics` shows only the signed-in reader's own newsletters (`app/api/email-analytics/route.ts` filters by that user's id and email); it is not a site-wide dashboard. Site-wide totals come from read-only queries in the Supabase dashboard on the tables below. Confirmed: no analytics script loads anywhere, so `trackEvent` only fires a browser event that nothing stores.

| Stage | Measurable today (first-party) | Events once a provider is on | Known gaps |
|---|---|---|---|
| First visit | Nothing reliable | `page_view` (every page except `/auth/confirm`) | UTM and referrer not stored |
| Engaged reader | Nothing | `article_original_click`, `article_share_open`, `article_share_channel_click` (x, facebook, copy, native), `source_filter_change` | Category, time and search filters not tracked |
| Account | Supabase Auth users (sign-up date, email confirmed) | `account_signup_attempt`, `account_signup_success`, `account_login_attempt`, `account_login_success`, `saved_article_click` | Signup "success" also fires for existing addresses (per the audit); confirmation not tracked |
| Newsletter subscriber | `newsletter_subscriptions` (`created_at`, `is_active`, `frequency`); Vercel logs `[newsletter][subscribe]` | `newsletter_signup_click`, `newsletter_signup_submit`, `newsletter_signup_success` | Click and submit double-count |
| Retained reader | `email_send_logs` (sent, skipped, failed), `email_open_events`, `email_click_events`; unsubscribes are `is_active = false` | None needed | Mail privacy features inflate opens; link scanners inflate clicks (personalization ignores them, the counts don't) |

`in_feed_sponsor_click` also exists, but the sponsor card is never rendered.

**Owner decision to turn on a provider:**
- Choose one. Plausible sets no cookies (no consent banner, paid). GA4 and PostHog use cookies and need a consent banner for EU and UK visitors. Which rules apply depends on the owner's location and audience, both unknown.
- Setting the `NEXT_PUBLIC_*` variable alone does nothing; engineering must load the script (Plausible in manual page-view mode, since `trackPageView` already sends page views).
- Update `app/privacy/page.tsx`: since ticket 48 it says plainly that no third-party analytics scripts are loaded. Adding a provider means changing that section and deciding item 6 (consent wording) in `docs/readiness/PRIVACY_DECISIONS.md` first.

## 6. Proposal: a separate AI marketing agent

- **Location:** a private folder or repository outside the product repo, with its own API key and cap, never the product's `ANTHROPIC_API_KEY`.
- **Inputs:** the day's headlines from the public site or the public feeds in `lib/feeds.ts`, read once a day; the day's newsletter from an owner-controlled inbox; weekly aggregate numbers the owner exports. No subscriber addresses, no database keys.
- **Outputs:** a daily drafts file of 3–5 posts (headline, publisher, publisher link, channel) and a weekly report on the section 7 metrics.
- **Human approval:** the agent holds no social or email credentials. The owner checks facts and attribution, edits and posts by hand.
- **Guardrails:** no auto-posting. No impersonation: never write as a publisher, journalist or reader, no invented testimonials, and disclose ownership in communities. Name and link the publisher on every headline; quote no more than the headline. No paid API calls without owner approval; a hard monthly cap in the provider console, one run a day, per-run draft and token limits, a cost log and a stop switch.
- **Owner setup:** the folder, a provider account and cap (none in phase 0), a one-page voice and rules sheet, owner-created social accounts, about 15 minutes a day for review.
- **Phases:** 0. Manual and free: paste headlines into a chat with a saved prompt, for two weeks. 1. A script run by hand, under the cap. 2. Scheduled daily drafts plus the weekly report, still posted by hand. 3. Optional: approved drafts go into a scheduling tool, one approval per post.

## 7. Success metrics for the first 30 days

| Metric | How it is measured today |
|---|---|
| Unique visitors, by referrer and UTM | Needs a provider (`page_view`) |
| Visitor-to-account rate | Needs a provider for visitors; accounts from Supabase Auth |
| New confirmed accounts | Supabase Auth |
| New active subscriptions, Daily vs Weekly | `newsletter_subscriptions` |
| Unsubscribes | `is_active = false` with `updated_at` (approximate) |
| Send health | `email_send_logs`; `/api/health/newsletter` (`lastSuccessfulSendAt`) |
| Open and click rates | Open and click events per send (rough indicator only) |
| Outbound article clicks and shares | Needs a provider (`article_original_click`, `article_share_channel_click`) |
| Community post results | Owner's own notes |

Traffic, account and subscriber counts are unknown here, so no baselines are given. Record week 1 as the baseline, then pick two or three metrics and set a week-4 target as an improvement on week 1. Trust confirmed accounts and active subscriptions more than opens.

## 8. Decisions the owner needs to make

- Launch date: after the rollout walkthrough's steps 3, 4 and 12–14 (custom SMTP, sign-in settings, the real-inbox tests).
- Analytics provider (or none) and its privacy wording; your location and legal entity, which decide consent and email rules.
- Which funnel fixes to fund first (backlog items 3, 4, 5, 7, 8, 9).
- The value-proposition sentence and homepage headline.
- One or two social platforms (you create the profiles; engineering then adds `sameAs`).
- Weekly time budget, and whether to email current subscribers.
- A publisher-terms review before reusing headlines in posts or landing pages.
- Whether to start the AI agent, with which provider and monthly cap.
