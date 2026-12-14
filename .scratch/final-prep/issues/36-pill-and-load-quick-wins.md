# 36: Faster pill and lighter page load on phones (measured quick wins)

**What to build:** Round 2 profiling (`docs/readiness/evidence/round2/PROFILE_FINDINGS.md`,
390×844 at 4× CPU) found four low-risk costs that real readers pay on phones:

1. **Pill click (596–1,102 ms to paint).** Link normalisation runs `new URL` on about 759 links
   in several passes per click (166–326 ms of script). `NewArticlesPrompt` is keyed on the joined
   list of new links, so it remounts on every poll.
2. **Module-load date formatters.** `lib/news-presentation.ts` builds two `Intl.DateTimeFormat`
   objects when the module loads, which costs 381 ms during phone startup.
3. **Supabase on the anonymous page.** The Supabase browser client chunk (234 KB raw) is
   downloaded, parsed and run for every signed-out visitor, because `NewsFeed` (and the
   components it renders) import it statically, although a signed-out reader only needs it after
   choosing to sign in or save.
4. **Prompt churn.** Every poll rebuilds the prompt's link list even when nothing changed.

**Blocked by:** none

**Status:** ready-for-agent

**Risk:** medium

**Size:** medium

**Milestone:** no

**Before and after:** no

## Acceptance criteria

- [ ] [critical] Each article link is normalised at most once per page session. A small bounded
  memo keyed by the raw link is shared by `lib/news-updates.ts`, `NewsFeed` and
  `PublicNewsView`, so a pill click and a poll do no repeated `new URL` work for links already
  seen. Article identity rules (normalised `article.link`) are unchanged. Unit tests in
  `tests/news-updates.test.mjs` show identical results with and without the memo, and the memo
  staying within its bound.
- [ ] `NewArticlesPrompt` is no longer keyed on the joined link list. It keeps its state across
  polls and updates its count in place. Its behaviour, wording, focus handling and announcements
  are unchanged.
- [ ] `lib/news-presentation.ts` creates its date formatters on first use, not at module load.
  Output is byte-identical (existing tests pass unchanged).
- [ ] [critical] For a signed-out visitor the homepage's initial JavaScript no longer includes
  the Supabase client. It loads on the first action that needs it (opening sign-in or sign-up,
  saving, or the auth panel's submit). Signed-in pages, the dashboard, sign-in, sign-up, sign-out,
  saving and the update-password page behave exactly as before.

  A browser test asserts that a signed-out homepage load requests no Supabase client chunk, for
  example by checking loaded scripts for the chunk that contains `@supabase/ssr`, or the absence
  of any request to the Supabase URL. A second assertion checks that opening sign-in loads it and
  that sign-in still works (backend suite).
- [ ] Existing browser tests for the pill, filters, saved stories and auth pass unchanged.
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes

## Must not change

- What the pill shows, poll timing, which stories count as new, saved stories behaviour, sign-in
  flows, and visual design.

## Decisions

- Owner's brief: optimise only with measured evidence. The lead measures before and after with
  `scripts/measure-readiness.mjs` and `scripts/perf/profile-phone.mjs` (baseline in round 2).

## Constraints

- No new dependencies. Read `node_modules/next/dist/docs/` on lazy loading (`next/dynamic` or a
  dynamic `import()`) before choosing.

## Relevant files

- lib/news-updates.ts
- components/NewArticlesPrompt.tsx
- components/NewsFeed.tsx
- components/PublicNewsView.tsx
- lib/news-presentation.ts
- lib/auth-client.ts
- lib/supabase/client.ts
- components/AuthPanel.tsx
- components/UserMenu.tsx
- tests/news-updates.test.mjs
- tests/news-presentation.test.mjs
- e2e/new-updates.spec.ts
- e2e/smoke.spec.ts
- e2e/backend/auth-journey.spec.ts

## Browser journeys

- e2e/new-updates.spec.ts
- e2e/smoke.spec.ts
- e2e/filters.spec.ts
- e2e/backend/auth-journey.spec.ts
- e2e/backend/saved-stories.spec.ts

## Out of scope

- Restructuring the story list (ticket 37) and removing the font cost.
