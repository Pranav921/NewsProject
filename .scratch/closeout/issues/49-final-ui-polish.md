# 49: Final minor UI polish: one timestamp per phone row, an even desktop filter bar, honest newsletter wording, a full-size phone lead link, no repeated entrance animations

**What to build:** The five minor UI findings the owner chose from the round 2 release gate (run 20261214-023447, UI review UI1 and UI2; the newsletter wording; earlier review notes). All are fixed in one batch, keeping the existing visual design.

1. **UI1:** below the `md` breakpoint each story row shows its date and time twice: in the left rail and again in the meta line. The second copy pushes the coverage label onto a second line (`components/NewsCard.tsx`, phone rows on home, filtered, pill-clicked and saved views).
2. **UI2:** at 1440 px the Grid/List toggle wraps alone onto a second row under the first select, and the search box and story counts sit at different heights beside the two rows (homepage toolbar).
3. **Newsletter wording.**
   - `/newsletter` is headed "A cleaner way to catch the day's top stories". The body says Daily sends recent stories and Weekly sends top stories from your sources.
   - In `components/AccountSettings.tsx` the article mode "All missed articles" promises every missed article. The sender actually takes recent stories not already sent, up to `NEWSLETTER_ARTICLE_LIMIT` (40), from what the feeds list at send time, with a "See the latest headlines" link when more were available.
   - The amber note "newsletters will use all missed articles until…" repeats that claim.
4. **Phone lead link:** a lead story that is not breaking renders a smaller "Read article" action on phones than a breaking lead does (`components/LeadStoryCard.tsx`). The browser fixture's lead is breaking, so this path is untested.
5. **Repeated animations:** `components/NewsList.tsx` marks the first 30 stories as entering on mount. A later "Show more stories" or pill update can mark cards that are already on screen as entering again, so they replay their entrance animation.

**Blocked by:** 48

**Status:** done
<!-- Approved by the owner on 2026-12-14 (commit once every verification passes). Verified with tickets 49 and 51 together by the closeout release gate, run 20261214-133919: unit tests, lint, build and the full browser suite passed; the UI review found no defects; every criterion on this code was met. -->

**Risk:** medium

**Size:** medium

**Milestone:** no

**Before and after:** no

## Acceptance criteria

- [ ] [critical] [ui] At phone widths (below `md`), each story row states its date and time once, both visually and to screen readers. The coverage label fits on the meta line at 390 px for the fixture's stories. Tablet and desktop rows are unchanged.
- [ ] [ui] At 1440 px the homepage toolbar lays out evenly: both toggles sit on one row, or a deliberate second row aligns search and the counts. Nothing overlaps or wraps alone, and 1024 px, 820 px and 390 px still lay out without overflow.
- [ ] [critical] The newsletter wording describes what the sender does, as implemented in `lib/newsletter.ts`:
  - the `/newsletter` heading matches its body, covering Daily's recent stories and Weekly's top stories;
  - the article mode's label, description and amber note no longer promise "all" missed articles: they say recent stories you have not been sent yet, up to 40 per email, as the code does;
  - the stored value `all_missed` and the API stay unchanged;
  - existing unit or browser assertions on the old wording are updated, and one asserts the new label.
- [ ] [critical] On a phone (390 px) a lead story that is not breaking has a "Read article" action with a tap target at least 44 px tall, the same as a breaking lead's. A browser test renders a non-breaking lead at 390 px and measures it. Use a fixture variant or route interception in the test, never a change to the shared fixture's existing stories.
- [ ] [critical] Revealing more stories ("Show more stories", or new stories arriving through the pill) animates only the cards that were not on screen, once. Cards already shown never replay their entrance animation, and reduced motion still shows none. A unit or browser test checks that after "Show more stories" the previously shown cards are not marked as entering.
- [ ] [ui] The changes keep the existing visual design: type, colours, spacing scale and card layout. Only the five findings change.
- [ ] `e2e/ui-evidence.spec.ts` captures the states listed under UI evidence.
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes

## UI evidence

- `home-mobile`: homepage at 390 px; each story row shows its time once, and the coverage label stays on the meta line
- `home-desktop`: homepage at 1440 px; the toolbar's selects, toggles, search and counts lay out evenly with no lone wrapped control
- `newsletter-signed-out-mobile`: `/newsletter` at 390 px, signed out; the heading matches the Daily/Weekly description below it
- `account-newsletter-desktop`: account page at 1440 px with the newsletter article-mode options visible; the first option's label and description promise recent unsent stories up to 40, not "all missed articles"
- `lead-nonbreaking-mobile`: homepage at 390 px with a non-breaking lead story; its "Read article" action is a full-size tap target (record its measured height)
- `more-stories-revealed-mobile`: homepage at 390 px right after "Show more stories"; earlier cards are in place, newly revealed cards below them

## Must not change

- Newsletter selection, sending, scheduling and the stored settings values.
- The story cards' content, order, links, save and share actions.
- The new-stories pill behaviour and its performance work (tickets 36, 37, 39).
- Everything ticket 27 and ticket 39 settled for the lead story: the "Read article" label, headline link and touch targets.

## Decisions

- The owner's brief (2026-12-14): batch these five into one ticket and keep the existing visual design. The UI review's other recommendations (metadata size, save-button size, account headings) are out of scope.

## Constraints

- No new dependencies.

## Checks

- e2e_full

## Browser journeys

- e2e/smoke.spec.ts
- e2e/filters.spec.ts
- e2e/new-updates.spec.ts
- e2e/newsletter-signup.spec.ts
- e2e/ui-evidence.spec.ts

## Relevant files

- components/NewsCard.tsx
- components/LeadStoryCard.tsx
- components/NewsList.tsx
- components/NewsFeed.tsx
- components/AccountSettings.tsx
- app/newsletter/page.tsx
- lib/newsletter.ts
- e2e/smoke.spec.ts
- e2e/ui-evidence.spec.ts
