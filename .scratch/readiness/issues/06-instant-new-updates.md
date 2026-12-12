# 06: Show new stories instantly from the poll

**What to build:** Today, clicking "N new updates" re-fetches every publisher (1.4 s on desktop,
3.1 s on a throttled phone) and silently loses the updates if that request fails. After this
change, the stories the background poll already downloaded are shown immediately with no network
request. Filters, saved stories, ordering and New badges behave exactly as today. Screen-reader
and keyboard users are told about the update and taken to it.

**Blocked by:** 04

**Status:** ready-for-agent

**Risk:** medium

**Size:** medium

**Milestone:** yes (performance: instant updates)

**Before and after:** no

## Acceptance criteria

- [ ] [critical] `NewArticlesPrompt` keeps the article objects for newly detected links from the poll response, not just their links.
  - Clicking the pill merges them into the current list with a pure `mergeNewArticles(current, incoming)` in `lib/news-updates.ts`, and makes no network request.
  - The merge dedupes by normalized link and keeps the existing object when a link is already present.
  - It never removes a current story, because the poll may cover fewer feeds.
  - It returns newest-first with a stable order, using the same comparator as `lib/rss.ts`; a missing date sorts as 0.
- [ ] [critical] After the click:
  - Active search, coverage, category, source and time filters, the saved list and the view mode are unchanged.
  - Exactly the merged new stories show the New badge.
  - The pending and handled sessionStorage keys are consumed and cleared.
  - The handled key is written only once the merge has been applied.
  - If the Saved view was active, the feed switches to All articles.
- [ ] [critical] A detected link counts towards the pill and gets a New badge only if its source had at least one story in the current list and was not reported as unavailable in the current feed status. Other links (a recovered feed) are merged silently, with no count and no badge.
- [ ] A poll whose detected set of normalized links is unchanged triggers no state update in the view (no NewsFeed re-render). The poll's `feedStatus` is applied when its stories are merged.
- [ ] Accessibility:
  - A persistent polite live region announces "N new stories available" when the pill appears and "N new stories added" after the click.
  - After the click, keyboard focus moves to the first new story's link.
  - The pill's visible text is part of its accessible name.
- [ ] The manual Refresh button keeps its current authoritative behaviour (`fresh=1`; it replaces the list), and the pill is disabled while a manual refresh is in flight.
- [ ] Unit tests in `tests/news-updates.test.mjs` cover:
  - merge order and stability;
  - dedupe keeping existing objects;
  - union only (no removals);
  - the recovered-feed rule.

  `e2e/new-updates.spec.ts` covers the following, at desktop and mobile:
  - It routes `/api/news` poll responses to add 3 new fixture stories and triggers a poll (visibilitychange after 30 s, or the existing interval with Playwright's clock).
  - It clicks the pill, asserts the 3 stories are visible with New badges, and asserts zero `/api/news` requests after the click.
  - It checks an active category filter that is preserved.
  - It checks focus on the first new story.
- [ ] The evidence journey (`e2e/ui-evidence.spec.ts`) also captures the states listed under UI evidence.
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes

## Must not change

- The poll interval (180 s), the visibility check (at most once per 30 s) and the one-in-flight guard.
- Article identity (normalized link), deduplication and the API response shape.
- Manual Refresh semantics.

## Decisions

- Merge client-side (a union) instead of re-fetching. A manual Refresh or a page reload remains the way to drop stories that have left the feeds.

## Relevant files

- components/NewArticlesPrompt.tsx
- components/AppShell.tsx
- components/PublicNewsView.tsx
- components/DashboardView.tsx
- components/NewsFeed.tsx
- lib/news-updates.ts
- lib/news-client.ts
- tests/news-updates.test.mjs
- e2e/new-updates.spec.ts
- e2e/ui-evidence.spec.ts

## Verification

- The lead re-runs `node scripts/measure-readiness.mjs` after the run. Targets: pill click to visible under 200 ms on desktop, and no request after the click.

## Browser journeys

- e2e/new-updates.spec.ts
- e2e/smoke.spec.ts

## UI evidence

- `pill-visible-desktop` (1440x900): header shows "3 new updates" pill; the feed is unchanged below it
- `pill-clicked-desktop` (1440x900): immediately after clicking; the 3 new stories are at the top with New badges, the pill is gone, and the focused story is visible
- `pill-clicked-filtered-mobile` (390x844): with a category filter active, after clicking; the filter is still applied and the matching new stories show New badges
- `pill-visible-mobile` (390x844): the mobile header pill is fully visible and tappable (at least 44 px tall)

## Out of scope

- Server caching and CDN behaviour of `/api/news` (ticket 08).
- Filtering performance (ticket 07).
