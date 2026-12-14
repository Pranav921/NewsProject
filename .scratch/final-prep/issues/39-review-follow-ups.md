# 39: Review follow-ups: narrower feed retry, single-use confirm button, link styles, account button, pill re-render

**What to build:** Four minor defects the independent reviews of tickets 27, 32 and 35 found, plus one the lead measured after ticket 37. Each run was READY; these were left as optional follow-ups and are batched here.

1. **Feed retry is too broad (ticket 35 review).** `lib/feed-cache.ts` retries a failed feed on a fresh connection whenever `isConnectionError` matches. That includes timeouts (ETIMEDOUT and every `UND_ERR_*`, including `UND_ERR_CONNECT_TIMEOUT`) and refused or unreachable hosts. A hanging or down publisher can therefore hold a full-wait caller (an explicit refresh, the newsletter send) for two timeouts, about 24 s, instead of one. The retry exists for one case: a pooled keep-alive socket that died while the instance was idle.
2. **Double-click on the email-link button (ticket 32 review).** `/auth/confirm` is a plain POST form. A quick second click sends a second POST with the token the first one has just used, and the reader lands on "link expired" although the first request succeeded.
3. **Link utilities are ignored (ticket 27 UI review, UI1).** `app/globals.css` sets `a { color: inherit; text-decoration: none; }` outside any layer, so it beats every Tailwind utility on links. The intended underline on the contact page and the account support link never shows. Several links work around it with inline `style={{ color: ... }}`. This is the same defect class as KN-UI-005, whose fix and regression test live in `tests/global-css.test.mjs`.
4. **Account button wraps (ticket 27 UI review, UI3).** On the account page at 1440 px the "Saved alerts" button label wraps onto two lines.
5. **A pill click re-renders every card (lead measurement after ticket 37).** In `components/NewsList.tsx` each card gets `animate={page.entering.has(article.link)}`. `entering` starts as the first 30 links, and a poll merge replaces it with only the arrivals. So every card already on screen gets a changed prop, re-renders and loses its `fade-up` class, instead of only the new cards rendering. On a 390 px phone at 4x CPU, the pill's click-to-visible time (user timing marks) rose from 603–621 ms after ticket 36 to 700–705 ms after ticket 37 (`docs/readiness/evidence/round2/after-37/README.md`).

**Blocked by:** 37, 38

**Status:** ready-for-agent

**Risk:** high

**Size:** medium

**Milestone:** no

**Before and after:** yes

## Acceptance criteria

- [ ] [critical] A failed feed is retried on a fresh connection only after a reset or closed socket: ECONNRESET, ECONNABORTED, EPIPE, UND_ERR_SOCKET, UND_ERR_CLOSED. These are not retried:
  - timeouts: ETIMEDOUT, UND_ERR_CONNECT_TIMEOUT, UND_ERR_HEADERS_TIMEOUT, UND_ERR_BODY_TIMEOUT, an aborted or timed-out fetch;
  - refused or unreachable hosts: ECONNREFUSED, EHOSTUNREACH, ENETUNREACH;
  - DNS, TLS and HTTP failures.

  The retry decision uses its own exported predicate. `isConnectionError` keeps its current meaning, because `lib/rss.ts` uses it to classify a failure as "network". Unit tests in `tests/feed-cache.test.mjs` cover at least one retried and one not-retried code from each group, and show that a timed-out feed is attempted once.
- [ ] [critical] On `/auth/confirm`, once the form is submitted, the button is disabled and shows a pending label, with `aria-busy="true"`. A second click or Enter press sends no second request.
  - Without JavaScript the page is still a plain POST form that works.
  - The page itself still verifies nothing on load.
  - When the reader comes back to the page (back button, including a restore from the back/forward cache), the button is enabled again.

  The backend browser suite asserts that a double click sends exactly one POST to `/auth/confirm/verify`, and that the reader then sees the success outcome, not "link expired".
- [ ] The global link reset no longer sits outside a layer. It moves into `@layer base`, or is removed where Tailwind's preflight already covers it. `tests/global-css.test.mjs` fails if an unlayered `a` rule sets color or text-decoration again.
  - The underline utilities on the contact page and the account support link now show.
  - Inline `style` colours that only worked around the reset may become classes. Visible colours on buttons and badges must stay the same.
- [ ] [ui] Every link whose colour or decoration utilities now take effect for the first time looks intended at 390, 820 and 1440 px. Text keeps at least 4.5:1 contrast. Where a newly applied class is wrong, the class is fixed; the global override is not brought back. The axe checks in `e2e/a11y.spec.ts` pass.
- [ ] [ui] On the account page the "Saved alerts" button label stays on one line at 1440 px and does not overflow at 390 px.
- [ ] [critical] After a pill click, cards already on screen receive unchanged props, so their memoised render is skipped and their DOM attributes do not change. Only the newly shown stories render, with their entrance. Ticket 37's entrance rules still hold:
  - the initial load looks as before;
  - new stories shown by the pill animate in;
  - a filter change shows no entrance animation, and cards that stay visible keep their DOM.

  A browser test in `e2e/new-updates.spec.ts` checks two things across a pill click. It records attribute changes on the `article` elements of cards that were already visible and asserts that none of them changed class. It also asserts that the new stories carry the entrance.
- [ ] Existing browser tests for auth, the contact page, the account page, saved stories, the pill, filters and the homepage pass unchanged.
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes

## Must not change

- When feeds are fetched, the 6 h last-good rule, the 5 s reader wait, interrupted-attempt handling, and the "network" failure label in feed status.
- What `/auth/confirm` and `/auth/confirm/verify` accept or refuse, including the cross-origin refusal and the link-expired path. The interstitial wording.
- The homepage, lead story, cards, pill and filters look and behave as before, apart from link colour or underline utilities the code already declares and the reset was hiding.

## Decisions

- Ticket 35 retries to recover a pooled socket that died while the instance was idle (decision B8). A timeout or refusal does not mean that, so retrying it only doubles the wait.
- Ticket 32 made the email link single-use by POST (decision B7). This ticket only stops the reader's own second click from spending it twice.
- The lead measures the pill before and after with `scripts/perf/profile-phone.mjs pill` and `scripts/measure-readiness.mjs` (owner's brief: optimise only with measured evidence).

## Constraints

- No new dependencies. The confirm page stays a server component. The pending state lives in the smallest possible client component.

## UI evidence

- `confirm-pending-mobile`: `/auth/confirm` at 390 px right after the button is pressed, button disabled with its pending label (the verify request may be held open by the test).
- `contact-mobile`: `/contact` at 390 px, the support link underlined.
- `account-desktop`: signed-in account page at 1440 px, "Saved alerts" on one line and the support link underlined.
- `account-mobile`: the same at 390 px.
- `home-mobile`: homepage at 390 px after the change.
- `home-tablet`: homepage at 820 px after the change.
- `home-desktop`: homepage at 1440 px after the change.
- `advertise-desktop`: `/advertise` at 1440 px, the email link as designed.
- `pill-clicked-mobile`: homepage at 390 px right after the pill is clicked, the new stories at the top and the cards below unchanged.

## Browser journeys

- e2e/backend/auth-journey.spec.ts
- e2e/a11y.spec.ts
- e2e/ui-evidence.spec.ts
- e2e/smoke.spec.ts
- e2e/new-updates.spec.ts

## Relevant files

- lib/feed-cache.ts
- lib/rss.ts
- tests/feed-cache.test.mjs
- app/auth/confirm/page.tsx
- app/auth/confirm/verify/route.ts
- e2e/backend/auth-journey.spec.ts
- app/globals.css
- tests/global-css.test.mjs
- components/AccountSettings.tsx
- app/contact/page.tsx
- components/NewsList.tsx
- components/NewsCard.tsx
- components/LeadStoryCard.tsx
- e2e/new-updates.spec.ts
