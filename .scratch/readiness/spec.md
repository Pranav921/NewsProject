# Kicker News product readiness

**Goal:** make Kicker News fast, reliable and safe enough to start acquiring real users. The
change fixes confirmed defects from the readiness audit (`docs/readiness/AUDIT_LEDGER.md`) in
small, independently verified tickets.

## Decisions (approved by the owner's brief, 2026-12-12)

- Work happens on the local branch `readiness/product-hardening`. Nothing is pushed, merged or
  deployed by this work.
- Production behaviour must stay unchanged unless a ticket says otherwise. Production
  environment variables, cron schedules, database schema and data are changed only by the owner.
- Local testing must never send live email to real subscribers or write production analytics.
  `.env.local` currently points at the production Supabase project.
- Prefer simple fixes on existing infrastructure. No new paid services.
- No visual identity changes beyond what an accessibility defect requires.
- Article identity is the normalized `article.link` everywhere.

## Owner decisions (2026-12-12)

- D1: Browser tests use Playwright with `@axe-core/playwright` (dev dependencies), on the
  installed Google Chrome channel.
- D2: Newsletter cadences are Daily and Weekly only, on the existing daily cron. Legacy Hourly and
  Custom rows are treated as Daily in code, with no database change. Each email covers the period
  since the last send, capped at 2 days (daily) or 7 days (weekly), with at most 40 stories plus
  a "see all" link.
- D3: Upgrade `next` (with `eslint-config-next`) to 16.5.x and `@sentry/nextjs` to the latest
  10.x.
- D4: Real end-to-end tests run against a local Supabase in Docker, built from a read-only,
  schema-only dump of production that the owner runs. The lead may start Docker Desktop and use
  the Supabase CLI through npx.

## Constraints

- Next.js 16 with breaking changes from earlier versions (16.5 after ticket 05): read
  `node_modules/next/dist/docs/` before using framework APIs.
- Tests run with `npm test` (Node test runner, mocked services, no network). New tests follow the
  existing harness patterns in `tests/` (for example the vm-based route harness in
  `tests/newsletter-send.test.mjs`).
- No tests or scripts may call the hosted Resend, Supabase, Upstash or Anthropic services. The
  only exception is a local Supabase in Docker on loopback (ticket 13 onwards), guarded in code.

## Out of scope

- Marketing automation and growth tooling.
- Enabling AI Briefing or Ask Kicker, or other dormant features.
- Production deployment, production migrations, environment-variable or cron changes. These are
  documented for the owner instead.

## Milestones

- **Newsletter delivery safety:** tickets 01–03 (milestone ticket 03). Done.
- **Instant updates:** tickets 04–06 (milestone ticket 06).
- **Performance:** tickets 07–08 (milestone ticket 08), ticket 22 (share button name, a fix for milestone 08's UI review, part of 08), and ticket 18 (page weight).
- **Reliability and observability:** tickets 09–12 (milestone ticket 12).
- **Accounts and newsletter signup:** tickets 13–15 (milestone ticket 15). Ticket 13 needs the owner's schema dump.
- **Isolated newsletter verification:** ticket 16 (milestone).
- **Core reading experience:** ticket 17 (milestone).
- **Hardening:** tickets 19–21.

The ticket-to-finding map is in `docs/readiness/AUDIT_LEDGER.md`.
