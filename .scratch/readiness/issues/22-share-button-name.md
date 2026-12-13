# 22: Name the share buttons

**What to build:** Ticket 08's milestone UI review confirmed a major accessibility defect that
predates it (audit KN-24): the share button on the lead card and on every story card contains only
an icon and has no accessible name, so screen readers announce "button". After this change each
share trigger is announced as "Share: <headline>". This is the first part of ticket 17's
already-approved share criterion; the rest of that criterion stays in ticket 17.

**Blocked by:** 08

**Status:** ready-for-agent

**Risk:** medium

**Size:** tiny

**Milestone:** part of 08

**Before and after:** no

## Acceptance criteria

- [ ] [critical] The share trigger in `components/ShareArticleButton.tsx` has the accessible name `Share: <article title>` (for example `aria-label={`Share: ${article.title}`}`) wherever it is used: the lead card and the story cards, at every width. It keeps `aria-haspopup="menu"` and `aria-expanded`.
- [ ] The `"button-name"` entry (KN-24) is removed from `KNOWN_VIOLATIONS` in `e2e/a11y.spec.ts`, and that spec passes at 390 and 1440 px.
- [ ] An e2e test opens `/` and finds the lead story's share trigger with `getByRole("button", { name: "Share: <lead headline>" })`, and a story card's share trigger by its headline in the same way, using headlines from `e2e/fixtures/news.json`.
- [ ] [ui] No capture in the UI evidence manifest records a `button-name` axe violation.
- [ ] [checks] `npm test` passes

## Must not change

- What the share button does: the desktop share menu, native share or copy link on phones, the copy confirmation, and the analytics events.
- The look of the button and the menu at every width.

## Decisions

- The name follows ticket 17's approved wording: "Share: <headline>".

## Constraints

- No new dependencies.

## Relevant files

- components/ShareArticleButton.tsx
- e2e/a11y.spec.ts

## Browser journeys

- e2e/a11y.spec.ts
- e2e/smoke.spec.ts

## UI evidence

- `home-desktop`: homepage at 1440 px; the manifest's axe results include no `button-name` violation.
- `home-tablet`: homepage at 820 px; no `button-name` violation, lead story clickable and unchanged.
- `home-mobile`: homepage at 390 px; no `button-name` violation, cards unchanged.

## Out of scope

- The rest of ticket 17's share criterion: menu roles and keyboard support, focus return, the lead share tray's contrast and clipping, and the copy-failure message.
- The other accessibility findings (contrast KN-27, the frequency label KN-28, the tablet result counter KN-59); they are planned in tickets 19, 15 and 17.
