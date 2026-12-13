# 13: Isolated local backend harness, capture server and test-identity cleanup

**What to build:** The infrastructure for browser tests that use a real backend but can never
touch production:

- **The backend.** A Playwright project runs specs against a local Supabase in Docker. Newsletter
  emails go to a local capture server.
- **The guard.** It refuses to start unless every backend URL is loopback.
- **Cleanup.** A narrow tool inventories, and on request removes, exactly the records one test
  identity created. It refuses any identity that does not match the test pattern, so the same
  tool can later be pointed at the one approved production test account.
- **A first spec.** A small backend smoke spec proves the harness: create a confirmed test user,
  sign in through the UI, clean up.

**Blocked by:** 12

**Status:** ready-for-agent

**Risk:** high

**Size:** medium

**Milestone:** no

**Before and after:** no

## Acceptance criteria

- [ ] [critical] `playwright.all.config.ts` adds a `backend` project for `e2e/backend/` to the existing public projects. `npm run test:e2e:all` runs it; the lead points the workflow's e2e command at this script. `playwright.config.ts` ignores `e2e/backend/`, so `npm run test:e2e` never needs the backend.
  - Backend global setup refuses to start, with a clear message and before any write, unless:
    - `NEXT_PUBLIC_SUPABASE_URL` is `http://127.0.0.1:55421`;
    - the service-role key is the local stack's (read from `npx supabase status --workdir e2e -o env` in global setup, never from `.env*`);
    - `NEWSLETTER_DELIVERY_MODE=capture`;
    - `RESEND_API_BASE_URL` is the local capture server.
  - The backend web server runs on its own port (3301) with `NODE_ENV=test` and an explicit environment, as in ticket 04.
- [ ] [critical] `e2e/backend/capture-server.ts` is a loopback-only HTTP server started by backend global setup.
  - It records each `POST /emails` body and headers and returns a Resend-shaped `{ "id": ... }`.
  - It exposes the recordings to specs through a small helper.
  - It writes them to `.next/e2e-captures/` (gitignored).
  - A spec helper reads local Mailpit messages (Supabase Auth emails) from the stack's Mailpit API.
- [ ] [critical] `scripts/e2e-identity.mjs inventory|cleanup --email <address> [--apply] [--manifest <file>]`:
  - It refuses any address that does not match `^kicker-e2e\+[a-z0-9-]+@`.
  - It lists the matching auth user and rows in every newsletter, saved-article, preference and event table. It runs as a dry run unless `--apply` is given.
  - With `--apply` it writes a manifest of the listed ids first, then deletes only those ids. A rerun with that manifest finishes an interrupted cleanup without deleting anything else.
  - `inventory --all-test-identities` lists every identity matching the pattern.
  - It refuses a non-loopback Supabase URL unless `--allow-remote` is given together with an address equal to `TEST_NEWSLETTER_EMAIL`.
  - Unit tests with an in-memory fake cover: identity refusal, remote refusal, dry run (no deletes), apply, and manifest resume.
- [ ] [critical] `e2e/backend/backend-smoke.spec.ts`, with a unique identity `kicker-e2e+<run-id>@example.test`:
  1. Create a confirmed user through the local admin API.
  2. Sign in through the UI.
  3. Assert the signed-in account control.
  4. Clean up.

  Backend global teardown cleans up the run's identities even when a test fails. Global setup removes leftover test identities older than 1 hour.
- [ ] `docs/readiness/E2E_COVERAGE.md` gains a backend section: how to start the stack (`npx supabase start --workdir e2e`), run `npm run test:e2e:all`, read captures and Mailpit, and run the identity tool.
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes

## Checks

- e2e_full

## Must not change

- The existing public specs and their isolation guard.
- Application behaviour. This ticket adds test infrastructure only.

## Decisions

- Owner decision D4: local Supabase in Docker, seeded from the owner's read-only schema-only dump.
  - The dump was not available (the owner was asleep), so the lead reconstructed the base schema from the application code (decision A3 in `docs/readiness/AUTONOMOUS_DECISIONS.md`): `e2e/supabase/migrations/20260101_reconstructed_baseline.sql`, with the evidence in `e2e/supabase/BASELINE_NOTES.md`. Use it as the schema and do not edit it in this ticket; the owner's dump replaces it later.
  - Done before this run: the lead prepared `e2e/supabase/` for Supabase CLI 3.6.0, which uses `config.jsonc` (not `config.toml`). API `http://127.0.0.1:55421`, database 55422, Mailpit `http://127.0.0.1:55424`, `project_id = "kicker-news-e2e"`, email confirmations on, site URL `http://127.0.0.1:3301`. Migrations: the reconstructed baseline plus copies of the two repo migrations. Realtime, Storage, Studio, Edge Runtime and Analytics are off.
  - The lead started the stack (`npx supabase@3.6.0 start --workdir e2e`); all migrations applied and every table answers through the local API. Builders cannot pull images. Pin the CLI as `supabase@3.6.0` in scripts so `npx` does not drift to a newer version.
  - The workflow's e2e commands already point at `npm run test:e2e:all` (full) and `npm run test:e2e:all -- {specs}` (targeted), so this run's browser checks use that script.
- The e2e project lives in `e2e/supabase/`, never in `supabase/`, so it cannot be confused with a production-linked project.

## Relevant files

- playwright.config.ts
- playwright.all.config.ts
- e2e/global-setup.ts
- e2e/supabase/config.jsonc
- package.json
- .gitignore
- docs/readiness/E2E_COVERAGE.md

## Security

- Every write goes to the loopback stack.
- The test identity pattern is enforced in code.
- No production credentials are read.
- Captures stay on disk under a gitignored folder.

## Out of scope

- Sign-up with email confirmation (ticket 14).
- The newsletter journey (ticket 16).
