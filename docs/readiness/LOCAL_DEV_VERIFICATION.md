# Local development check (14 December 2026)

This records a hands-on run of the local development commands and a full account journey with a throwaway account. Everything ran on this machine against the local Supabase stack and Mailpit. Production was not contacted.

Code under test: commit `dd8da37`, plus ticket 49's UI changes, which were still uncommitted at the time. Those changes touch layout and wording only, not accounts, email or storage.

Evidence: [evidence/closeout/local-dev/](evidence/closeout/local-dev/). The journey script and the connection logger used are in that folder too. Local folder paths in the evidence are shortened to `<repo>`.

## Commands

| Command | Result |
| --- | --- |
| `npm run stack:start` | Exit 0, both from a stopped stack (restored from its backup) and when it was already running. |
| `npm run dev` | Printed "Local accounts mode: Supabase at http://127.0.0.1:55421. All local email lands in http://127.0.0.1:55424." Next.js was ready in 3.7 s. |
| `npm run local:accounts -- create closeoutcheck` | Created the account and kept its password hidden. `list` showed it. |
| `npm run local:newsletter -- --reset` | "Made 1 local test subscription(s) due again. Send finished: attempted 1, sent 1, skipped 0, failed 0." |
| `npm run local:accounts -- delete …` | Deleted both test accounts and their rows. Afterwards `list` said "No local test accounts." |
| `npm run dev:check` | PASS on all six steps: sign up, confirm, sign in, reset, subscribe with a captured newsletter, delete and stop. Exit 0. |
| `npm run schema:check` | 107 passed, 0 failed. Exit 0. |
| `npm run stack:stop` | Exit 0. The stack was backed up and stopped, leaving no containers running. |

## Account journey (8 of 8 passed)

A browser script drove `npm run dev` with a throwaway `kicker-local+…@example.com` account ([journey-result.json](evidence/closeout/local-dev/journey-result.json)).

1. **Register:** in the sign-up panel.
2. **Confirm:** the "Confirm your email address" email arrived in Mailpit. Its button led to `/auth/confirm` and left the reader signed in, with one auth cookie. That cookie was not marked Secure, which is intended on plain `http://localhost`.
3. **Sign in:** signed out, then signed back in with the password.
4. **Subscribe:** chose Daily on `/newsletter` ([screenshot](evidence/closeout/local-dev/04-subscribed.png)).
5. **Receive the newsletter:** `local:newsletter -- --reset` sent "Kicker News Daily: 40 stories" to Mailpit. It had 41 tracked links and a List-Unsubscribe link pointing at `localhost:3000`.
6. **Change preferences:** switched to Weekly and compact on the account page. The change survived a reload.
7. **Unsubscribe:** used the email's own unsubscribe link. The account page then showed "Receive newsletter emails" unchecked ([screenshot](evidence/closeout/local-dev/07-unsubscribed.png)).
8. **Reset the password:** the new-password page said "Signed in as …" and offered "Not your account? Sign out" ([screenshot](evidence/closeout/local-dev/08-update-password.png)). The new password was saved.

**Clean-up:** deleting the account removed 1 auth user and these rows: newsletter_subscriptions 1, email_send_logs 1, newsletter_sent_articles 40.

## What was contacted

`npm run dev` runs with `NODE_ENV=test`, so `.env.local` is never loaded. Before starting, `assertIsolatedEnv` requires all of the following, and refuses to start otherwise:

- a loopback Supabase address;
- a test Resend key with a loopback mail address;
- a newsletter mode other than `live`;
- empty production-only variables.

Newsletters go to a capture server on port 3303, which hands them to Mailpit.

To check this directly, the dev server ran with a connection logger. It recorded every outgoing socket the Node processes opened ([server-connections.txt](evidence/closeout/local-dev/server-connections.txt)):

| Where | What |
| --- | --- |
| `127.0.0.1` | The app (3000), the capture server (3303), local Supabase (55421) and Mailpit (55424). The log also records one connection to port 60388 and does not show what owned it. |
| `::1` | The app (3000). |
| Public RSS feeds, port 443 | 15 news sites, including BBC, NPR, The Guardian, NASA and others. These are the stories on the homepage. |
| `registry.npmjs.org` | npm's own version check. |

The browser contacted only `localhost:3000`, `127.0.0.1:55421` and `ichef.bbci.co.uk`, the last for story images.

None of these hosts were contacted:

- `supabase.co` or Postgres ports 5432/6543;
- Resend, Sentry, Upstash, Anthropic or Vercel.

No real email was sent, and no production data or analytics was touched.

## Limits of the local database

The local database is rebuilt from the reconstructed baseline, `e2e/supabase/migrations/20260101_reconstructed_baseline.sql` (notes in `e2e/supabase/BASELINE_NOTES.md`). Production's own history was never exported, so:

- **What `schema:check` proves:** the local database has every table, column, function and policy the code uses. It does not prove that production does. Before merging, run `npm run schema:check` against production as described in [ROLLOUT_WALKTHROUGH.md](ROLLOUT_WALKTHROUGH.md) step 2.
- **Possible production differences:** column types, defaults, row-level security policies, triggers, and older rows written before current rules. Only a check against production finds these.
- **Email templates:** the local stack uses Supabase's default templates, whose links go through `/auth/v1/verify`. Production will use the `token_hash` template links set in walkthrough step 4. The `token_hash` path is covered by the e2e auth journey (`e2e/backend/auth-journey.spec.ts`), not by this manual run. Real inbox delivery through production SMTP is still unverified; that is walkthrough step 13.

## Rerunning it

```powershell
npm run stack:start
npm run dev:check
npm run stack:stop
```

`dev:check` repeats steps 1–5 and the clean-up on its own. The browser journey above needs `npm run dev` running in another window. Run it with:

```powershell
node docs/readiness/evidence/closeout/local-dev/journey.mjs . <output folder>
```
