# 19: Accessibility polish: contrast, touch targets, structure, errors and motion

**What to build:** Close the remaining WCAG 2.2 AA gaps from the audit without changing the look
beyond what each defect requires:

- **Contrast.** Muted text (#a09890, 2.84:1) is used for labels, metadata and placeholders.
- **Touch targets.** Phone touch targets measure 28–34 px.
- **Error pages.** Errors show Next's developer error page, and there is no branded 404.
- **Page structure.** The homepage has no h1, story titles are not headings, header and footer
  sit inside `<main>`, and `/account` has two h1s.
- **Smaller fixes.** Reduced motion is only partly honoured, and the Refresh button's visible
  label and accessible name differ.

**Blocked by:** 17

**Status:** ready-for-agent

**Risk:** medium

**Size:** medium

**Milestone:** yes (accessibility)

**Before and after:** yes

## Acceptance criteria

- [ ] [critical] [ui] All text meets WCAG AA contrast against its actual background: 4.5:1 for normal text, 3:1 for text of 18.66 px bold or 24 px and above. This includes the muted token, 8–9 px metadata, placeholders and counts. Change the token values, not the hierarchy. A unit test computes the contrast of the CSS custom properties in `app/globals.css` against white and the dark lead background.
- [ ] [critical] [ui] Interactive controls on phones (390 px) have hit areas of at least 44×44 px, using padding or pseudo-element hit areas without visible size changes where possible. This covers save, share, account menu, footer links, filter chips and "Show more". An e2e check measures every visible button and link in the feed header, the first five cards and the footer at 390 px, and lists any under 44×44 px. The only allowed exception is inline links within text.
- [ ] [critical] `app/error.tsx`, `app/not-found.tsx` and a fixed `app/global-error.tsx` show branded, plain-language pages with a way home and a retry where relevant. Developer error text never shows in production builds. Unit or e2e tests cover the 404 page and a thrown render error.
- [ ] [ui] The homepage has exactly one h1 (it may be visually hidden, for example "Kicker News: latest headlines"). The lead and card titles are headings in a logical order. The header, `<main>` and footer are sibling landmarks. `/account` has one h1. axe reports no landmark or heading violations on `/`, `/newsletter`, `/privacy` and the 404 page.
- [ ] Animations and transitions respect `prefers-reduced-motion: reduce` everywhere: no smooth scrolling, pulse or slide. The loading skeleton matches the final layout's main regions. The Refresh button's accessible name contains its visible text.
- [ ] The a11y spec allowlist from ticket 04 has every entry fixed by this ticket removed, so a regression fails the suite.
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes

## Must not change

- Fonts, the colour hues, card layouts and spacing scale.
- Behaviour of filters, saving, sharing and the pill.

## Relevant files

- app/globals.css
- app/layout.tsx
- app/page.tsx
- app/loading.tsx
- app/global-error.tsx
- app/account/page.tsx
- components/AppShell.tsx
- components/NewsCard.tsx
- components/LeadStoryCard.tsx
- components/NewsFeed.tsx
- components/PublicFooter.tsx
- components/AccountMenu.tsx
- components/RefreshButton.tsx
- e2e/a11y.spec.ts

## Browser journeys

- e2e/smoke.spec.ts
- e2e/a11y.spec.ts

## UI evidence

- `home-mobile`: homepage at 390×844 with the new contrast.
- `home-desktop`: homepage at 1440×900.
- `not-found-mobile`: the 404 page at 390 px.
- `card-touch-targets-mobile`: the first two cards at 390 px with hit areas outlined by the evidence journey.

## Out of scope

- A dark mode.
- Redesigning components.
