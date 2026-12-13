# Decisions made without the owner (overnight run)

On 2026-12-13 the owner asked for every remaining readiness ticket to be finished overnight, with
the lead making the best decision at each roadblock instead of waiting. Each decision below says
what was decided, why, and how to undo it. Nothing here was pushed, merged or deployed, and nothing
touched production data, production settings, live email or paid AI.

Still reserved for the owner (never done overnight): pushes, merges, deploys, production accounts
or data, production environment variables or cron schedules, production migrations, live email
sends, paid AI calls, new paid services.

| # | When | Decision | Why | How to undo |
|---|---|---|---|---|
| A1 | 2026-12-13 | Committed ticket 08 (commit 6d275e1) after its retry ended NEEDS ATTENTION. *Owner approved this one before going to sleep.* | All checks and the code review passed; the only blocker was an old share-button defect, now ticket 22. | `git revert 6d275e1` |
| A3 | 2026-12-13 | For the local test database (ticket 13), reconstructed the base schema from the application code instead of waiting for the owner's read-only schema dump. The file is labelled as a reconstruction. | The dump needs the owner's database password, and the owner is asleep. Nothing touches production. | Replace `e2e/supabase/migrations/20260101_reconstructed_baseline.sql` with the dump and run `npx supabase@3.6.0 db reset --workdir e2e`. |
| A2 | 2026-12-13 | Created ticket 22 (share button accessible name, part of milestone 08) and moved that part out of ticket 17. | It was milestone 08's only confirmed major defect, and ticket 17 already approved the wording. | Delete the ticket; ticket 17 still lists the criterion. |
| A4 | 2026-12-13 | Committed ticket 18 (71d51ee) after measuring its AC6 myself; recorded that the 500 KB homepage HTML target is not met (658 KB) and left the fix to the owner. | Every check and the code review passed; AC6 is the lead's measurement by design. Getting under 500 KB means not sending every article in the first response, which changes how search and filters work: an architectural choice. | `git revert 71d51ee` |
| A5 | 2026-12-13 | Committed ticket 19 (d0f7fb3) after its one retry ended NEEDS ATTENTION, and created ticket 23 (placeholder contrast, part of milestone 19). | Every check and the code review passed. The only blocker was one confirmed UI defect, placeholder contrast, which ticket 19's approved criterion already names. This is the same path the owner approved for ticket 08. | `git revert d0f7fb3`; delete ticket 23. |
| A6 | 2026-12-13 | Created tickets 23 and 24 to fix milestone 19's remaining confirmed defects (placeholder contrast, last controls under 44 px). | Both finish ticket 19's approved criteria; no new design choice. | Revert 23a7f59 and 984e6f2. |
| A7 | 2026-12-13 | Re-ran the branch-wide release review against `origin/main` instead of local `main`. | Local `main` is 6 commits behind `origin/main`, so the first gate also reviewed earlier upstream work. Four of its five findings were in files this branch never changed: the owner's email in `docs/AI_EDITORIAL_REVIEW.md`, stale Sentry statements in three AI docs, and two fake-key test fixtures that trip the secret scan. Those are reported to the owner rather than changed here. | — |
| A8 | 2026-12-13 | Fixed the remaining duplicate-email path (ticket 25) instead of leaving it as an owner-accepted risk: the idempotency key now depends on the subscriber and the New York day, not the claim time. | After a provider timeout, a later same-day run used a new key and could send a second email. The fix serves ticket 03's approved goal (one email per subscriber per day), and the release review offered it as one of two options. | `git revert` the ticket 25 commit. |

## Series B: final optimization and production preparation (2026-12-13)

The owner's second brief asked for every remaining reasonable local task to be finished without
their involvement, on the same branch, with the same limits: nothing pushed, merged or deployed,
no production changes, no live email, no paid services or paid AI calls.

| # | When | Decision | Why | How to undo |
|---|---|---|---|---|
| B1 | 2026-12-13 | `npm run dev` becomes the safe local mode (ticket 26): it never loads `.env.local` and runs against the local Supabase stack, or offline without accounts when Docker is closed. The previous behaviour moves to `npm run dev:remote`, which warns first. | The brief asks that production credentials never be used by accident; `.env.local` points at the production project, so the default command must not load it. Offline mode keeps UI work possible without Docker. | In `package.json`, point `dev` back at `next dev`. |
| B2 | 2026-12-13 | D7: the advertising page offers a `mailto:latest@kicker.news` link with a prefilled subject and body template plus the visible address; the form is deleted (ticket 27). | The owner asked for a simple working contact method with no new backend; a mail link cannot claim an inquiry was sent. | `git revert` the ticket 27 commit. |
| B3 | 2026-12-13 | Split the safe-local-development work into ticket 26 (default command, shared environment, guard) and ticket 28 (test accounts, local newsletter, self-test). | The workflow's dry run flagged one ticket as too large for a single verified run. | — |
| B4 | 2026-12-13 | Privacy page corrections are proposed in `docs/readiness/PRIVACY_REVIEW.md`, not applied. | The page is the owner's legal statement, and some answers (retention periods, whether AI is on) are the owner's. | — |
| B5 | 2026-12-13 | After an unclear provider response, keep the claim, record sent articles, and retry once in the same run with the same key and body (ticket 30). This replaces ticket 25's release-on-unknown behaviour. | An independent review confirmed that releasing the claim lets the next day's run send a weekly subscriber a second email and breaks the first email's links. Resend does not store failed requests against a key, so a same-key retry either replays the acceptance or sends now. A missed or late email is preferable to a duplicate. | `git revert` the ticket 30 commit. |
| B6 | 2026-12-13 | Weekly emails describe the stories they actually contain and spread selection across the days available (ticket 31). A true week of stories needs an article store, left to the owner as D8. | The email promised "the past week" but is built from a live snapshot covering hours to a few days. Storing articles is a schema and infrastructure decision. | `git revert` the ticket 31 commit. |
| B7 | 2026-12-13 | Auth email links open an interstitial page; a same-origin POST verifies the token (ticket 32). | Mail scanners prefetch links and used up one-time tokens, and a GET that signs in allows sign-in CSRF. The cost is one extra click. | `git revert` the ticket 32 commit. |
