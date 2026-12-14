# Kicker News final local closeout

**Goal:** close the last practical security gaps, the minor UI findings and the privacy page's
accuracy, verify the real local development experience, and prepare the production rollout.
Work continues on the local branch `readiness/product-hardening` from 88ba78c. It builds on
tickets 01–46 and preserves their verified behaviour and evidence.

## Decisions (owner's brief, 2026-12-14)

- Nothing is pushed, merged or deployed. No production data or settings change, no real email,
  no paid API calls, no paid services.
- The owner accepts the 522 KB homepage and the remaining slow-phone limitations. No further
  general performance work.
- The owner accepts the round 2 release gate's review-coverage gap only for the 73
  machine-generated measurement files under `docs/readiness/evidence/round2/`. They are
  preserved. This is not a general relaxation of review coverage.
- Security: implement straightforward, compatible fixes. A change that needs a substantial
  authentication redesign is documented and stopped before it is built. Material risks are
  explained to the owner, never accepted on the owner's behalf.
- Rate limiting stays fail-closed in production for every existing scope.
- The UI keeps its existing visual design.
- The privacy page states only what the code does. Retention periods, legal commitments and
  business policies are the owner's decisions and are listed for the owner, not invented.
- Lead decisions made without the owner are recorded in `docs/readiness/AUTONOMOUS_DECISIONS.md`
  (series B), each with how to undo it.

## Tickets

- 47: security closeout (Sentry tunnel, Secure cookies, outage wording, recovery account
  context; HttpOnly and script-src evaluated and documented).
- 48: the privacy page matches the code.
- 49: final minor UI polish (five findings from the round 2 release gate).

After the tickets: local development verification by the lead, the rollout walkthrough, the
marketing preparation, and one release gate scoped to 88ba78c.

## Out of scope

- HttpOnly session cookies and a nonce-based `script-src` (both need an architecture change; see
  ticket 47's decisions).
- The UI review's recommendations that were not in the owner's list (metadata size, save-button
  size, account page headings).
- Any change to newsletter selection, sending or scheduling.
