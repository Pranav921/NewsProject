# 47: Security closeout: Sentry tunnel limited to our project, Secure session cookies on HTTPS, honest outage wording on emailed links, account context on the reset page

**What to build:** Four practical fixes from the residual risks in `docs/readiness/SECURITY_REVIEW.md`, plus a documented evaluation of two larger changes that are not built.

1. **The Sentry tunnel forwards to any Sentry project.** `next.config.ts` sets `tunnelRoute: "/monitoring"`. The plugin's default "rewrite" mode forwards `/monitoring?o=<org>&p=<project>` to whatever org and project the caller names. `@sentry/nextjs` 10.78 ships a handler mode: when `app/sentry-tunnel/route.ts` exists, the plugin rewrites `/monitoring` to that route instead (see `node_modules/@sentry/nextjs/build/cjs/config/withSentryConfig/tunnel.js`). `@sentry/nextjs/tunnel` exports `createSentryTunnelRoute({ allowedDsns })`, which forwards only envelopes whose DSN is in the list.
2. **Session cookies are never `Secure`.** The three Supabase clients (`lib/supabase/client.ts`, `lib/supabase/server.ts`, `lib/supabase/middleware.ts`) use `@supabase/ssr`'s default cookie options: `path=/`, `SameSite=Lax`, not `HttpOnly`, not `Secure`. On HTTPS the auth cookies should carry `Secure`. Local development and the browser tests run over plain http (`next dev` on 127.0.0.1), where a `Secure` cookie would be dropped, so the flag must follow the page's protocol, not `NODE_ENV`.
3. **An Upstash outage tells readers their emailed link expired.** `app/auth/confirm/verify/route.ts` redirects every limiter refusal (outage 503 and 429 alike) to `LINK_EXPIRED_PATH` ("This link has expired or was already used…"). In both cases the link was never sent to Supabase and still works. The other limited routes return JSON that the forms show as-is: the outage text is already accurate, but the missing-config 503 says "Rate limiting is unavailable" and the 429 says "Too many requests".
4. **A recovery link does not say which account it signs into.** Someone can be talked into opening another person's reset link and then use that account as their own. `/account/update-password` shows only "Set a new password".

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

**Risk:** high

**Size:** medium

**Milestone:** no

**Before and after:** no

## Acceptance criteria

- [ ] [critical] The Sentry tunnel accepts only envelopes for the project in `NEXT_PUBLIC_SENTRY_DSN`. A new `app/sentry-tunnel/route.ts` uses `createSentryTunnelRoute` from `@sentry/nextjs/tunnel` with `allowedDsns` built from `NEXT_PUBLIC_SENTRY_DSN`. When that variable is unset or empty, the route answers 404 and forwards nothing. `tunnelRoute: "/monitoring"` stays in `next.config.ts`, so on Vercel `/monitoring` reaches this handler. `proxy.ts`'s matcher and `lib/supabase/session-policy.ts` skip `/sentry-tunnel` as they skip `/monitoring`. Unit tests cover:
  - an envelope with the configured DSN is forwarded to that project's ingest URL (network mocked);
  - an envelope naming another project or org is refused and nothing is forwarded;
  - the unset-DSN case answers 404.
- [ ] [critical] On HTTPS every Supabase auth cookie the app writes carries `Secure`, from all three clients: the browser client, route handlers and server components, and the proxy. On plain http (local development, the browser tests) cookies are written as today. The browser client decides from `window.location.protocol`. Server code decides from the request: the `x-forwarded-proto` header Vercel sets, or the request URL's protocol. `SameSite=Lax`, `path=/` and the cookie names and lifetimes stay as today. Unit tests cover the cookie options for an https and an http request.
- [ ] [critical] When the rate limiter refuses the emailed-link button, the reader is told the truth and can retry, and the link is not sent to Supabase:
  - **Outage** (limiter unavailable or not configured in production): redirect (303) to a new notice on the sign-in panel saying the link could not be checked just now, and to open it again from the email in a few minutes, or request a new link if it keeps failing.
  - **Too many attempts (429):** say to wait a minute and open the link again from the email.
  - The same retryable outage wording is used when Supabase itself fails (a thrown network error or a 5xx answer).
  - Real refusals keep `LINK_EXPIRED_PATH` and its message: an expired or used token, unknown parameters, a cross-origin post.
  - The new notices are read and cleared the way `link-expired` is today in `components/AuthPanel.tsx`.
  - Unit tests in `tests/auth-flows.test.mjs` (or the existing verify-route test file) cover outage, 429, a Supabase 5xx and an expired token.
- [ ] [critical] Rate limiting stays fail-closed in production for every scope that uses `enforceRateLimit`:
  - auth-login, auth-signup, auth-reset-password, auth-update-password, auth-confirm, newsletter-subscribe and ai-briefing;
  - outside production, requests are still allowed with a warning.
  - The JSON bodies the forms show become plain language: a missing-config 503 uses the same "temporarily unavailable, please try again shortly" wording as an outage, and a 429 uses the existing `RATE_LIMITED_MESSAGE`.
  - Status codes and `Retry-After` headers stay as today.
  - `tests/` keeps or gains coverage for the missing-config, outage and 429 responses.
- [ ] [critical] When `/account/update-password` shows the new-password form, it also says which account it is for: "Signed in as <the session's email address>". Next to it is a "Not your account? Sign out" action. That action signs out without changing the password and returns to the sign-in panel. No other personal information is shown. When the page shows its "open the link in your password reset email" text instead, that text is unchanged. The backend auth journey (`e2e/backend/auth-journey.spec.ts`) shows two things:
  - after opening a reset link, the page shows the account's address;
  - "Sign out" from there leaves the old password working.
- [ ] `docs/readiness/SECURITY_REVIEW.md` marks the four items above as fixed, each with where the fix lives. It records the two evaluations from this ticket's Decisions (HttpOnly and `script-src`) as open owner decisions with their trade-offs, not as accepted risks. `docs/readiness/PRODUCTION_RUNBOOK.md`'s post-deploy checks gain two steps: confirm a session cookie shows `Secure` in the browser's developer tools after signing in on the production site, and confirm a POST to `/monitoring` naming another project is refused. Every statement matches the code.
- [ ] The backend auth journey still signs up, confirms, resets the password and signs back in, and the double-click on the confirm button still sends exactly one POST.
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes
- [ ] [checks] `npm run build` passes

## Must not change

- The confirm interstitial's wording, layout, single-use button and POST-body token handling (tickets 32, 39, 40).
- Which link types are accepted, `safeNextPath`, the cross-origin refusal and `Cache-Control: no-store` on the verify route's redirects.
- Sentry's privacy options in `lib/sentry.ts` and the rule that only `NEXT_PUBLIC_SENTRY_DSN` turns Sentry on (ticket 29).
- The session refresh behaviour in `lib/supabase/middleware.ts` and `lib/supabase/session-policy.ts`, apart from skipping `/sentry-tunnel`.
- The existing security headers in `next.config.ts`.

## Decisions

- **HttpOnly is not built: it needs an auth redesign.** The browser Supabase client reads the session from `document.cookie`. It is used by `components/AccountSettings.tsx`, `components/NewsFeed.tsx` (saved stories and preferences) and `components/UserMenu.tsx` (sign out). HttpOnly cookies would hide the session from all three. Every one of those calls would have to move behind server routes. That is the substantial redesign the owner asked to document and stop before. `SECURITY_REVIEW.md` records it as an open owner decision: with non-HttpOnly cookies, any XSS can read the session.
- **No `script-src` is added: a protective policy needs dynamic rendering.** Next.js inlines scripts in every page. A protective `script-src` (no `'unsafe-inline'`) therefore needs per-request nonces, and the Next.js guide (`node_modules/next/dist/docs/app/guides/content-security-policy.md`) says nonces force every page to render dynamically. The homepage would lose its CDN cache, which the runbook's `X-Vercel-Cache: HIT` check and the idle-feed design rely on. That is an architecture and hosting-cost change. The experimental SRI option covers script files, not the inline scripts. A `script-src 'self' 'unsafe-inline'` policy would still let injected inline scripts run, so it adds little and could block a future analytics script.
  - For compatibility: the analytics hooks in `lib/analytics.ts` call Plausible, GA or PostHog only if their scripts were loaded, and nothing loads them today. Sentry is bundled and posts to the same origin.
  - `SECURITY_REVIEW.md` records this as an open owner decision, with what a nonce policy would need. The browser client talks to the Supabase URL directly, so `connect-src` would have to include it.
- **The reset page shows the session's full email, not a masked one.** The reader is already signed in to that account, and the account page shows the same address. A masked address would make a look-alike attacker account harder to spot.
- **The tunnel's handler mode comes from the Sentry SDK** already installed (`@sentry/nextjs/tunnel`). No new dependency, and no hand-written envelope parsing.

## Constraints

- No new dependencies.
- No change to Supabase project settings, production environment variables or Sentry settings: those stay owner steps in the runbook.
- `.env.example` changes, if any, are names and comments only.

## Browser journeys

- e2e/backend/auth-journey.spec.ts
- e2e/smoke.spec.ts
- e2e/newsletter-signup.spec.ts

## Relevant files

- next.config.ts
- proxy.ts
- app/sentry-tunnel/route.ts
- lib/supabase/client.ts
- lib/supabase/server.ts
- lib/supabase/middleware.ts
- lib/supabase/session-policy.ts
- lib/ratelimit.ts
- lib/auth-messages.ts
- lib/auth-redirect.ts
- app/auth/confirm/verify/route.ts
- components/AuthPanel.tsx
- app/account/update-password/page.tsx
- components/UpdatePasswordForm.tsx
- components/UserMenu.tsx
- tests/auth-flows.test.mjs
- tests/security-hardening.test.mjs
- e2e/backend/auth-journey.spec.ts
- docs/readiness/SECURITY_REVIEW.md
- docs/readiness/PRODUCTION_RUNBOOK.md

## Answers

- **Run 20261214-093501 asked:** "Can you start Docker Desktop, run `npx supabase@3.6.0 start --workdir e2e`, and then re-run the checks?" **Answer (lead, 2026-12-14):** yes. Docker Desktop was already running. The lead started the local stack with `npm run stack:start`; the auth API (55421) and Mailpit (55424) answer. The browser suite failed only because the stack was stopped, so the round 0 changes in the tree need no code change for it. Continue from them.
