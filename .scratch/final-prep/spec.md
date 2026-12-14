# Kicker News final optimization and production preparation

**Goal:** finish every remaining piece of local engineering work, so that the next phase is mainly
production configuration, deployment and verification with real users. Work continues on the
local branch `readiness/product-hardening`. It builds on tickets 01–25
(`.scratch/readiness/issues/`) and preserves their verified behaviour and evidence.

## Decisions (owner's brief, 2026-12-13)

- Nothing is pushed, merged or deployed. Production data, environment variables, cron schedules,
  Redis keys and settings are changed only by the owner.
- No live email, paid AI calls, paid services or major architectural changes.
- Performance work must show measured evidence before and after, taken with the same harness as
  the first round (`scripts/measure-readiness.mjs`). Prefer what users feel over meeting numbers.
- D5 (shared news cache): the owner approves local implementation on the existing Upstash
  infrastructure, if the evidence justifies it. Tests use mocked boundaries or local
  infrastructure, never production Redis. If the evidence does not justify it, document why.
- D7 (advertising inquiries): replace the inquiry form, which discards its submissions, with a
  simple contact method using the existing business address `latest@kicker.news`. No new backend.
  The interface must never say an inquiry was sent.
- Ordinary local development must be safe by default. Production credentials in `.env.local` are
  never loaded by the default development command, by tests or by local scripts. `.env.local`
  itself is never read, printed, moved or rewritten.
- The reconstructed schema (`e2e/supabase/migrations/20260101_reconstructed_baseline.sql`) stays
  clearly labelled until the owner supplies the real schema dump.
- Terminology: "Sign in" and "Sign out" everywhere in the interface.
- Lead decisions made without the owner are recorded in `docs/readiness/AUTONOMOUS_DECISIONS.md`
  (series B), each with how to undo it.

## Constraints

- Next.js 16.5 has breaking changes from earlier versions. Read `node_modules/next/dist/docs/`
  before using framework APIs.
- Unit tests: `npm test` (Node test runner, mocked services, no network). Browser tests:
  `npm run test:e2e:all` against the local Supabase stack in Docker
  (`npx supabase@3.6.0 start --workdir e2e`).
- No tests or scripts may call the hosted Supabase, Resend, Upstash, Anthropic or Sentry services.
- Never read, print or copy real `.env` files or credentials.
- No new npm dependencies unless a ticket's `## Dependencies` names them.

## Milestones

- 27 (UI polish and the advertising contact path) and 37 (one story list): each runs the full
  browser suite and the
  independent UI review.
- The feature ends with a release gate:
  `cycle.py --review-only --base origin/main --release --spec .scratch/final-prep/release.md`.

## Out of scope

- Marketing automation, publishing promotional content, social accounts and outreach.
- Changing production configuration, data or Redis keys; any real email send.
