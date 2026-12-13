# 24: The last phone controls under 44 px

**What to build:** Milestone 19's final verification confirmed controls that still miss ticket
19's approved criterion (AC2: interactive controls on phones, 390 px, have hit areas of at least
44×44 px). The browser test never opened the views they live in:

- the alert dialog's close button in `components/NewsFeed.tsx` (`min-h-10 min-w-10`, 40×40 px);
- the alerts panel's "Edit / manage" link in `components/NewsFeed.tsx` (around line 508, `min-h-10`);
- the sponsor card's call-to-action link in `components/InFeedSponsorCard.tsx` (`min-h-10`);
- the sign-in panel's "Log in" and "Sign up" tabs in `components/AuthPanel.tsx` (UI review, minor).

After this change each gets the existing `hit-target` class (or an equivalent 44 px minimum), with
no visible change.

**Blocked by:** 23

**Status:** ready-for-agent

**Risk:** medium

**Size:** tiny

**Milestone:** part of 19

**Before and after:** no

## Acceptance criteria

- [ ] [critical] At 390 px, the four controls listed above have hit areas of at least 44×44 px, using the existing `hit-target` class from `app/globals.css` (or an equivalent minimum size), and look the same as before.
- [ ] The phone hit-area test in `e2e/a11y.spec.ts` ("phone controls have 44px hit areas") also covers the sign-in panel's tabs (open the panel first) and the sponsor card link when it is rendered. The alert dialog and alerts panel need a signed-in reader with alert keywords; if the public harness cannot open them, a unit or component-level check of their class names is enough.
- [ ] [checks] `npm test` passes

## Must not change

- The look of these controls and everything tickets 19 and 23 fixed.

## Decisions

- Finishes ticket 19's approved AC2; no new design choice.

## Constraints

- No new dependencies.

## Relevant files

- components/NewsFeed.tsx
- components/InFeedSponsorCard.tsx
- components/AuthPanel.tsx
- e2e/a11y.spec.ts

## Browser journeys

- e2e/a11y.spec.ts
- e2e/smoke.spec.ts

## UI evidence

- `auth-panel-signin-mobile`: the sign-in panel at 390 px; the tabs look unchanged.
- `card-touch-targets-mobile`: cards at 390 px with hit areas outlined; nothing else changed.
- `home-mobile`: homepage at 390 px; unchanged.

## Out of scope

- The optional recommendations (404 button style, lead share tray placement).
