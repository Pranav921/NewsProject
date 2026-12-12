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

## Constraints

- Next.js 16.2 with breaking changes from earlier versions: read `node_modules/next/dist/docs/`
  before using framework APIs.
- Tests run with `npm test` (Node test runner, mocked services, no network). New tests follow the
  existing harness patterns in `tests/` (for example the vm-based route harness in
  `tests/newsletter-send.test.mjs`).
- No tests or scripts may call Resend, Supabase, Upstash or Anthropic for real.

## Out of scope

- Marketing automation and growth tooling.
- Enabling AI Briefing or Ask Kicker, or other dormant features.
- Production deployment, production migrations, environment-variable or cron changes. These are
  documented for the owner instead.

## Milestones

- **Newsletter delivery safety:** tickets 01–02.
- Later milestones (performance, newsletter semantics, journeys, accessibility, security) are
  planned in `docs/readiness/AUDIT_LEDGER.md`. Their tickets are added here once the owner
  answers the open decisions (frequencies, browser tooling, isolated database, dependency
  upgrades).
