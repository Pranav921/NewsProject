# 07: Responsive filtering and hydration-safe dates

**What to build:** Typing in search or changing a filter currently blocks the page: 120 ms per
keystroke on desktop, and 1.2 s per keystroke and 2.6 s per category change on a throttled phone.
Separately, every visitor outside UTC triggers a React hydration error (#418, confirmed in
production), because card dates are formatted in the server's time zone. After this change the
controls respond immediately, the list follows at lower priority, and server and client render
identical dates.

**Blocked by:** 06

**Status:** ready-for-agent

**Risk:** medium

**Size:** medium

**Milestone:** no

**Before and after:** no

## Acceptance criteria

- [ ] [critical] Article dates render identically on the server and in any browser time zone. All formatters in `lib/news-presentation.ts` use an explicit `timeZone: "America/New_York"`, and the visible text says "ET" where a time is shown. An e2e test with Playwright `timezoneId: "America/Los_Angeles"` and another with `"Asia/Tokyo"` loads `/` and records no hydration error or page error.
- [ ] [critical] Search, coverage, category, source and time filter updates are non-blocking. The input or select value updates in the urgent render; the filtered list follows with `useDeferredValue` or `startTransition`. Results stay correct: an e2e test types a query, changes a category and clears filters, and checks the visible cards match the expected fixture subset at each step.
- [ ] The per-render cost of the list is reduced:
  - `Intl.DateTimeFormat` instances are created once per formatter at module scope, not per card or per render.
  - The lead story is found with a single linear scan of the already newest-first list, not a sort (`getLeadArticle` keeps the same result: the newest breaking story, else the newest story).
  - `NewsList`, `NewsCard` and `LeadStoryCard` are memoized with stable props, so cards whose article and flags are unchanged do not re-render.
- [ ] Unit tests cover:
  - `getLeadArticle` parity with the previous implementation on mixed, undated and breaking lists;
  - date formatting that does not depend on the process time zone (run with two different `TZ` values or explicit checks).
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes

## Must not change

- Which stories match each filter combination, ordering, pagination (30 at a time; reset on filter change), counts, and the empty states.
- Visual design apart from the "ET" time-zone label.

## Decisions

- Show times in Eastern Time, labelled "ET", the same zone the newsletter uses. Rendering local time only after hydration would cause a visible flash and an extra render.

## Constraints

- No new dependencies.

## Relevant files

- lib/news-presentation.ts
- components/NewsFeed.tsx
- components/NewsList.tsx
- components/NewsCard.tsx
- components/LeadStoryCard.tsx
- tests/news-presentation.test.mjs
- e2e/filters.spec.ts
- e2e/hydration.spec.ts

## Verification

- The lead re-runs `node scripts/measure-readiness.mjs`, desktop and `MOBILE=1`, after the run.
- Targets:
  - desktop: search keystroke median ≤ 50 ms and category change ≤ 100 ms;
  - mobile at 4× CPU: search median ≤ 100 ms and category ≤ 250 ms.

## Browser journeys

- e2e/filters.spec.ts
- e2e/hydration.spec.ts
- e2e/smoke.spec.ts

## Out of scope

- Collapsing the separate mobile and desktop card trees into one (a larger layout change).
- Server caching (ticket 08).
