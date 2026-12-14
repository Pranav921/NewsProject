# 18: Lighter homepage: small logo, prioritized lead image, smaller payload, parallel signed-in loads

**What to build:** Cut what every visitor downloads, and what signed-in readers wait for:

- **The logo.** The header and footer logo is declared as a 1024 px image, so phones download a
  ~1 MB-class variant for a 36 px icon.
- **The lead image.** It is lazy-loaded even though it is above the fold on desktop, and is
  requested at 1600 px wide.
- **The payload.** The homepage serializes every field of ~770 articles (947 KB of HTML).
- **Signed-in loads.** Signed-in page data loads one query after another.
- **The analytics page.** It fetches its own API over HTTP with the user's cookies instead of
  calling the code directly.

**Blocked by:** 08

**Status:** ready-for-agent

**Risk:** medium

**Size:** medium

**Milestone:** no

**Before and after:** yes

## Acceptance criteria

- [ ] [critical] The header and footer logos declare their rendered size (36 px, plus `sizes`). The browser never requests a logo variant wider than 96 px. The e2e smoke spec asserts the largest logo request's `w` parameter is ≤ 96 at 390 and 1440 px.
- [ ] [critical] At 1024 px and above, the lead image loads eagerly with high fetch priority, at a requested width of at most 960 px. Below 1024 px, where it is hidden, it is not downloaded at all (for example a `<picture>` with a `min-width: 1024px` source). The e2e smoke spec asserts both. CLS stays 0.
- [ ] [critical] Each article sent to the client carries only the fields the client renders, filters, sorts or saves. Summaries are truncated at the server to the length the cards display. A unit test builds the client props from a 770-article fixture with 1,500-character descriptions and asserts the serialized JSON is under 350 KB. Cards, lead, search (title, summary, source) and filters behave the same, which the existing unit tests and the e2e smoke spec prove.
- [ ] Signed-in homepage and `/account` data (preferences, saved stories, subscription, alerts) load in parallel. Preferences are read on mount but written only after a reader changes a preference. A unit test asserts no preference write happens on mount.
- [ ] `/email-analytics` calls the analytics function directly on the server instead of fetching `/api/email-analytics` over HTTP. Canonical, Open Graph and `metadataBase` URLs come from one helper. Unit tests cover both.
- [ ] After the run, the lead re-runs `node scripts/measure-readiness.mjs` (desktop and `MOBILE=1`) against a production build and records the results in `docs/readiness/PERFORMANCE.md`. Targets: decoded homepage HTML under 500 KB with live feeds, and desktop LCP no worse than the baseline of 1,080 ms.
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes
- [ ] [checks] `npm run build` passes

## Must not change

- The visual appearance at every width, apart from the lead image appearing sooner.
- Article identity, filtering, search, saved state and the new-updates pill behaviour.

## Relevant files

- components/AppShell.tsx
- components/PublicFooter.tsx
- components/BrandLogo.tsx
- components/LeadStoryCard.tsx
- lib/article-images.ts
- app/page.tsx
- app/account/page.tsx
- app/email-analytics/page.tsx
- app/api/email-analytics/route.ts
- lib/seo.ts
- components/NewsFeed.tsx

## Browser journeys

- e2e/smoke.spec.ts
- e2e/new-updates.spec.ts

## UI evidence

- `home-desktop`: homepage at 1440×900, with the lead image visible on first paint.
- `home-mobile`: homepage at 390×844, unchanged layout.

## Out of scope

- Replacing the logo artwork.
- Server-side pagination of the feed.
