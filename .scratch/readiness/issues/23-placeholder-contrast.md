# 23: Readable placeholder text in every form

**What to build:** Milestone 19's UI review confirmed one major defect: placeholder text in form
fields, for example the sign-in panel's email and password fields on a phone, still uses the
browser's default light grey, below 4.5:1. Ticket 19's approved contrast criterion names
placeholders, so this finishes it. After this change every placeholder reaches 4.5:1 against its
field's background, with no other visual change.

**Blocked by:** 19

**Status:** ready-for-agent

**Risk:** medium

**Size:** tiny

**Milestone:** part of 19

**Before and after:** no

## Acceptance criteria

- [ ] [critical] [ui] Placeholder text in every input and textarea has at least 4.5:1 contrast against its field's background: the sign-in panel (email, password), the newsletter and account settings forms, the feed search, the advertise form and Ask Kicker. Use one global `::placeholder` rule in `app/globals.css` based on an existing token that already passes (for example `var(--text-muted)`); fields on a dark background get their own value that also reaches 4.5:1.
- [ ] A browser test in `e2e/a11y.spec.ts` checks, at 390 px, the sign-in panel's email field and the feed search field. It reads the placeholder colour (`getComputedStyle(field, "::placeholder").color`, or the matching stylesheet rule if that is unsupported) and the field's background colour, computes the contrast ratio and asserts it is at least 4.5.
- [ ] [checks] `npm test` passes

## Must not change

- Field sizes, borders, typography and the text the user types.
- Everything ticket 19 already fixed.

## Decisions

- This finishes ticket 19's approved contrast criterion; no new design choice.

## Constraints

- No new dependencies.

## Relevant files

- app/globals.css
- components/AuthPanel.tsx
- e2e/a11y.spec.ts

## Browser journeys

- e2e/a11y.spec.ts
- e2e/smoke.spec.ts

## UI evidence

- `auth-panel-signin-mobile`: the sign-in panel open at 390 px with empty fields; the placeholders are clearly readable.
- `newsletter-signed-out-mobile`: the newsletter page at 390 px; nothing else changed.
- `home-mobile`: homepage at 390 px; the search field's placeholder is readable and nothing else changed.

## Out of scope

- The optional recommendations from milestone 19's UI review (404 button style, sign-in error styling).
