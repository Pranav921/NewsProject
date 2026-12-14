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
| `/auth/confirm/verify` was the only Supabase Auth route without a rate limit. | Low | `enforceRateLimit(request, "auth-confirm")` runs before Supabase is called. A tripped limit (429), or an Upstash outage in production (503), does not call Supabase. This is the same fail-closed rule as the other auth routes, so while Upstash is down, emailed links do not work. Since ticket 47 each has its own notice instead of the link-expired one. |
| The interstitial accepted `invite` and `magiclink` links, which the app never sends. A magic-link hash from the attacker's own account is the cleanest "one click signs you into my account" trick. | Low | Those two types are refused as dead links. `signup`, `email`, `recovery` and `email_change` remain. |
| Firefox can restore the confirm button's `disabled` state after Back or reload (ticket 39 review). | Minor | The button opts out of form-state restoration. |

## Fixed in ticket 47

| Finding | Fix | Where |
|---|---|---|
| The Sentry tunnel (`/monitoring`) forwarded to any Sentry organisation or project. | A route handler forwards only envelopes whose DSN is `NEXT_PUBLIC_SENTRY_DSN` and refuses others (403). Without that variable it answers 404. The Sentry build plugin rewrites `/monitoring` to it. | `app/sentry-tunnel/route.ts` |
| Session cookies had no `Secure` flag. | All three Supabase clients add `Secure` when the page or request is https. Plain-http local development is unchanged. A cookie written before the deploy gains the flag the next time it is rewritten (sign-in or token refresh). They are still not HttpOnly (below). | `lib/supabase/cookie-options.ts`, used by `client.ts`, `server.ts` and `middleware.ts` |
| An Upstash outage or a tripped limit told readers their emailed link had expired. | The link is not sent to Supabase, and the sign-in panel says to open it again from the email. A network or 5xx failure from Supabase says the same. Only real refusals say the link expired. A `?code=` link (Supabase's default template) may still need to be requested again; the notice says so for outages. | `app/auth/confirm/verify/route.ts`, `lib/auth-messages.ts`, `components/AuthPanel.tsx` |
| A recovery link did not say which account it signs into. | The new-password form shows "Signed in as <address>" with "Not your account? Sign out", which leaves the password unchanged. | `app/account/update-password/page.tsx`, `components/UpdatePasswordForm.tsx` |

## Deferred by the owner (2026-12-14)

On 14 December 2026 the owner deferred both items below. Neither is built. The risk each one
describes stays open until it is built; it is recorded here so it is not forgotten, not because
it is small.

### HttpOnly session cookies

- **What stays open:** the Supabase session cookie (`sb-<project>-auth-token`) holds the access
  token and the refresh token, and page scripts can read it. If an attacker ever gets a script
  to run on the site (cross-site scripting, XSS), that script can copy the cookie and send it
  away. With the refresh token the attacker can keep using the account from their own machine
  after the reader has closed the page.
- **What HttpOnly would and would not change:** it would stop a script from copying the session.
  It would not stop an injected script from acting as the reader inside the open page.
- **What limits the risk today:**
  - React escapes the text it renders, including feed headlines and summaries. The only raw
    HTML is the homepage's JSON-LD block, which `serializeJsonLd` (`lib/seo.ts`) escapes.
  - The CSP already sets `frame-ancestors 'none'`, `base-uri 'self'`, `object-src 'none'` and
    `form-action 'self'` (`next.config.ts`).
  - Cookies are Secure on HTTPS (ticket 47) and `SameSite=Lax`.
  - The app's Sign out calls Supabase's default sign-out, which ends every session of the
    account and so revokes a stolen refresh token. A stolen access token still works until it
    expires (Supabase's JWT expiry, one hour by default).
- **What building it takes:** an auth redesign. The browser Supabase client reads the session
  from `document.cookie`. `components/AccountSettings.tsx`, `components/NewsFeed.tsx` (saved
  stories and preferences), `components/UserMenu.tsx` and `components/UpdatePasswordForm.tsx`
  (sign out) use it. HttpOnly would hide the session from them, so each of those calls would
  move behind server routes.
- **Revisit before:** rendering any HTML that comes from outside the app, or loading any
  third-party script.

### A script-blocking Content Security Policy

- **What stays open:** the CSP has no `script-src`, so it does not stop an injected script.
  Together with the cookie above, one XSS bug would mean account takeover.
- **Why the full fix was deferred:** Next.js puts inline scripts in every page. A policy without
  `'unsafe-inline'` therefore needs a fresh nonce on every request, which forces every page to
  render per request (`node_modules/next/dist/docs/app/guides/content-security-policy.md`,
  "Nonces"). The homepage would lose its CDN cache, which the runbook's
  `X-Vercel-Cache: HIT` check and the idle-feed design rely on. That is an architecture and
  hosting-cost change.

Alternatives that keep the CDN cache, for a future ticket:

| Option | Blocks an injected inline script? | Notes |
|---|---|---|
| Report-only allowlist: `Content-Security-Policy-Report-Only: script-src 'self' 'unsafe-inline'` plus a report address | No, it only reports | **The safest first step.** It reports scripts loaded from other sites and `eval`, without blocking anything. It needs somewhere to send the reports, such as Sentry's CSP report endpoint, which counts toward the Sentry quota (an owner cost decision). Browser extensions add noise. |
| Enforced allowlist: `script-src 'self' 'unsafe-inline'` (the guide's "Without Nonces" policy) | No | Blocks scripts loaded from other sites and `eval`. It can be set in `next.config.ts` headers, so pages stay cached. Enforce it only after the report-only version has run quietly, because it could break things: the Vercel toolbar on preview deployments loads from `vercel.live`, and any future analytics script needs its host added. It would need the full browser suite. If `connect-src` is ever added, it must include the Supabase URL (the Sentry tunnel is on the site itself). |
| Report-only strict policy: `script-src 'self'` | No, it only reports | Of little use: every page view would report Next.js's own inline scripts. |
| Subresource Integrity (`experimental.sri`) | Not by itself | Experimental in this Next.js version. It checks script files, not inline scripts, so `'unsafe-inline'` is still needed. |
| Hashes of inline scripts | Yes, in theory | Not practical: the inline page-data scripts change with every render and revalidation. |

- **Revisit before:** adding any third-party script, or when a per-request homepage becomes
  affordable.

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
| Someone can still be socially engineered into the attacker's account with a recovery link from that account. | The new-password form names the account (ticket 47); the reader has to notice it. | Everyone |
| A recovery session is a full session for 60 minutes, not limited to changing the password. Tokens already issued stay valid until they expire. | Turn on Supabase **Secure password change** (runbook, step 4). | Owner |
| Session cookies are not HttpOnly and the CSP has no `script-src`. Any XSS would mean full account takeover. This predates the branch. | See "Deferred by the owner" above. | Deferred by the owner (2026-12-14) |
| Reset and sign-up responses wait for Supabase, so timing may hint whether an account exists. Rate limits are per IP. | Possible later change: send the reset email in `after()`. | Owner decision |
| Supabase's per-IP auth limits see Vercel's server IPs, not readers'. The app's own limit uses the first `X-Forwarded-For` entry, which is correct on Vercel. People behind a shared NAT share the 5-per-minute limit. | Keep Upstash configured (runbook, step 5). | Owner |
| Anyone who reads the public DSN can still send events to this project, through the tunnel or directly to Sentry. | Turn on Sentry's **Prevent storing IP addresses** (runbook, step 5). | Owner |
| `npm run build`, `npm start` and `npm run dev:remote` use production credentials, by design. | Use plain `npm run dev` locally. | Everyone |

## `next.config.ts` (ticket 38)

The Sentry build plugin now loads only when `VERCEL=1`, `SENTRY_AUTH_TOKEN` or `NEXT_PUBLIC_SENTRY_DSN` is set.

- **Production (Vercel) is unchanged:** the same options, source-map upload and deletion, the release, and the `/monitoring` tunnel.
- **A local build without those variables** neither loads the plugin nor uploads anything. It downloads 18 KB more JS than a Vercel build, because nothing optimises the Sentry SDK there (`docs/readiness/evidence/round2/after-39/README.md`).
- **Material risk:** none found. The one way it could matter is a Vercel environment missing `VERCEL=1`, which Vercel always sets.
