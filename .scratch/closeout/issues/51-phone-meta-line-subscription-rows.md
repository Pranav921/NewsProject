# 51: Phone story rows keep the coverage label on the meta line when a story needs a subscription

**What to build:** A fix for one defect that the UI review of ticket 49 confirmed (run 20261214-125825, finding UI1), against ticket 49's approved first criterion: "The coverage label fits on the meta line at 390 px for the fixture's stories."

Ticket 49 removed the duplicate time from phone story rows. The ticket 49 changes are still uncommitted in the working tree; this ticket builds on them.

On the homepage at 390 px, the three New York Times rows still wrap: "Central bank holds rates steady", "Harbor freight volumes rise" and "Small firms report easier access". The "Subscription required" badge takes so much width that the coverage label ("World news") drops to a second meta line (`components/NewsCard.tsx`, phone rows).

**Blocked by:** 49 (its changes are in the working tree)

**Status:** done
<!-- Approved by the owner on 2026-12-14 (commit once every verification passes). Verified with tickets 49 and 51 together by the closeout release gate, run 20261214-133919: unit tests, lint, build and the full browser suite passed; the UI review found no defects; every criterion on this code was met. -->

**Risk:** medium

**Size:** medium

**Milestone:** no

**Before and after:** no

## Acceptance criteria

- [ ] [critical] [ui] At 390 px, every story row in the fixture keeps its source, category and coverage label on one meta line, including the rows whose story needs a subscription.
- [ ] [critical] The "Subscription required" badge stays visible on those rows at every width, with the same text, colours and accessible name. Below `md` it may move off the meta line, for example onto its own line under the headline.
- [ ] Tablet and desktop rows (`md` and up) are unchanged, and so is everything ticket 49 settled: each phone row shows its time once.
- [ ] A browser test at 390 px checks a subscription-required row from the fixture: its coverage label sits on the same line as its source name, and the badge is visible.
- [ ] [checks] `npm run lint` passes

## UI evidence

- `home-mobile`: homepage at 390 px. The New York Times rows keep source, category and coverage label on one line, the badge is still visible, and each row shows its time once.
- `home-desktop`: homepage at 1440 px. Story rows look as before, including the badge.

## Must not change

- The badge's wording, colours and accessible name, and when it is shown.
- Story content, order, links, save and share actions.
- Everything else ticket 49 changed: the toolbar, the newsletter wording, the phone lead link and the reveal animation.

## Decisions

- The owner's brief (2026-12-14): resolve genuine release-blocking defects and keep the existing visual design. No other UI recommendation is in scope; the save-button height in the lead row (UI2 in the same review) stays out.

## Constraints

- No new dependencies. Do not change `e2e/fixtures/news.json`.

## Browser journeys

- e2e/smoke.spec.ts
- e2e/ui-evidence.spec.ts

## Relevant files

- components/NewsCard.tsx
- components/SubscriptionRequiredBadge.tsx (also used by other cards; change it only in a way that leaves them unchanged)
- components/LeadStoryCard.tsx (uses the badge too; must look the same)
- e2e/smoke.spec.ts
