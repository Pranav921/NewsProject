# 26: Ordinary local development is safe by default

**What to build:** Today `npm run dev` runs `next dev`, which loads `.env.local`. That file points
at the production Supabase project (with its service-role key), the real Resend key and the
production Upstash database. A local sign-up therefore creates a production account. After this
change, the default development command never loads `.env.local`. It runs against the isolated
local Supabase stack in Docker (`e2e/supabase/`, already used by the backend browser tests).
Auth emails and newsletters land in the stack's local inbox (Mailpit), and local test accounts
can be created and deleted safely.

How it should work:

- `npm run dev` starts the app at `http://localhost:3000` with an isolated environment. It runs
  `next dev` with `NODE_ENV=test`, as the browser tests already do, so Next never loads
  `.env.local`. It uses its own build folder, so it can run beside the browser tests. It starts
  in one of two modes:
  - **Local accounts mode**, when the local stack is running. Supabase is the stack at
    `http://127.0.0.1:55421`, with keys read from `npx supabase@3.6.0 status --workdir e2e`,
    never from an env file. Auth emails go to the stack's Mailpit (`http://127.0.0.1:55424`).
    Newsletters use the existing `capture` delivery mode, through a loopback capture server that
    keeps each email on disk and also forwards it to Mailpit, so all local mail is in one inbox.
  - **Offline mode**, when the stack is not running (for example, Docker is closed). Public pages
    work with real RSS. Accounts are unavailable (Supabase at an unused loopback port, as in the
    public browser tests). The terminal says how to turn accounts on.
  - Both modes use real public RSS by default; `npm run dev -- --fixture` uses
    `e2e/fixtures/news.json`. AI is disabled. Analytics, Sentry, Upstash and every other
    credential are blank. Newsletters are never live.
- `npm run dev:remote` keeps the old behaviour (`next dev` with `.env.local`) for deliberate use
  only. Before starting it prints a clear warning that it uses the production database and that
  sign-ups and edits are real.
- `npm run stack:start`, `npm run stack:stop` and `npm run stack:status` wrap
  `npx supabase@3.6.0 <command> --workdir e2e`.
- Test-account tooling, local newsletter sends and the end-to-end self-test are ticket 28.

**Blocked by:** none

**Status:** ready-for-agent

**Risk:** high

**Size:** medium

**Milestone:** no

**Before and after:** no

## Acceptance criteria

- [ ] [critical] `npm run dev` never loads `.env.local`. The environment it passes to Next is
  built by one function, shared with the backend browser tests' server environment
  (`e2e/backend/env.ts`) and differing only in origin, port, build folder and feed source. It
  sets or blanks every variable named in `.env.example`.
- [ ] [critical] One isolation guard (extend `assertIsolatedEnv` in `e2e/support/guard.ts`, or
  move it to a shared module both use) runs before any server starts, in `npm run dev` and both
  browser-test global setups, and is exported for the local scripts of ticket 28.
  It aborts, naming the variable but never its value, when any of these holds:
  - the Supabase URL is not loopback;
  - `RESEND_API_KEY` is not a fixture key;
  - `RESEND_API_BASE_URL` is set and not loopback;
  - `NEWSLETTER_DELIVERY_MODE` is `live`;
  - `VERCEL` or `VERCEL_ENV` is set;
  - any of `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `ANTHROPIC_API_KEY`,
    `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN` or `SENTRY_AUTH_TOKEN` is non-empty.
- [ ] Local accounts mode and offline mode behave as described above. When the stack is
  unreachable, the terminal names the command that starts it (`npm run stack:start`, which
  needs Docker Desktop).
- [ ] Newsletters sent locally are captured by a loopback server, kept on disk under the dev
  build folder and forwarded to Mailpit. Delivery uses the existing `capture` mode; its rules in
  `lib/newsletter-delivery-mode.ts` do not change.
- [ ] `e2e/supabase/config.jsonc` allows auth redirects to `http://localhost:3000/**` and
  `http://127.0.0.1:3000/**`, plus a port range reserved for ticket 28's self-test
  (3390 to 3399). The backend tests' redirect URLs
  and `site_url` keep working.
- [ ] `npm run dev:remote` prints the production warning before starting.
- [ ] Unit tests in a new `tests/local-dev-env.test.mjs` cover:
  - every guard refusal, plus a pass for each valid mode;
  - with production-looking values in `process.env` for every `.env.example` name, the built
    environment for each mode contains none of them;
  - every `.env.example` name is set or blanked.
- [ ] `README.md` has a "Local development" section explaining:
  - the default command and its two modes;
  - Mailpit;
  - `dev:remote` and why to avoid it;
  - that the local schema is a reconstruction until the owner's schema dump replaces it.

  `docs/readiness/E2E_COVERAGE.md` mentions the shared environment builder.
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes

## Must not change

- `.env.local` and `.env.sentry-build-plugin`: never read, moved, rewritten or printed.
- Production behaviour, delivery-mode rules, Redis keyspace rules, the cron schedule and the
  public and backend browser suites' ports and coverage.
- The reconstructed baseline migration stays labelled as reconstructed.

## Decisions

- Owner's brief: make ordinary local development safe, not only the browser tests.
- Lead decision B1 (`docs/readiness/AUTONOMOUS_DECISIONS.md`): `npm run dev` becomes the safe
  mode. The old behaviour moves to `dev:remote`. Offline mode keeps UI work possible without
  Docker.

## Constraints

- No new dependencies. Reuse `e2e/backend/capture-server.ts`, `scripts/e2e-identity.mjs` and the
  existing guards rather than duplicating them.
- Never read, print or copy `.env.local`. Never call hosted Supabase, Resend, Upstash, Anthropic
  or Sentry.

## Relevant files

- package.json
- e2e/support/env.ts
- e2e/support/guard.ts
- e2e/support/global-setup.ts
- e2e/backend/env.ts
- e2e/backend/guard.ts
- e2e/backend/global-setup.ts
- e2e/backend/capture-server.ts
- scripts/e2e-identity.mjs
- e2e/supabase/config.jsonc
- next.config.ts
- README.md
- docs/readiness/E2E_COVERAGE.md

## Browser journeys

- e2e/backend/auth-journey.spec.ts
- e2e/backend/newsletter-journey.spec.ts
- e2e/smoke.spec.ts

## Out of scope

- Changing production configuration, `.env.local` or any hosted service.
- Seeding realistic production-like data.
