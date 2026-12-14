# 29: Repository hygiene and the Sentry enable rule

**What to build:** A read-only audit (2026-12-13) found stale and contradictory documentation, a personal email address in a tracked doc, one test fixture that trips the secret scanner, and one small Sentry inconsistency in code. Every item below names the file and what is true in the code today. Verify each against the code before changing it, and do not copy wording that contradicts the code. This part fixes the personal email address, the key-shaped fixture and the Sentry enable rule in code.

**Blocked by:** 26, 28 (and runs after 37, 38, 39 and 40, so the documents describe the final code)

**Status:** ready-for-agent

**Risk:** medium

**Size:** medium

**Milestone:** no

**Before and after:** no

## Acceptance criteria

- [ ] [critical] No tracked file contains a personal email address. The one known case is the
  "Commit author configuration" line in `docs/AI_EDITORIAL_REVIEW.md` (about line 173); replace
  it with the GitHub account name `Pranav921` and "address omitted". `latest@kicker.news`,
  `example.com` fixtures and the commented Supabase template placeholders stay.
  `tests/security-hardening.test.mjs` switches its `example.co.uk` fixture to `example.com`.
- [ ] [critical] `tests/ask-eval.test.mjs` uses `"ask-eval-SENTINEL-not-a-real-key"` instead of
  its key-shaped fixture (about line 72). Every assertion is unchanged, including the `SENTINEL`
  absence checks. `python "C:/Users/prana/.claude/skills/efficient-dev/cycle.py" --scan-secrets`
  reports no hit in `tests/`. No value is assembled at run time to look like a real key, and the
  scanner is not changed or allowlisted.
- [ ] Code: `getSentryEnabled()` in `lib/sentry.ts` and the three Sentry init files agree on
  which variable enables Sentry, so setting only `SENTRY_DSN` can no longer turn on check-ins
  while the SDK is not initialised. Choose `NEXT_PUBLIC_SENTRY_DSN`, which the inits already
  read. The inert `automaticVercelMonitors` option in `next.config.ts` is removed. `README.md`
  and `.env.example` describe `SENTRY_DSN` accurately. Unit tests cover the enable rule.
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes

## Must not change


- `app/privacy/page.tsx` (corrections are proposed to the owner in
  `docs/readiness/PRIVACY_REVIEW.md`, not applied).
- Git history: no rewrites.
- Runtime behaviour other than the Sentry enable rule.

## Decisions


- Owner's brief, section 6. Lead decision B4: privacy wording is proposed, not changed, because
  it is the owner's legal statement and some answers (retention, whether AI is on) are theirs.
- Answer to the builder's question in run 20261214-001451 (2026-12-14): yes. The builder cannot edit `.env.example`, so the lead adds the exact line it proposed, `# NEXT_PUBLIC_SENTRY_DSN turns Sentry on. SENTRY_DSN is not used by the app and does not enable it.`, directly under `# Optional observability`, before the rerun. The builder leaves `.env.example` alone; the review covers the line as part of this ticket's change.
- Ticket 29 was split into 29, 41 and 42 on 2026-12-14 because the workflow flagged it as too big for one run (21 relevant files). The criteria are unchanged, only regrouped.

## Relevant files

- docs/AI_EDITORIAL_REVIEW.md
- tests/security-hardening.test.mjs
- tests/ask-eval.test.mjs
- lib/sentry.ts
- instrumentation-client.ts
- sentry.server.config.ts
- sentry.edge.config.ts
- next.config.ts
- README.md
- .env.example

## Out of scope


- Rewriting git history to remove the author address from old commits.
- Turning analytics on or changing the privacy page.
