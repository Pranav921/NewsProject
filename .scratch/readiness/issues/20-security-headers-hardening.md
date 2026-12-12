# 20: Security headers, request-origin checks and defence in depth

**What to build:** Add the baseline protections a public site needs:

- **Security headers.** No framing, no MIME sniffing, a strict referrer policy and a permissions
  policy.
- **Request checks.** State-changing API routes reject cross-site requests and non-JSON bodies.
  Today login can be triggered by a cross-site `text/plain` form.
- **Feed links.** Links that are not http(s), such as `javascript:`, are dropped at the parser.
  Today only React's sanitization stops them.
- **Server-side hardening.** The admin client cannot be bundled for the browser, raw database
  errors no longer reach clients, and saved-article writes have length limits.

**Blocked by:** 19

**Status:** ready-for-agent

**Risk:** high

**Size:** medium

**Milestone:** yes (hardening)

**Before and after:** no

## Acceptance criteria

- [ ] [critical] Every page and API response carries these headers, set in `next.config.ts` `headers()` or the proxy, as the Next 16 docs recommend:
  - `Content-Security-Policy: frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'`
  - `X-Content-Type-Options: nosniff`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `Permissions-Policy: camera=(), microphone=(), geolocation=(), interest-cohort=()`
  - `X-Frame-Options: DENY`

  `/monitoring` (the Sentry tunnel) and the newsletter tracking pixel keep working. The e2e smoke spec asserts the headers on `/` and `/api/news`.
- [ ] [critical] State-changing routes (POST, PATCH, PUT, DELETE under `/api/auth`, `/api/newsletter`, `/api/newsletter-subscriptions`, saved articles and preferences) reject two kinds of request:
  - a non-JSON `Content-Type`, with 415;
  - a cross-site request (an `Origin` that is not the app's own origin, or `Sec-Fetch-Site: cross-site`), with 403.

  These are exempt: the RFC 8058 one-click unsubscribe POST, the unsubscribe confirmation form, the cron route and the Sentry tunnel. Unit tests cover a `text/plain` login, a cross-site Origin, same-origin JSON and the exemptions.
- [ ] [critical] The RSS parser drops items whose link is not `http:` or `https:` after normalization, and `normalizeArticleLink` never returns another scheme. Unit tests cover `javascript:`, `data:` and `vbscript:` links, and protocol-relative links.
- [ ] `lib/supabase/admin.ts` throws if evaluated in a browser, and is imported only by server files; a unit test scans client components for imports of it. API routes return generic error messages instead of raw PostgREST or Supabase error text, while logging the detail server-side without addresses. Saved-article writes cap: title 500 characters, link 2,048, source 200, summary 2,000. Unit tests cover the error mapping and the caps.
- [ ] `docs/readiness/PRODUCTION_READINESS.md` lists the headers and asks the owner to confirm HSTS on the production domain in Vercel.
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes
- [ ] [checks] `npm run build` passes

## Must not change

- Login, sign-up, newsletter, save and unsubscribe behaviour for genuine same-origin use.
- Sentry tunnelling and privacy filters.
- AI routes, which keep their existing origin checks.

## Constraints

- No new dependencies (no `server-only` package; use a runtime guard).
- A full script-src CSP is out of scope, because inline Next scripts would need nonces.

## Relevant files

- next.config.ts
- proxy.ts
- lib/rss.ts
- lib/news-updates.ts
- lib/supabase/admin.ts
- app/api/auth/login/route.ts
- app/api/auth/signup/route.ts
- app/api/newsletter/subscribe/route.ts
- app/api/newsletter-subscriptions/route.ts
- app/api/unsubscribe/route.ts

## Browser journeys

- e2e/smoke.spec.ts

## Security

- This closes KN-23, KN-38 and KN-55.

## Out of scope

- Script-src CSP with nonces.
- CAPTCHA and per-email rate limits (owner decision).
