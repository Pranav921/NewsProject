# 12: Actionable error reports and honest degraded states

**What to build:** Errors become diagnosable and outages become visible to users.

- **Error grouping.** The Sentry privacy filter turns every error into one stack-less issue
  called "sanitized-application-error". Errors will group by exception type and code location
  instead, still with no messages, payloads or user data.
- **Slow Supabase.** Signed-in pages no longer wait 10 s per auth call and then silently show the
  signed-out view. They give up quickly and say the account is temporarily unavailable.
- **Missing service key.** Tracking and unsubscribe degrade gracefully when the service key is
  missing.

**Blocked by:** 11

**Status:** ready-for-agent

**Risk:** high

**Size:** medium

**Milestone:** yes (reliability and observability)

**Before and after:** no

## Acceptance criteria

- [ ] [critical] `sanitizeSentryEvent` keeps, for error events, only:
  - each exception's `type` (never its `value`);
  - stack frames limited to `function`, `lineno`, `colno` and `in_app`;
  - `filename` rewritten relative to the app (with no home directory, user name, query string or URL host).

  `pre_context`, `context_line`, `post_context`, `vars`, the message, extra, request data, user and breadcrumbs are still dropped. The fingerprint becomes exception type plus the first in-app frame's filename and function. Updated tests prove that:
  - two different errors produce different fingerprints;
  - the existing sentinel test still finds no sentinel text in any envelope, now including sentinels placed in exception values, file paths with a user directory, and frame variables.
- [ ] [critical] The server Supabase client used by pages bounds the auth lookup (`getUser`) at 4 s. When the lookup times out or Supabase is unreachable, `/`, `/account`, `/newsletter` and `/email-analytics` render a visible "Your account is temporarily unavailable. News still works." notice (role `status`) instead of the signed-out view. A genuine "no session" still renders the signed-out view. Unit tests cover a timeout, a network error and a normal no-session response. Route handlers keep the 10 s bound.
- [ ] `/api/newsletter/click`, `/api/newsletter/open` and `/api/unsubscribe` behave gracefully when the service-role key is missing or the database is down:
  - a click still redirects as ticket 10 defines;
  - an open still returns the pixel;
  - unsubscribe shows "try again later" (one-click POST: 503).

  No route throws a 500 HTML page. Unit tests cover each route.
- [ ] `/api/health` reports only liveness (unchanged). The README documents that `/api/health/newsletter` is the dependency check for an external uptime monitor.
- [ ] README and `PROJECT_OVERVIEW.md` document that Upstash Redis is required for login and sign-up (rate limiting fails closed). They also document which `NEXT_PUBLIC_*` variables are inert. The lead edits `.env.example`; the builder must not.
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes
- [ ] [checks] `npm run build` passes

## Must not change

- Sentry stays off without a DSN.
- No replay or logs integrations.
- Session integrations stay dropped.
- The 10 % production trace rate.
- Auth semantics: a valid session is never treated as signed out, and a missing session never as signed in.

## Relevant files

- lib/sentry.ts
- tests/sentry-privacy.test.mjs
- scripts/verify-sentry-privacy-local.mjs
- lib/supabase/server.ts
- lib/supabase/fetch.ts
- app/page.tsx
- app/account/page.tsx
- app/newsletter/page.tsx
- app/email-analytics/page.tsx
- app/api/newsletter/click/route.ts
- app/api/newsletter/open/route.ts
- app/api/unsubscribe/route.ts
- README.md
- PROJECT_OVERVIEW.md

## Browser journeys

- e2e/smoke.spec.ts

## Security

- Frame data is an allowlist.
- File paths are rewritten before they leave the process.
- Exception values never leave the process.

## Out of scope

- Uptime monitoring setup (owner).
- Upstash fallback behaviour.
