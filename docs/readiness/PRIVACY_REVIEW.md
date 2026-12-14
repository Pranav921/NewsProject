# Privacy page review: proposed corrections (2026-12-13)

`app/privacy/page.tsx` is the owner's legal statement, so nothing below has been applied. Each
item compares the page with what the code does today and proposes replacement text. Retention
periods are not invented: where a period is needed, the item says **OWNER DECISION**.

Line numbers refer to `app/privacy/page.tsx` at commit `3baaf70`.

## Corrections

| # | Section (lines) | What the page says | What the code does | Proposed text |
|---|---|---|---|---|
| 1 | Account data (20–22) | Email address and account details | Supabase Auth stores the email and a hashed password. Saved stories, alert keywords, preferences and newsletter settings are stored per account. Personalized newsletters rank stories using preferences, keywords and newsletter clicks. | "…and your password, which Supabase stores in hashed form. If you choose a personalized newsletter, we use your preferences, alert keywords and newsletter clicks to rank stories." |
| 2 | Newsletter open and click tracking (29–35) | Mentions IP address and user agent only | `lib/newsletter-tracking.ts` stores, per open or click, the time, email address, send-log and subscription ids, IP address and user agent. Clicks also store the article link, title and source. Nothing uses them to "improve delivery". Clicks feed personalization and the reader's own analytics. | "When an email is opened or a link in it is clicked, we record the time, your email address, which email it was, which story you clicked, and the request's IP address and user agent. We use this to show you your own newsletter analytics and, if you choose a personalized newsletter, to rank stories by your clicks." |
| 3 | Service providers (37–40) | Lists providers without detail | Upstash rate limiting keys on the IP address for about a minute; AI answer caching only when AI is on. Sentry receives the error type and cleaned code location only (`lib/sentry.ts` removes messages, URLs, request data and user details). Story images load directly from publishers. | "Upstash (rate limiting, which uses your IP address for about a minute; AI answer caching when AI features are on)." "Sentry (error monitoring: the error type and code location only; messages, page addresses, request contents and user details are removed first)." Add: "Story images load directly from publishers' servers, which receive your IP address." |
| 4 | AI features (not mentioned) | — | When the shared AI switch is on, Ask Kicker and AI Briefing send the reader's question and public story details to Anthropic. They never send an email address or account id (`lib/ai/ask-service.ts`). The switch is off by default. | **OWNER DECISION: is AI on in production?** If yes, add: "Anthropic (AI Briefing and Ask Kicker: your question and public story details, never your email or account ID)." |
| 5 | Cookies (not mentioned) | — | Only Supabase sign-in cookies are set (`lib/supabase/middleware.ts`, `lib/supabase/server.ts`). `sessionStorage` remembers which new stories were seen. | "We use only the cookies that keep you signed in. We do not use advertising or analytics cookies." |
| 6 | Analytics (meta description, line 7) | Mentions "analytics" | `lib/analytics.ts` can send events to Plausible, GA4 or PostHog, but the site loads no provider script, so nothing is sent today. | "The site loads no third-party analytics or advertising scripts." Change this if a provider is ever turned on (see `MARKETING_READINESS.md`, backlog item 2). |
| 7 | Unsubscribe (46–47) | Unsubscribe link | The email link, the confirmation page and Account settings all unsubscribe. The subscription row and address are kept, marked inactive. | "…or from Account settings. Unsubscribing stops emails; your address and send history stay until you ask us to delete them." |
| 8 | Deletion and export (47–52) | Manual, by email | Matches the code: manual through `latest@kicker.news`. Ticket 27 turns Account settings' "contact support" into a `mailto:` link. | No change needed once ticket 27 lands. |
| 9 | Retention (42–43) | "We keep it until you ask us to delete it" | True today: no database retention is enforced anywhere. Only Redis entries expire (rate-limit windows, the 300-second Ask cache, daily AI counters). | Keep the sentence until the owner sets periods. Then add one line per category below. |

## Retention decisions needed

- **OWNER DECISION:** retention period for open and click events (IP address, user agent).
- **OWNER DECISION:** retention period for send logs and the per-subscriber sent-article history.
  The newsletter only needs 8 days of history to avoid repeats.
- **OWNER DECISION:** retention period for unsubscribed subscriptions (row and address kept
  inactive).
- **OWNER DECISION:** retention settings in Vercel, Sentry and Resend (each provider's dashboard).

Enforcing a chosen period needs a scheduled cleanup job, which is a code and schedule change for a
later ticket.

## Also worth knowing

- Login events log the user id in Vercel function logs (`app/api/auth/login/route.ts`).
- Supabase Auth keeps its own session metadata. Confirm what your plan stores.
- In Sentry, turn on "Prevent storing IP addresses" (see `AUDIT_LEDGER.md`).
- `app/terms/page.tsx` makes no data claims; no change is needed.
