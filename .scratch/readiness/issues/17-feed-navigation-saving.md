# 17: Saved stories, lead story and sharing that work at every width

**What to build:** Core feed interactions work on phones and tablets, not just wide desktops.

- **Saved stories.** Signed-in readers can open them at every width. Today the toggle exists only
  at 1280 px and above.
- **The lead story.** It is clickable from 640 to 1023 px.
- **The share button.** It has a name, proper menu semantics and keeps focus.
- **"Sign in to save".** It appears where the reader tapped.
- **Saving.** Saving several stories quickly works, and a failed save says so.
- **Preferred source.** It is no longer overwritten during a feed outage.

**Blocked by:** 16

**Status:** ready-for-agent

**Risk:** medium

**Size:** medium

**Milestone:** yes (core reading experience)

**Before and after:** yes

## Acceptance criteria

- [ ] [critical] [ui] A signed-in reader (backend spec `e2e/backend/saved-stories.spec.ts`, run by the full suite `npm run test:e2e:all`) can open Saved stories at 320, 390, 768, 1024 and 1279 px through a visible control in the feed header. A Playwright hit-test (`elementFromPoint` at the control's centre, then a real click) opens the saved list at each width. The Saved empty state's "Browse all" returns to the feed, and the Saved control works again afterwards.
- [ ] [critical] [ui] At 640, 768, 820 and 1000 px, the lead headline is a real link: `elementFromPoint` at its centre resolves to an `<a href>` for the article. At 1024 px and above, "Read article" still works.
<!-- The accessible name and the lead clickability were done earlier: ticket 22 (share name) and ticket 08's retry (lead hit-test in e2e/smoke.spec.ts). Keep them passing; the rest of these criteria remains. -->
- [ ] [ui] The share trigger has an accessible name ("Share: <headline>"), `aria-haspopup` and `aria-expanded`. The menu uses `role="menu"` with `menuitem` children and supports arrow keys and Escape. Focus returns to the trigger on close. On the lead story the share tray's icons have at least 3:1 contrast, and the tray is not clipped at 768–1023 px. A copy-link failure shows "Couldn't copy link".
- [ ] [ui] Tapping Save while signed out shows the sign-in prompt next to the tapped story (or scrolls it into view with focus). Opening the auth panel scrolls it into view and focuses the first field.
- [ ] Saves are locked per article, not globally: three quick taps on different stories save all three. A failed save reverts that story and shows a visible message. A failed logout shows an error in the account menu. Unit tests cover the per-article lock and the failure message.
- [ ] [critical] A preferred source that is missing from the current feed is shown as "All Sources" for display only. It is never written back unless the reader changes the filter. Only one representation of "All Sources" is stored. Unit tests cover an outage that removes the preferred source, then its recovery.
- [ ] [ui] The "N stories · M sources" counter is visible beside the filters at every width from 320 to 1440 px, including 768–1279 px (KN-59).
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes

## Checks

- e2e_full

## Must not change

- Filters, the new-updates pill behaviour from ticket 06, pagination and dedupe.
- The visual identity and the layout at 1280 px and above.

## Relevant files

- components/NewsFeed.tsx
- components/LeadStoryCard.tsx
- components/NewsCard.tsx
- components/ShareArticleButton.tsx
- components/PublicNewsView.tsx
- components/UserMenu.tsx

## Browser journeys

- e2e/smoke.spec.ts
- e2e/a11y.spec.ts
- e2e/new-updates.spec.ts

## UI evidence

- `saved-open-mobile`: Saved stories open at 390 px for a signed-in fixture user with 2 saved stories.
- `saved-control-tablet`: feed header at 768 px, showing the visible Saved control.
- `lead-tablet`: lead story at 820 px, with the headline link focus ring visible after Tab.
- `share-menu-open-mobile`: the share menu open on a card at 390 px.
- `lead-share-tray-tablet`: the lead share tray open at 820 px, unclipped.
- `signin-to-save-mobile`: at 390 px, after a signed-out Save tap on the fifth story, the prompt is visible in the viewport.

## Out of scope

- A dedicated saved-stories page.
- Account page redesign.
