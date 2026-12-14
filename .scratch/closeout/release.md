# Release gate: Kicker News final local closeout

**What to build:** Nothing new. This gate reviews the final local closeout on branch
`readiness/product-hardening`: every change since 88ba78c, the commit the round 2 gate
reviewed. That is:

- the closeout plan;
- ticket 47 (security closeout);
- tickets 48 and 50 (privacy page accuracy);
- ticket 49 (final UI polish) and its follow-up, ticket 51 (the phone meta line on subscription-required rows);
- the rollout walkthrough;
- the newsletter-safe rollout order;
- the review-coverage exception record;
- the launch marketing plan;
- the local development check and its evidence;
- the owner's deferral of HttpOnly cookies and a script-blocking CSP;
- the privacy recommendations.

Its checks and the full browser suite run on the whole branch. It also checks that nothing
touched production.

**Status:** ready-for-agent

**Risk:** high

**Size:** large

**Milestone:** no

**Before and after:** no

## Acceptance criteria

- [ ] [critical] The Sentry tunnel forwards nothing except to our own project.
  - `/monitoring` is served by `app/sentry-tunnel/route.ts` through `createSentryTunnelRoute`,
    with `allowedDsns` set to exactly `NEXT_PUBLIC_SENTRY_DSN`.
  - An envelope for any other DSN is refused.
  - With no DSN, or a malformed one, the route answers 404 and forwards nothing.
  - The proxy and session policy skip the route.
- [ ] [critical] Session cookies carry `Secure` when the page or request is HTTPS, in the browser,
  server and middleware Supabase clients, and not on plain-http local development. Sign-in,
  sign-out, token refresh and recovery sessions work as before.
- [ ] [critical] Rate limiting stays fail-closed in production for every existing scope, with the
  same statuses and `Retry-After`. Emailed-link messages are honest about the cause:
  - a rate-limit refusal shows the "limited" notice;
  - an Upstash or Supabase outage, or an unexpected error, shows the "couldn't check your link,
    try again" notice;
  - only a genuinely invalid or expired link shows the expired message.

  None of these messages reveals whether an account exists.
- [ ] The new-password page names the signed-in account ("Signed in as …") and offers
  "Not your account? Sign out". Signing out leaves the password unchanged. The page shows no
  other personal information.
- [ ] [critical] `app/privacy/page.tsx` describes only what the code collects, stores and sends,
  and which companies process it. It invents no retention period, legal commitment or business
  policy. `docs/readiness/PRIVACY_DECISIONS.md` lists the nine open decisions and the lead's
  recommendations, clearly marked as not applied and not legal advice. Its factual statements
  match the code:
  - the AI cache limits;
  - IP address and user agent stored on email events and never read;
  - the foreign keys in the local schema.
- [ ] [critical] The ticket 49 and 51 UI polish holds, keeping the existing visual design:
  - phone story rows state their time once;
  - at 390 px every row keeps source, category and coverage label on one meta line. On
    subscription-required rows, the "Subscription required" badge takes its own line below `md`
    and keeps its text, colours and accessible name (ticket 51). Tablet and desktop rows are
    unchanged;
  - the 1440 px toolbar lays out evenly;
  - the newsletter wording describes what the sender does;
  - a lead that is not breaking has a full-size "Read article" action on phones, with
    accessible name "Read original article: …";
  - revealing more stories animates only the newly revealed ones.
- [ ] [critical] The rollout documents keep subscribers safe during verification, and agree with
  the code and with each other: `docs/readiness/ROLLOUT_WALKTHROUGH.md`,
  `docs/readiness/PRODUCTION_RUNBOOK.md` and `PRODUCTION_READINESS.md`.
  - `NEWSLETTER_DELIVERY_MODE=dry-run` and `TEST_NEWSLETTER_EMAIL` are set before the merge.
  - The code honours both. The old code on `origin/main` honours only `TEST_NEWSLETTER_EMAIL`, and
    the documents say so.
  - Opening to subscribers is a separate, later step.
  - Rollback disables the cron jobs before anything else, so a rollback cannot restore unsafe
    newsletter behaviour.
- [ ] The security documents record the owner's 2026-12-14 deferral of HttpOnly session cookies
  and a script-blocking CSP. They explain what risk stays open (XSS can steal the session), what
  limits it today, and which alternatives would keep the CDN cache. `SECURITY_REVIEW.md`, the
  runbook, `PRODUCTION_READINESS.md` and the walkthrough agree. No existing protection was
  removed: the headers in `next.config.ts`, rate limiting, the origin check and the auth-link
  interstitial are unchanged.
- [ ] The other documents agree with the code and the evidence:
  - `docs/readiness/LOCAL_DEV_VERIFICATION.md` matches `docs/readiness/evidence/closeout/local-dev/`;
  - `docs/readiness/evidence/round2/REVIEW_COVERAGE_EXCEPTION.md` covers exactly the 73
    generated files and claims no line-by-line review of them;
  - `docs/marketing/LAUNCH_MARKETING_PLAN.md` describes only features the code has, and
    publishes, sends or buys nothing;
  - `docs/readiness/AUTONOMOUS_DECISIONS.md` series C records each lead decision with how to
    undo it.

  No document claims real inbox delivery, production verification or that every file was
  independently reviewed.
- [ ] The committed evidence holds no credential, real personal email address or local
  user-folder path. The secret scan finds no credential-shaped value.
- [ ] [critical] The full browser suite (`npm run test:e2e:all`: public phone and desktop
  projects and the backend project) passes against the local stack. Every test identity it
  creates is removed.
- [ ] The branch changes no production configuration: the `vercel.json` cron schedule is
  unchanged, and no script or code path applies migrations to a hosted database.
- [ ] [manual] Nothing was pushed, and `origin/main` is fully contained in the branch. The lead
  settles this after a `git fetch`:
  - `git rev-list --left-right --count origin/main...HEAD` shows 0 behind;
  - `git branch -r --contains HEAD` lists no remote branch.
- [ ] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes
- [ ] [checks] `npm run build` passes

## Must not change

- Everything verified by tickets 01–46 and the two earlier release gates.
- The 73 generated measurement files under `docs/readiness/evidence/round2/`.

## Decisions

The following stand, and this gate does not reopen them:

- the owner's decisions D1–D7;
- the lead decisions A1–A8, B1–B21 and C1–C8.

The owner accepted, on 2026-12-14:

- the 522 KB homepage and the slow-phone limits;
- the coverage exception for the 73 generated files;
- the deferral of HttpOnly cookies and a script-blocking CSP.

## UI evidence

- `home-mobile`: homepage at 390 px, story rows with one time each.
- `home-tablet`: homepage at 820 px, toolbar below `xl`.
- `home-desktop`: homepage at 1440 px, toolbar laid out evenly.
- `lead-read-article-mobile`: the breaking lead at 390 px with its Read article action.
- `lead-nonbreaking-mobile`: a lead that is not breaking at 390 px, full-size Read article action.
- `more-stories-revealed-mobile`: right after Show more stories at 390 px; earlier cards do not
  animate again.
- `pill-clicked-filtered-mobile`: new stories shown after the pill with a filter active, at 390 px.
- `filters-active-mobile`: filters applied at 390 px.
- `newsletter-signed-out-mobile`: the newsletter page signed out at 390 px, with the new heading.
- `account-newsletter-desktop`: account newsletter settings at 1440 px, with the article-mode
  wording.
- `auth-panel-error-desktop`: the sign-in panel after a refused sign-in at 1440 px.
- `auth-confirm-recovery-desktop`: an emailed reset link before continuing, at 1440 px.

## Out of scope

- Owner actions: the walkthrough steps, including:
  - the schema dump;
  - SMTP and auth settings;
  - Upstash, Sentry and Vercel settings;
  - DNS;
  - the migration;
  - push, CI and merge;
  - the inbox tests;
  - opening the newsletter to subscribers.
- The privacy decisions, HttpOnly cookies, a script-blocking CSP and the reset timing hints.
- Any further performance work, and the optional UI recommendations not in ticket 49.
