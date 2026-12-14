# 27: Finish the UI polish and replace the advertising form with a working contact path

**What to build:** The final UI review of tickets 01–25 left minor findings. The owner asked for
all of them to be finished, and also decided D7: the advertising inquiry form
(`components/AdvertiseContactForm.tsx`) discards what visitors type. It must become a working
contact method that uses the existing business address `latest@kicker.news`, with no new backend.

1. Below desktop width (under 1024 px) the lead story has no visible "Read article" action;
   readers must find that the headline is the link.
2. Counts read "1 sources" and "1 stories". Every count in the interface must use the right
   singular or plural.
3. The interface mixes "Log in" and "Sign in" (`AccountMenu`, `AuthPanel`, `NewsFeed`) and uses
   "Log out" (`UserMenu`). It must use "Sign in", "Sign out" and "Signing out…" everywhere.
4. The email field on the account page is too narrow to show a typical address.
5. "To delete your account or export your data, contact support."
   (`components/AccountSettings.tsx`) is plain text with no link. The contact page also says a
   support inbox may be added later.
6. D7: `/advertise` shows a form whose submission goes nowhere.

**Blocked by:** none

**Status:** ready-for-agent

**Risk:** medium

**Size:** medium

**Milestone:** yes

**Before and after:** no

## Acceptance criteria

- [ ] [ui] Below 1024 px the lead story shows a visible "Read article" link to the article's own
  link. It opens the same way other article links do, has the accessible name
  "Read article: <headline>" and a tap target of at least 44 px, and sits with the lead's other
  actions at 390 and 820 px. The lead at 1440 px is unchanged.
- [ ] Every count shown in the interface uses one small shared helper and reads correctly for 0,
  1 and many. That covers stories, sources, new stories in the updates pill, saved stories,
  alerts, "Showing N of M stories" and Ask Kicker sources. The newsletter email's story count
  uses the same rule. Unit tests cover the helper and each call site's 1-case.
- [ ] Every user-visible "Log in", "Login", "Log out", "Logging out" and "logged out" becomes
  "Sign in", "Sign out", "Signing out…" or "signed out". This includes API messages the
  interface shows, such as "Login successful." in `app/api/auth/login/route.ts`. Route paths
  and code identifiers do not change. Browser tests that matched the old words are updated, not
  deleted.
- [ ] [ui] On the account page the email field shows a 32-character address in full at 390 px
  and uses the full width of its form column on larger screens (no fixed narrow width).
- [ ] [critical] "Contact support" in `components/AccountSettings.tsx` links to
  `mailto:latest@kicker.news`, with a subject naming the request (account deletion or data
  export). Every other support or contact mention in the interface links to `/contact` or that
  address. `/contact` no longer says a support inbox may be added later.
- [ ] [critical] `/advertise` has no form. It shows:
  - a primary "Email latest@kicker.news" link (`mailto:` with the subject "Advertising inquiry" and a short body
    template asking for company, goals and timing);
  - the address as selectable text;
  - one sentence on what to include.

  Nothing on the page says an inquiry was sent or received. `components/AdvertiseContactForm.tsx`
  is deleted, along with anything only it used. The in-feed sponsor card's link to `/advertise`
  still works.
- [ ] The message shown after joining the newsletter (`app/api/newsletter/subscribe/route.ts`,
  "Your first email goes out with the next daily send…") does not suggest daily email to a
  Weekly subscriber. It names the reader's chosen cadence and says when the first email goes out.
- [ ] Browser tests assert:
  - the lead's "Read article" link at 390 and 820 px, and its target;
  - `/advertise` has no `form` element, has the `mailto:` link with its subject, and shows no
    "sent", "submitted" or "thanks" wording;
  - the account page's support link is the `mailto:` link (in the backend suite, which can sign
    in);
  - axe finds no violations on `/advertise` and `/contact`.
- [ ] [ui] The independent UI review finds no blocker or major issue in the states below.
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes

## UI evidence

- `lead-read-article-mobile`: homepage at 390 px, lead story with its visible Read article link.
- `lead-read-article-tablet`: homepage at 820 px, the same.
- `home-desktop`: homepage at 1440 px, lead unchanged.
- `counts-singular-mobile`: at 390 px, a search that leaves exactly one story from one source, showing "1 story" and "1 source".
- `header-signin-mobile`: signed-out header at 390 px reading "Sign in".
- `header-signin-desktop`: signed-out header at 1440 px reading "Sign in".
- `auth-panel-signin-mobile`: the sign-in panel at 390 px, with "Sign in" wording on its tab and button.
- `account-email-mobile`: signed-in account page at 390 px with the full email address visible and the contact support link.
- `account-email-desktop`: the same at 1440 px.
- `advertise-mobile`: `/advertise` at 390 px with the email link and address, no form.
- `advertise-desktop`: `/advertise` at 1440 px, the same.
- `contact-desktop`: `/contact` at 1440 px.

## Must not change

- Article links, filters, the updates pill's behaviour, sign-in and sign-up behaviour, route
  paths, the visual identity and everything verified by tickets 01–25.

## Decisions

- D7 (owner, 2026-12-13): a simple contact method on the existing business address, with no new
  backend for advertising.
- Lead decision B2: a `mailto:` link with a prefilled subject and body template, plus the visible
  address for people without a mail app.

## Constraints

- No new dependencies. Keep the existing design tokens and components.

## Relevant files

- components/NewsFeed.tsx
- components/NewsList.tsx
- components/AccountMenu.tsx
- components/AuthPanel.tsx
- components/UserMenu.tsx
- components/AccountSettings.tsx
- components/AskKicker.tsx
- components/AdvertiseContactForm.tsx
- app/advertise/page.tsx
- app/contact/page.tsx
- app/api/auth/login/route.ts
- app/api/newsletter/subscribe/route.ts
- lib/news-presentation.ts
- e2e/ui-evidence.spec.ts
- e2e/smoke.spec.ts
- e2e/a11y.spec.ts
- e2e/backend/auth-journey.spec.ts

## Browser journeys

- e2e/smoke.spec.ts
- e2e/a11y.spec.ts
- e2e/backend/auth-journey.spec.ts
- e2e/ui-evidence.spec.ts

## Out of scope

- A contact form, ticketing system or any new email-sending backend.
- Redesigning the account page beyond the email field.
