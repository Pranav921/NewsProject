# Release gate: Kicker News product readiness

**What to build:** Nothing new. This is the feature-level review of the whole branch
`readiness/product-hardening` against `main`, after tickets 01–24. It checks the owner's brief as a
whole: safety, newsletter correctness, browser journeys, performance work, documentation, and
that nothing touched production.

**Status:** ready-for-agent

**Risk:** high

**Size:** large

**Milestone:** no

**Before and after:** no

## Acceptance criteria

- [ ] [critical] Local and non-production environments cannot email real subscribers. Delivery is `dry-run` unless `VERCEL=1` and `VERCEL_ENV=production`; `capture` requires a loopback `RESEND_API_BASE_URL` and a loopback `NEXT_PUBLIC_SUPABASE_URL`; every send path requires the cron secret (constant-time comparison).
- [ ] [critical] A subscriber receives at most one newsletter per New York calendar day, even with overlapping runs, a provider retry or a database failure after a send.
- [ ] [critical] `e2e/backend/newsletter-journey.spec.ts` passes against the local stack and removes its test identity; no browser test contacts a hosted service (the public and backend guards refuse non-loopback backends).
- [ ] [critical] The full browser suite (`npm run test:e2e:all`: public phone and desktop projects and the backend project) passes.
- [ ] New stories appear from the poll's own data without another request, and filter input never waits for the list to re-render. The measured results in `docs/readiness/PERFORMANCE.md` match the code.
- [ ] The branch adds no secret and changes no production configuration: the `vercel.json` cron schedule is unchanged, and the only production migration (`supabase/migrations/20261213_add_saved_article_length_limits.sql`) is a file, not applied.
- [ ] The readiness documents agree with the code: `docs/readiness/AUDIT_LEDGER.md`, `PERFORMANCE.md`, `E2E_COVERAGE.md`, `NEWSLETTER_VERIFICATION.md`, `PRODUCTION_READINESS.md` and `AUTONOMOUS_DECISIONS.md`. None claims real inbox delivery or production verification.
- [ ] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes
- [ ] [checks] `npm run build` passes

## Must not change

- Everything already verified by tickets 01–24.

## Decisions

- The owner's decisions D1–D4 and the overnight decisions A1–A5 stand; this gate does not reopen them.

## UI evidence

- `home-desktop`: homepage at 1440 px.
- `home-tablet`: homepage at 820 px.
- `home-mobile`: homepage at 390 px.
- `lead-tablet`: the lead story at 820 px, clickable.
- `filters-active-mobile`: filters applied at 390 px.
- `pill-clicked-desktop`: new stories shown after the pill at 1440 px.
- `auth-panel-signin-mobile`: the sign-in panel at 390 px.
- `newsletter-signed-out-mobile`: the newsletter page signed out at 390 px.
- `saved-open-mobile`: saved stories open at 390 px.
- `not-found-mobile`: the 404 page at 390 px.

## Out of scope

- Owner actions: pushing, CI's first run, deploying, production settings, the schema dump.
