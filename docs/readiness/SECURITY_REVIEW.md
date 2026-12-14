# Security and data review of the authentication and configuration changes (2026-12-13)

The owner asked for the security and data implications of the branch's authentication changes and of `next.config.ts` to be reviewed and explained, not assumed accepted. An independent read-only reviewer read the branch (`origin/main...HEAD` plus ticket 39's changes). It covered:

- the email-link interstitial (`app/auth/confirm/`);
- the sign-up, reset-password and update-password routes;
- redirects and recovery sessions;
- the Supabase clients and the proxy;
- the conditional Sentry build plugin and Sentry's privacy options;
- the local-development guards.

It made no edits and started nothing. Ticket 40 then fixed every confirmed code-level finding. Its full browser suite passed, and an independent code review met 9 of 9 criteria (`.git/efficient-dev/runs/20261213-235047-40-auth-follow-ups-from-the-security-rev/report.md`).

## Fixed in ticket 40 (commit a72233b)

| Finding | Severity | Fix |
|---|---|---|
| Sign-up checked only that a password was present. The 8-character minimum lived only in the Supabase dashboard (default 6). | Low | `POST /api/auth/signup` refuses passwords shorter than `MIN_PASSWORD_LENGTH` before calling Supabase, with the same response whether or not the address has an account. |
| The confirm form posted the token in the URL, so request logs held it twice. An unused recovery token stays valid for about 1 hour. | Low | The form carries `token_hash`, `type`, `code` and `next` as hidden fields in the POST body. Only the GET of the emailed link still logs it, and that cannot be avoided. |
| `/auth/confirm/verify` was the only Supabase Auth route without a rate limit. | Low | `enforceRateLimit(request, "auth-confirm")` runs before Supabase is called. A tripped limit (429), or an Upstash outage in production (503), lands on the link-expired page without calling Supabase. This is the same fail-closed rule as the other auth routes, so while Upstash is down, emailed links do not work. |
| The interstitial accepted `invite` and `magiclink` links, which the app never sends. A magic-link hash from the attacker's own account is the cleanest "one click signs you into my account" trick. | Low | Those two types are refused as dead links. `signup`, `email`, `recovery` and `email_change` remain. |
| Firefox can restore the confirm button's `disabled` state after Back or reload (ticket 39 review). | Minor | The button opts out of form-state restoration. |

## Checked and sound

- **Open redirects.** `safeNextPath` refuses `//`, `\`, control characters, and dot-segment or encoded tricks. The redirect is relative. Email link bases come from `APP_BASE_URL`, never the Host header.
- **GET has no side effects.** Opening `/auth/confirm` verifies nothing and sets no cookie. It is not cached, analytics skip it, and the referrer policy is `strict-origin-when-cross-origin`.
- **Token types.** The type must come from the known list, and Supabase ties each hash to its own type. A sign-up token cannot act as a recovery token.
- **CSRF and clickjacking.** The verify POST checks Origin and Sec-Fetch-Site. `frame-ancestors 'none'`, X-Frame-Options and `form-action 'self'` are set. Update-password requires JSON, the same origin, and SameSite=Lax cookies.
- **Account discovery.** Sign-up answers the same for an existing address. Reset answers the same for every outcome. "Email not confirmed" appears only after a correct password.
- **Rate limiting.** Fails closed (503) in production when Upstash is missing or erroring, and fails open only outside production.
- **Logs.** Only error codes, error names and user UUIDs. No emails, tokens or IP addresses.
- **Sentry.**
  - The allowlist drops the URL, headers, user, breadcrumbs, exception values and frame variables.
  - `infer_ip: never` is re-applied after `beforeSend`.
  - The browser sends only its origin as referrer, and session envelopes are dropped.
- **Conditional Sentry plugin (ticket 38).** Vercel builds behave as before: browser source maps are uploaded, then deleted, and their `sourceMappingURL` comments are stripped. Builds elsewhere have source maps disabled and upload nothing.
- **Local development guards (ticket 26).**
  - `npm run dev` runs with `NODE_ENV=test`, so Next skips `.env.local`.
  - The guard requires a loopback Supabase URL, a fixture Resend key, non-live newsletter delivery, and empty Upstash, Sentry, Vercel and Anthropic settings.
  - Local mail goes only to Mailpit. `.env.local` and `.env.sentry-build-plugin` are git-ignored and were never committed.

## Residual risks (design or dashboard settings, not code defects)

| Risk | What reduces it | Who |
|---|---|---|
| Scanner protection works only with the `token_hash` email templates. A default `{{ .ConfirmationURL }}` link is used up as soon as a scanner opens it. Scanners that run JavaScript and click buttons can still use up links. | Set the templates exactly as in the runbook, step 4. | Owner |
| Sign-up hides whether an address has an account only while "Confirm email" is on. | Runbook, step 4. | Owner |
| Someone can still be socially engineered into the attacker's account with a recovery link from that account: the page does not say which account it signs into. | Possible later change: a "Signed in as …" notice. Not built. | Owner decision |
| A recovery session is a full session for 60 minutes, not limited to changing the password. Tokens already issued stay valid until they expire. | Turn on Supabase **Secure password change** (runbook, step 4). | Owner |
| Session cookies from `@supabase/ssr` are not HttpOnly and have no explicit `Secure` flag, and the CSP has no `script-src`. Any XSS would mean full account takeover. This predates the branch. | Possible later change: `cookieOptions: { secure: true }` in production and a stricter CSP. Not changed, because both affect every signed-in session and need their own testing. | Owner decision |
| Reset and sign-up responses wait for Supabase, so timing may hint whether an account exists. Rate limits are per IP. | Possible later change: send the reset email in `after()`. | Owner decision |
| Supabase's per-IP auth limits see Vercel's server IPs, not readers'. The app's own limit uses the first `X-Forwarded-For` entry, which is correct on Vercel. People behind a shared NAT share the 5-per-minute limit. | Keep Upstash configured (runbook, step 5). | Owner |
| The Sentry tunnel (`/monitoring`) forwards to any Sentry organisation or project, not only this one. | Turn on Sentry's **Prevent storing IP addresses** (runbook, step 5). | Owner |
| `npm run build`, `npm start` and `npm run dev:remote` use production credentials, by design. | Use plain `npm run dev` locally. | Everyone |

## `next.config.ts` (ticket 38)

The Sentry build plugin now loads only when `VERCEL=1`, `SENTRY_AUTH_TOKEN` or `NEXT_PUBLIC_SENTRY_DSN` is set.

- **Production (Vercel) is unchanged:** the same options, source-map upload and deletion, the release, and the `/monitoring` tunnel.
- **A local build without those variables** neither loads the plugin nor uploads anything. It downloads 18 KB more JS than a Vercel build, because nothing optimises the Sentry SDK there (`docs/readiness/evidence/round2/after-39/README.md`).
- **Material risk:** none found. The one way it could matter is a Vercel environment missing `VERCEL=1`, which Vercel always sets.
