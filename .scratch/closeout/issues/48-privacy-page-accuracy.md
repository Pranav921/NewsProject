# 48: The privacy page describes exactly what the app collects, stores, tracks and shares

**What to build:** Make `/privacy` (`app/privacy/page.tsx`) an accurate, plain-language description of the data the code actually handles, after ticket 47. Anything the code cannot support, such as retention periods, legal bases or a business commitment, stays off the page and goes onto a list of decisions for the owner.

Gaps already visible from the code:
- The AI features call Anthropic (`lib/ai/provider.ts`), which the page does not name.
- The rate limiter processes IP addresses in Upstash (`lib/ratelimit.ts`, keyed by scope and IP).
- The site sets sign-in cookies (`sb-…-auth-token`).
- Alert keywords are kept in the browser's `localStorage` (`components/NewsFeed.tsx`) as well as on the account.
- The page talks about "analytics", but `lib/analytics.ts` sends events only to Plausible, GA or PostHog scripts, and nothing loads those scripts.

**Blocked by:** 47

**Status:** ready-for-agent

**Risk:** low

**Size:** medium

**Milestone:** no

**Before and after:** no

## Acceptance criteria

- [ ] [critical] Every statement on `/privacy` is supported by the code as it stands after ticket 47. The builder traces each kind of data to the code that handles it. The page covers:
  - **Account data:** email, password handled by Supabase Auth, saved stories, alert keywords, preferences; for each, whether it lives in the database or the browser.
  - **Newsletter data:** subscription, preferences, send and article history, unsubscribe status.
  - **Email open and click events:** with the IP address and user agent, if the code stores them.
  - **What the AI features send to Anthropic:** and whether the app stores any of it.
  - **IP addresses** processed for rate limiting.
  - **Cookies:** what the sign-in cookies are for.
  - **Error reports sent to Sentry:** what they include, as configured in `lib/sentry.ts`.
  - **Hosting:** by Vercel.
- [ ] The page names every outside company the code sends personal data to, and no company it does not. It says plainly that no advertising cookies or third-party analytics scripts are loaded today. If any of that is not true of the code, the page says what is.
- [ ] [critical] The page invents nothing. It states no retention period, legal basis, response time, certification or other commitment the code or existing docs do not support. The existing sentences about deletion on request and the `latest@kicker.news` contact stay. Their wording may be tightened, but they must remain true.
- [ ] A new `docs/readiness/PRIVACY_DECISIONS.md` lists, for the owner, each privacy decision the page cannot make. Each item says what to decide and where the answer would go on the page. At least these:
  - retention periods;
  - who the data controller is, and a postal or legal contact;
  - legal bases and regional rights wording (for example GDPR or CCPA);
  - whether to keep IP address and user agent on email events;
  - a self-service account deletion;
  - consent wording if an analytics provider is added later;
  - a minimum age;
  - an effective date.
- [ ] The page keeps the site's existing page shell and styles, and reads as short sections in plain language. Its metadata description matches the new content.
- [ ] A unit or browser test checks that the page names each outside company the code uses (Supabase, Resend, Vercel, Upstash, Sentry, Anthropic), and that it mentions no third-party analytics provider.
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes

## Must not change

- Any code behaviour. This ticket changes the privacy page, its test and the new decisions document only.
- The contact address `latest@kicker.news`.

## Decisions

- The owner's brief (2026-12-14): "Do not invent retention periods, legal commitments or business policies. Clearly identify any decisions requiring my input."
- Present tense, describing what the service does today. Nothing about planned features.

## Constraints

- No new dependencies.

## Browser journeys

- e2e/smoke.spec.ts

## Relevant files

- app/privacy/page.tsx
- lib/analytics.ts
- lib/ai/provider.ts
- lib/ratelimit.ts
- lib/sentry.ts
- lib/newsletter-tracking.ts
- app/api/newsletter/open/route.ts
- app/api/newsletter/click/route.ts
- components/NewsFeed.tsx
- docs/readiness/PRIVACY_DECISIONS.md
