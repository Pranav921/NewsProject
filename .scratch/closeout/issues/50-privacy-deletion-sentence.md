# 50: The privacy page's deletion sentence names what expires on its own

**What to build:** A confirmed defect against ticket 48's approved criterion AC1 ("every statement on `/privacy` is supported by the code"), found by the lead after ticket 48's READY run (commit 095e1eb). The "Deleting your data" section says: "We do not currently delete this data on a fixed schedule. We keep it until you ask us to delete it." "This data" covers everything above it on the page, and part of it does expire on its own:
- **Ask Kicker answers** are cached in Upstash with an expiry: the page's own AI section says "until the cache entry expires" (`lib/ai/ask-store.ts` `SET … EX`).
- **Briefings** are cached with an expiry (`lib/ai/briefing-store.ts` `SET … EX`).
- **Rate-limit counters** expire with their window (`@upstash/ratelimit`).
- **Error reports** are kept by Sentry under the Sentry account's own retention settings, not by the app.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

**Risk:** low

**Size:** tiny

**Milestone:** no

**Before and after:** no

## Acceptance criteria

- [ ] In `app/privacy/page.tsx`, the "Deleting your data" section's first paragraph says the following, in plain language:
  - account, saved-story, newsletter and email-event records are not deleted on a fixed schedule, and are kept until the reader asks for deletion;
  - cached AI answers and briefings, and rate-limit counters, expire on their own;
  - error reports are kept by Sentry under the retention settings of the site's Sentry account.

  No time period is stated. Nothing else on the page changes.
- [ ] [critical] [checks] `npm test` passes

## Must not change

- Every other sentence of `/privacy`, the contact address and `docs/readiness/PRIVACY_DECISIONS.md`.

## Relevant files

- app/privacy/page.tsx
