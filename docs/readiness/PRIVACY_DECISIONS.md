# Privacy page: decisions for the owner

The `/privacy` page describes only what the code does today. The items below
cannot be answered from the code, so the page does not state them. Each item
says where the answer would go once decided.

1. **Retention periods.** How long accounts, newsletter history, email events,
   error reports and cached AI answers are kept. Page: "Deleting your data" section.
2. **Data controller and postal or legal contact.** Who is responsible for the
   data and where legal correspondence goes. Page: the contact paragraph under "Deleting your data".
3. **Legal bases and regional rights wording** (for example GDPR or CCPA).
   Page: a new section after "Deleting your data", if required.
4. **IP address and user agent on email events.** Whether to keep recording them,
   shorten or hash them, or stop. Page: "Email open and click events" section.
5. **Self-service account deletion.** Whether users can delete their own account
   in the app, or must email. Page: "Deleting your data" section.
6. **Consent wording if an analytics provider is added later.** No provider is
   loaded today. Page: the "Cookies" section, before any provider is enabled.
7. **Minimum age.** Whether the service is limited to adults or a certain age.
   Page: a new section, or the "Accounts" section.
8. **Effective date.** The date from which this version of the page applies.
   Page: top of the page, below the title.
9. **Upstash cache duration for AI answers.** The page says answers are cached
   but gives no time limit. Page: "AI features" section, once the owner sets the period.

## Recommendations (2026-12-14)

These are the lead's recommendations, not decisions. Nothing below has been applied to the
page, and none of it is legal advice: if the site will take sign-ups from the EU, the UK or
California, have someone qualified read the page before it states legal bases or rights.

"Blocks launch?" asks whether the page should change before the public is invited. Nothing
here stops the site from working, and the page is accurate today.

| # | Decision | Recommendation | What follows | Blocks launch? |
|---|---|---|---|---|
| 1 | How long each kind of data is kept. Today: until the reader asks for deletion. | Keep "until you ask" for accounts, saved stories and newsletter records. Choose a period for email open and click events, the least needed data. | Automatic deletion after a period needs a small scheduled job (a later ticket). Until then the page must keep saying "until you ask". | No |
| 2 | Who is responsible for the data (a person or a company) and where legal mail goes. | Name the operator on the page and keep `latest@kicker.news` as the contact. Add a postal address only if your situation requires one. | People know who to contact. Data-protection laws such as GDPR expect this when they apply. | Yes, if sign-ups are open to EU or UK readers: one line of text |
| 3 | Legal bases and readers' rights (access, correction, deletion, complaint). | Add a short rights section only after a qualified review, and only if EU, UK or California law applies to you. | A wrong legal statement is worse than none. The page makes no legal claims today. | Only if those laws apply |
| 4 | Each email open and click stores the request's IP address and browser string. Nothing in the app reads them. | Stop storing them (a small code change after launch). | Less personal data to hold, secure and delete. Open and click counts are unaffected. | No |
| 5 | Can readers delete their own account in the app, or must they email? | Keep email for launch. | You delete each account by hand. Deleting the user under Supabase → Authentication is not enough: in the local schema the subscription goes with the account, but send logs and sent-article records stay with the account link cleared (`on delete set null`), and open and click events, which are not linked to the account, stay too. Once the production schema dump (walkthrough step 2) shows the real links, a short written deletion procedure is needed before the first request. Laws such as GDPR expect an answer within a month. | No, but have the procedure ready before the first request |
| 6 | Consent wording if an analytics tool is added. None is loaded today. | Nothing now. Decide before adding any analytics script, since some regions require consent for non-essential cookies. | None until a tool is added. | No |
| 7 | Minimum age. | Say the service is not meant for children under 13, or under 16 if you serve the EU. | Sets expectations. The page should not claim age checks the app does not do. | Recommended: one line |
| 8 | The date this version of the page applies from. | Add "Effective <publish date>" under the title. | Readers can tell when it changed. California's privacy-policy law (CalOPPA) asks for one. | Recommended: one line |
| 9 | How long cached AI answers last. | State the code's limits: Ask Kicker answers expire within 10 minutes (5 by default), briefings within an hour (15 minutes by default). These come from the limits in `lib/ai/ask-settings.ts` and `lib/ai/settings.ts`, not a new policy. | Accurate as long as those limits stay in the code. | No |

Also worth asking whoever reviews the page: CalOPPA asks the policy to say how the site responds
to browsers' "Do Not Track" signals. The page does not mention it.

## Owner decisions (2026-12-14)

None of these is on the live page yet. Items 2, 4, 7, 8 and 9 go into one
privacy ticket after the production schema check in walkthrough step 2, because item 4 depends on
the real `email_open_events` and `email_click_events` columns.

| # | Decision | Status |
|---|---|---|
| 1 | A 90-day retention period for raw email open and click events is **proposed, not published**. It is published only once a scheduled job reliably deletes older events. | Designing the job needs the real schema (step 2). Until it runs, the page keeps saying records are kept until a reader asks. |
| 2 | The privacy contact stays `latest@kicker.news`. The controller's identity is published only after the owner confirms the legal operator. | Confirmed by the owner on 2026-12-14: Kicker News is operated by Pranav Annapareddy, as an individual. It goes into the privacy ticket as "Kicker News is operated by Pranav Annapareddy", with `latest@kicker.news` as the privacy contact. |
| 3 | No legal bases, compliance claims or legal commitments are added. | Nothing to build. |
| 4 | Stop recording the IP address and user agent on newsletter open and click events, keeping open and click counts. | Code check: they are written only in `lib/newsletter-tracking.ts`, and nothing in `app/`, `lib/`, `components/` or `scripts/` reads them. Step 2 checks the production schema for views, functions, triggers or `not null` rules that use these columns. Existing stored values are not deleted without a separate decision, because that is a production data change. |
| 5 | Account deletion stays email-based. A complete deletion procedure is written after step 2 has verified the real foreign keys. | After step 2. |
| 6 | Consent wording waits until an analytics provider is actually used. | Verified on 2026-12-14: no provider is loaded. No analytics package is installed and no code loads an analytics script. `lib/analytics.ts` forwards events only if a Plausible, Google or PostHog script is already on the page, which nothing adds. The live homepage, fetched read-only, loads no external script. No consent mechanism is needed today. |
| 7 | The service is intended for people aged 16 and over, subject to applicable legal requirements. | Goes into the privacy ticket. The page will not claim age checks the app does not do. |
| 8 | The page shows the date the updated policy goes live. | Goes into the privacy ticket. The date is set to the go-live day when the branch is prepared for merging (walkthrough step 10). |
| 9 | The page describes the AI cache lifetimes that the code actually enforces, and nothing about how long providers keep data. | Verified in code. Ask Kicker answers are cached for `AI_ASK_CACHE_SECONDS`: 5 minutes by default, and the code allows at most 10. Briefings are cached for `AI_BRIEFING_CACHE_SECONDS`: 15 minutes by default, at most 60. The hashed IP entry used for Ask Kicker's per-minute limit expires after 2 minutes, and the per-account daily counter after 2 days. All are Upstash entries with an expiry set by the code (`lib/ai/ask-store.ts`, `lib/ai/briefing-store.ts`, `lib/ai/ask-settings.ts`, `lib/ai/settings.ts`). |
