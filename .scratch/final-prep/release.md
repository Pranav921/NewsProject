# Release gate: Kicker News final optimization and production preparation

**What to build:** Nothing new. This is the feature-level review of the whole branch `readiness/product-hardening` against `origin/main`, after tickets 26–39 and 29. Those tickets came on top of tickets 01–25, which the first release gate checked at 5f3f71f. This gate checks the owner's second brief as a whole:

- safe local development;
- newsletter correctness under unclear outcomes;
- honest weekly coverage;
- auth links that scanners cannot use up;
- environment isolation and migration safety;
- feeds surviving idle;
- the measured performance work;
- UI polish and the advertising contact;
- documentation.

It also checks that nothing touched production.

**Status:** ready-for-agent

**Risk:** high

**Size:** large

**Milestone:** no

**Before and after:** no

## Acceptance criteria

- [ ] [critical] Local development cannot reach hosted services by accident.
  - `npm run dev` runs against the local Supabase stack and the local capture server. It does not use the hosted URLs or keys from `.env.local`.
  - `npm run dev:remote` is the only path to hosted services, and it says so when it starts.
  - The browser-test guards refuse any non-loopback backend.
  - Newsletter delivery is live only when `VERCEL=1`, `VERCEL_ENV=production` and `NODE_ENV=production` are all set. The production Redis keyspace has the same requirement.
  - Capture mode requires loopback URLs.
  - Every send path requires the cron secret, compared in constant time.
- [ ] [critical] A subscriber receives at most one newsletter per New York calendar day. They never receive the same issue twice within its cadence, including when:
  - runs overlap;
  - the provider times out or returns an unclear answer after accepting the email;
  - the database fails after a send;
  - three unclear outcomes in a row stop new claims.

  An unclear outcome keeps the claim and is retried with the same idempotency key and the same body. Only a connection failure before the request was sent releases the claim.
- [ ] [critical] The weekly email states only what it really covers. The newsletter page, the subjects ("Kicker News Daily/Weekly: N stories") and the summary lines make no claim beyond the stories the email contains.
- [ ] [critical] Emailed auth links do nothing when opened. Opening `/auth/confirm` verifies nothing, and only its same-origin POST form does. Password forms post rather than navigate, cannot submit before hydration, and never put a password in a URL.
- [ ] `npm run schema:check` describes, in `e2e/supabase/required-schema.json`, every table, column, constraint and function the code relies on. The local reconstructed schema stays labelled as reconstructed until the owner supplies the real dump. The migration sets `lock_timeout` and can be re-run.
- [ ] One publisher's failure or an idle instance no longer empties the homepage. Last-good copies last 6 h, and interrupted attempts are not counted against the publisher. Only reset or closed sockets are retried, once, on a fresh connection.
- [ ] `docs/readiness/PERFORMANCE.md` reports the round 2 baseline and the measurements after tickets 36, 37 and 38, with equivalent harness settings. Every claimed improvement matches a file in `docs/readiness/evidence/round2/`. The shared-cache decision in `docs/readiness/D5_SHARED_CACHE.md` matches the code: no shared snapshot was added.
- [ ] The UI polish holds at 390, 820 and 1440 px:
  - consistent singular and plural wording;
  - "Sign in" and "Sign out" everywhere;
  - a Read article action on the lead below desktop width;
  - the account email visible;
  - working support links;
  - one story list in the markup.

  `/advertise` offers the verified business email as a mailto link, has no form, and never says an inquiry was sent.
- [ ] The documents agree with the code:
  - README "Local development";
  - `docs/readiness/PRODUCTION_RUNBOOK.md`;
  - `PRODUCTION_READINESS.md`;
  - `AUTONOMOUS_DECISIONS.md` (B1–B11 and any later decisions);
  - `PRIVACY_REVIEW.md`, labelled as a proposal and not applied to `app/privacy/page.tsx`;
  - `MARKETING_READINESS.md`.

  No document claims real inbox delivery or production verification. No personal email address remains outside the git history. The secret scan finds no credential-shaped value, and the test fixtures use labelled sentinels.
- [ ] [critical] The full browser suite (`npm run test:e2e:all`: public phone and desktop projects and the backend project) passes against the local stack. Every test identity it creates is removed.
- [ ] The branch adds no secret and changes no production configuration:
  - the `vercel.json` cron schedule is unchanged;
  - migrations are files only, not applied;
  - nothing was pushed;
  - origin/main is fully contained in the branch.
- [ ] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes
- [ ] [checks] `npm run build` passes

## Must not change

- Everything verified by tickets 01–25 and the first release gate.

## Decisions

- The owner's decisions D1–D7 stand, as do the overnight decisions A1–A8 and decisions B1–B11 from this round. This gate does not reopen them. D8, the article store for a full-week digest, stays the owner's decision.

## UI evidence

- `home-desktop`: homepage at 1440 px.
- `home-tablet`: homepage at 820 px.
- `home-mobile`: homepage at 390 px.
- `lead-tablet`: the lead story at 820 px, with its Read article action.
- `filters-active-mobile`: filters applied at 390 px.
- `pill-clicked-filtered-mobile`: new stories shown after the pill with a filter active, at 390 px.
- `auth-panel-signin-mobile`: the sign-in panel at 390 px.
- `confirm-interstitial-mobile`: `/auth/confirm` with a link at 390 px, showing the button and no automatic action.
- `account-desktop`: signed-in account page at 1440 px.
- `advertise-mobile`: `/advertise` at 390 px, mailto link and address, no form.
- `newsletter-signed-out-mobile`: the newsletter page signed out at 390 px.
- `saved-open-mobile`: saved stories open at 390 px.

## Out of scope

- Owner actions: the schema dump, Supabase SMTP and auth settings, Vercel environment settings, applying the migration, Resend DNS, pushing, CI, deploying, the staged real-inbox test, privacy wording and retention decisions, D8, the marketing backlog.
