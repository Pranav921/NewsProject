# 37: One story list for every width, with search usable while the page loads

**What to build:** Round 2 profiling (`docs/readiness/evidence/round2/PROFILE_FINDINGS.md`) found
three structural costs:

1. **The same 30 stories are rendered twice.** `NewsList` renders a phone list (121 KB of markup)
   and a desktop list (118 KB), and CSS hides one. That doubles the HTML (homepage 654 KB), the
   DOM, and the hydration work (about 150 of the cards' 300 fibers belong to the hidden list),
   and every filter change builds both.
2. **The first keystroke during load waits about 3 s, then takes about 3 s.** A key typed before
   hydration finishes forces React to hydrate the whole tree synchronously, because nothing
   separates the search box from the 60 cards. Phone p95 for keystrokes is 1.5–1.8 s for this
   reason.
3. **Filter changes remount cards.** Each change rebuilds up to 60 cards, twice, with an entrance
   animation. DOM creation dominates the 179 ms to the next frame.

After this change there is one card list whose layout adapts with CSS. The story list sits in its
own Suspense boundary, so the header, search and filters hydrate and respond first. Cards that
stay visible across a filter change keep their DOM.

**Blocked by:** 27, 36

**Status:** ready-for-agent

**Risk:** medium

**Size:** medium

**Milestone:** yes

**Before and after:** yes

## Acceptance criteria

- [ ] [critical] The homepage renders each story card once. One list serves every width, with
  layout differences done in CSS (container or media queries). The phone, tablet and desktop
  card designs look as they do today, including:
  - ticket 27's lead "Read article" link;
  - the 44 px targets;
  - save and share controls;
  - "Subscription required" badges;
  - images;
  - counts.

  The served homepage HTML is at least 100 KB smaller than before on the same fixture feed
  (unit or browser test comparing the count of card roots, plus the lead's measurement).
- [ ] [critical] The story list renders inside its own `<Suspense>` boundary (or an equivalent
  React 19 mechanism), separate from the header, search box and filters. A key typed into search
  before the list finishes hydrating is handled without first hydrating the list. Typed text is
  never lost, and filtering applies once the list is ready. Read `node_modules/next/dist/docs/`
  and the React 19 notes on selective hydration first.
- [ ] Changing a filter does not remount cards that remain visible: React keys are the
  normalised article link. Entrance animations play only when a card first appears on load or as
  a new story from the pill, not on filter changes. Reduced-motion behaviour is unchanged.
- [ ] Every existing browser test passes. Selectors that relied on there being two lists are
  updated to the single list, not deleted. Hydration tests still find zero hydration errors.
- [ ] [ui] The independent UI review finds no blocker or major issue, and no visible regression
  against the before screenshots, in the states below.
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes

## UI evidence

- `home-mobile`: homepage at 390 px.
- `home-tablet`: homepage at 820 px.
- `home-desktop`: homepage at 1440 px.
- `card-touch-targets-mobile`: card controls at 390 px with their 44 px targets.
- `lead-tablet`: lead story at 820 px.
- `lead-read-article-mobile`: lead story with its Read article link at 390 px.
- `filters-active-mobile`: an active filter at 390 px.
- `pill-clicked-filtered-mobile`: after a pill click with a filter active at 390 px.
- `saved-open-mobile`: saved stories open at 390 px.

## Must not change

- Article order, filtering and search results, the pill, saved stories, sharing, the lead
  story's behaviour, accessibility semantics (headings, landmarks, names), and the design.

## Decisions

- Owner's brief: prioritise what users feel, and measure. The lead measures HTML size, keystroke
  latency during load and filter commits before and after, with `scripts/measure-readiness.mjs`,
  `scripts/perf/profile-phone.mjs` and `scripts/perf/html-breakdown.mjs`.
- Lead decision B9: one list rather than lazy-loading older stories. It gets most of the HTML
  saving (about 120 KB) without changing what search covers. Sending only the first 60–100 full
  rows would save up to another 180 KB, but search would miss older summaries until the rest
  loaded.

## Constraints

- No new dependencies.

## Relevant files

- components/NewsList.tsx
- components/NewsCard.tsx
- components/LeadStoryCard.tsx
- components/NewsFeed.tsx
- components/PublicNewsView.tsx
- components/DashboardView.tsx
- app/globals.css
- e2e/smoke.spec.ts
- e2e/filters.spec.ts
- e2e/hydration.spec.ts
- e2e/ui-evidence.spec.ts
- e2e/support/test.ts

## Browser journeys

- e2e/smoke.spec.ts
- e2e/filters.spec.ts
- e2e/hydration.spec.ts
- e2e/new-updates.spec.ts
- e2e/a11y.spec.ts
- e2e/ui-evidence.spec.ts

## Out of scope

- Lazy-loading older stories, virtualisation, removing fonts, and redesigning cards.
