# 16: The full newsletter journey, end to end, against the isolated backend

**What to build:** One browser test proves the whole newsletter experience on the isolated
backend from ticket 13, after the auth (14) and signup (15) fixes. A disposable reader signs in, chooses preferences, receives a newsletter
through the capture seam and follows its links. They change preferences, unsubscribe and
resubscribe, and finally everything they created is removed.

The journey must hold to the product's real promises. A defect it reveals is reported in the run
summary, not fixed here.

**Blocked by:** 15

**Status:** ready-for-agent

**Risk:** medium

**Size:** medium

**Milestone:** yes (isolated newsletter verification)

**Before and after:** no

## Acceptance criteria

- [ ] [critical] `e2e/backend/newsletter-journey.spec.ts` covers, with a unique identity `kicker-e2e+<run-id>@example.test`:
  1. Create a confirmed user through the local admin API, with the fixture news feed.
  2. Sign in through the UI.
  3. Open `/newsletter` and subscribe Weekly. Set the email format to compact (in account settings if `/newsletter` has no format control).
  4. Reload and confirm the preferences persisted, through the UI and the database.
  5. Trigger `/api/send-newsletter?email=<identity>` with the run's local cron secret. Assert exactly one captured request, which:
     - is addressed only to the identity;
     - has the weekly subject;
     - contains at most 40 stories;
     - has `List-Unsubscribe` and `List-Unsubscribe-Post` headers;
     - has HTML under 100,000 bytes, with the unsubscribe link inside it.
  6. Open a captured tracked article link. Assert a redirect to that article and exactly one click row for the send log.
  7. Open a tampered tracked link (a foreign URL). Assert a redirect to the homepage and no new click row.
  8. Trigger a second send the same day. Assert no second capture.
  9. Change the preference to Daily in account settings and confirm it persisted.
  10. Open the unsubscribe link. Assert the confirmation page changed nothing; confirm; assert `is_active=false`.
  11. Resubscribe. Assert the format is still compact.
  12. Run the identity cleanup. Assert zero rows remain for the identity.
- [ ] [critical] The spec records the captured email HTML, the captured request headers (with the API key header redacted) and a screenshot of each journey step under `ui-evidence/newsletter-journey/`. It records the step timings in `ui-evidence/manifest.json` captures with `journey: "newsletter"`.
- [ ] `docs/readiness/NEWSLETTER_VERIFICATION.md` covers:
  - each journey step and what it proves;
  - how to run it and read the captures;
  - what it does not prove: real inbox delivery, spam placement, provider DNS (SPF, DKIM, DMARC), Gmail clipping in the real client, and production data;
  - a staged production plan for the one approved test account, with each step marked "needs owner approval".
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes

## Checks

- e2e_full

## Must not change

- Application behaviour. This ticket adds a test and documentation only.

## Relevant files

- e2e/backend/
- scripts/e2e-identity.mjs
- docs/readiness/NEWSLETTER_VERIFICATION.md
- docs/readiness/E2E_COVERAGE.md

## Browser journeys

- e2e/smoke.spec.ts

## Security

- Captures and screenshots contain only the synthetic identity.
- The API key header is redacted in saved evidence.

## Out of scope

- Fixing defects the journey reveals: each becomes a follow-up ticket.
- Production verification.
