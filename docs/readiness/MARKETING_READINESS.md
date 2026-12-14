# Marketing readiness (read-only audit, 2026-12-13)

Scope: what stops a visitor from understanding Kicker News and becoming a newsletter subscriber,
and what must be in place before any marketing starts. No content was published, no accounts were
created and no one was contacted. Evidence comes from the code and from the UI screenshots
captured by the browser tests (fixture stories, not live news).

## Summary

The product works, but a first-time visitor is not told why to use it. The newsletter path is
long and loses the visitor's intent at email confirmation, and nothing is measured yet. Fix the
measurement and the confirmation email first. Without them, no campaign result can be read, and
confirmations may never arrive.

## Findings

### 1. Homepage value proposition

- There is no visible headline or subhead. The only `h1` is visually hidden
  (`components/PublicNewsView.tsx`), and the tagline renders only at 1536 px and wider
  (`components/AppShell.tsx`).
- The differentiators appear only on `/about`: chronological, no algorithm, deduplicated,
  official publisher feeds, no repeated stories in email.
- Trust signals already present: the source and Eastern-time timestamp on every card,
  "Subscription required" badges, and the story and source counts.
- Missing: "free, no account needed to read", a visible list of sources, and "updated N minutes
  ago".

### 2. Newsletter discovery and signup

- A signed-out visitor has two entry points: the header "Newsletter" button and the footer link.
  There is no prompt in the feed, after a save attempt or after signup.
- Path to a subscriber: `/newsletter`, then "Create a free account" (which leaves the page), then
  email and password, then the confirmation email. The link lands on `/?auth=confirmed`, not on
  `/newsletter`, so the visitor must find Newsletter again and click Join. That is about seven
  actions and an inbox round trip. `app/auth/confirm/page.tsx` and `app/auth/confirm/verify/route.ts`
  carry a `next` destination through the confirm form (checked by `safeNextPath`), but signup does not pass one (`app/api/auth/signup/route.ts` sets `emailRedirectTo: authConfirmUrl()` without one).
- The `/newsletter` copy reads like product notes. It gives no send time (the cron runs daily at
  13:00 UTC), no sample issue and no social proof.
- On phones the benefits panel is hidden and the header has no "Create account". The sign-in
  prompt makes sign-in the primary button. The 8-character password rule appears only after a
  failed attempt.
- Delivery risk: confirmation emails depend on Supabase custom SMTP, which is not yet configured.
  See `PRODUCTION_READINESS.md`.

### 3. SEO metadata and structured data

- The homepage title is good. Subpage titles repeat the brand ("About Kicker News | Kicker News")
  because of the title template in `app/layout.tsx`.
- Canonical URLs come from `APP_BASE_URL`. Without it they fall back to `https://kicker.news`, so
  production must keep it set to `https://www.kicker.news`.
- The sitemap lists 7 static pages, all stamped with the current time on every request.
  `robots.txt` blocks `/account`, `/email-analytics` and `/api`. `/unsubscribe/success` has no
  metadata and is not marked `noindex`.
- JSON-LD has Organization (no `sameAs`), WebSite and an ItemList of external article links.
  - Do not add a SearchAction: search has no URL parameter, and Google has retired the sitelinks
    search box.
  - NewsMediaOrganization would overclaim for an aggregator; that is the owner's call.
- The indexable surface is very small: one feed page plus six standard pages.

### 4. Social sharing previews

- `public/og-image.png` and `public/twitter-image.png` are identical, 1200×630, 62 KB and
  about 45% empty navy. There are no per-page images.
- `buildPageMetadata` (`lib/seo.ts`) replaces the layout's Open Graph block without image width
  and height. There is no `twitter:site`.
- The share button sends the publisher's URL and headline only. Shares never mention or link to
  Kicker News.

### 5. Analytics and conversion tracking

- Nothing is measured today. `lib/analytics.ts` supports Plausible, GA4 and PostHog through
  `NEXT_PUBLIC_*` variables, but no provider script is ever loaded.
- Events already defined: page views, article clicks, share opens and channels, saves, source
  filter, newsletter click/submit/success, and sign-in and sign-up attempts and successes.
- Gaps:
  - signed-out "Sign in to save" clicks, sign-in panel opens and email confirmation are not
    tracked;
  - there are no server-side subscribe or unsubscribe events;
  - `account_signup_success` also fires for addresses that already have an account;
  - newsletter click and submit double-count.
- UTM parameters are not stored, and the confirmation email starts a new session.
- Privacy: GA4 or PostHog would need a consent banner for EU and UK visitors. Plausible sets no
  cookies. The privacy page names no analytics provider.

### 6. Friction preventing visitors from becoming subscribers

- An account, a password and email confirmation are all required to get an email.
- The value is unclear above the fold, and there is no sample issue or social proof.
- Newsletters have no "Forwarded this? Subscribe" link, and their kicker.news links carry no
  UTM parameters.
- Phone performance: see `PERFORMANCE.md`.

## Backlog (ordered by impact over effort)

| # | Item | Change | Impact | Effort | Needs |
|---|---|---|---|---|---|
| 1 | Prove confirmation emails arrive | Custom SMTP, a cross-device confirmation template, a real-inbox test from a phone | High | Small | Owner (SMTP sender) |
| 2 | Turn on one analytics provider | Plausible with manual page views (no cookies, no consent banner), and name it on the privacy page | High | Small | Owner (paid tool, privacy wording) |
| 3 | Complete the funnel events | Track sign-in panel opens (with trigger), signed-out save attempts, email confirmed, and server-side subscribe and unsubscribe. Rename signup "success" to "submitted"; drop the duplicate newsletter click | High | Small | Engineering |
| 4 | Keep newsletter intent through signup | Pass `next=/newsletter` through the auth panel and the confirmation link; optional "Send me the Daily email" checkbox at signup | High | Small–medium | Engineering, plus consent wording |
| 5 | Signed-out value strip | Headline, subhead, trust chips (named sources, freshness, free, no algorithm) and a "Get the Daily email" button | High | Small | Owner (brand copy) |
| 6 | Signup form and button hierarchy | "Create account" in the phone header; sign-up as the primary action in the save prompt; "8+ characters" hint shown up front; show-password toggle | Medium | Small | Engineering |
| 7 | Rewrite `/newsletter` | Benefit-led copy, send time, a sample issue, a sensible default order | High | Medium | Owner (copy) |
| 8 | Email growth loop | "Forwarded this? Get it free" link and UTM parameters on kicker.news links in emails | Medium | Small | Engineering |
| 9 | Credit Kicker in shares | Add "via Kicker News" (and X's `via=`); later a kicker.news share URL | Medium | Small (large for the URL) | Owner (social handle; legal for a hosted page) |
| 10 | SEO hygiene | Fix duplicate titles, add image width/height/alt, `noindex` private pages, stable sitemap dates, `sameAs` | Medium | Small | Engineering (`sameAs` needs the owner's profiles) |
| 11 | Better share images | Redesign the default card and add one for `/newsletter` | Medium | Small | Owner (brand) |
| 12 | First-touch attribution | Store the UTM and referrer first-party and save them with the account | Medium | Medium | Engineering, plus privacy disclosure |
| 13 | Indexable landing pages | Category pages with original intros and/or a public newsletter archive | Medium | Large | Owner (scope; legal on reusing headlines) |
| 14 | Unsubscribe win-back | Offer "switch to Weekly"; replace "Back to dashboard" | Low | Small | Engineering |

Item 4's confirmation-link change and items 3, 6, 8, 10 and 14 are engineering-only and could be
one batched ticket once the owner wants marketing work to begin.
