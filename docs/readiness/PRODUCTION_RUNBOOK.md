# Production rollout runbook

> **Updating the live site with this branch: use [PRODUCTION_UPDATE.md](PRODUCTION_UPDATE.md)** (owner decision, 2026-12-14). This file is reference only.

A step-by-step guide to putting branch `readiness/product-hardening` into production. Follow the
steps in order and stop at the first result that does not match what the step says to expect.
Rollback is at the end.

Each step is marked:
- **You:** only you can do it (your accounts, passwords or dashboards).
- **Claude (after you approve):** Claude Code can do it once you say so in the chat, for that
  exact action.

Never paste a password, API key or connection string into the chat, a commit or a document. Where a
step needs one, it shows how to type it into your own terminal without saving it.

What ships is described in `PRODUCTION_READINESS.md`. Decisions taken without you are in
`AUTONOMOUS_DECISIONS.md`. A guided version of these steps, to follow with Claude one step at a
time, is [`ROLLOUT_WALKTHROUGH.md`](ROLLOUT_WALKTHROUGH.md).

**Newsletter safety rule.** Real subscribers must not be emailed while the new code is checked.
- Step 5 sets `TEST_NEWSLETTER_EMAIL` (your own address) and `NEWSLETTER_DELIVERY_MODE=dry-run`
  in Production *before* the merge, so the new deployment starts with both. Step 9 removes them
  only after your own inbox proves that sending works.
- Vercel applies a settings change only to deployments built after it, and the code live today
  ignores `NEWSLETTER_DELIVERY_MODE`. So before any code rollback, first disable cron jobs
  (Vercel → your project → **Schedules** → **Cron Jobs** → **Disable**). That project setting
  takes effect at once and stays off through rollbacks and promotions.

---

## Before you start

You need:
- access to GitHub, Vercel, Supabase, Resend and Sentry for Kicker News, plus wherever the
  `kicker.news` DNS is managed;
- Docker Desktop (running) and Node 24.12 on your computer;
- 2–3 hours for steps 1–8. Step 9 waits for the next 13:00 UTC send.

Security residual risks that stay the owner's decisions (full list in
[docs/readiness/SECURITY_REVIEW.md](SECURITY_REVIEW.md#residual-risks-design-or-dashboard-settings-not-code-defects)):

- A "Signed in as …" notice on the confirm page (not built; the new-password form has one).
- HttpOnly session cookies and a protective `script-src`: deferred by the owner on 2026-12-14
  (not built; the open risk and the cache-friendly alternatives are in `SECURITY_REVIEW.md`).
- Reset and sign-up timing that may hint whether an account exists (not changed).

## Step 1 — Review the branch on your computer (You; Claude can run the checks)

1. Read `docs/readiness/AUTONOMOUS_DECISIONS.md` (decisions A1–A8, B1–B21 and C1–C8). Each says how to
   undo it.
2. Look at the commits:
   ```powershell
   git log --oneline origin/main..readiness/product-hardening
   ```
3. Run the checks, or ask Claude to run them and report:
   ```powershell
   npm ci
   npm test
   npm run lint
   npm run build
   npm run stack:start        # local Supabase in Docker
   npm run test:e2e:all
   npm run dev:check          # sign-up, reset and newsletter against the local stack
   ```
4. Click around: `npm run dev` opens the site at http://localhost:3000 against the local stack. Its
   emails are in Mailpit at http://127.0.0.1:55424. Nothing touches production.

Expect: every command passes.

## Step 2 — Check the real database schema (You, then Claude)

The local test database was rebuilt from the code, because the real schema has never been seen
here. This step proves that production has everything the code needs. It is read-only: it copies
table definitions, never data.

**You:**
1. Find the database password: your password manager, or wherever you noted it when the project
   was created. **Do not reset it yet.** If you cannot find it, first check that nothing depends
   on it (walkthrough step 2 lists the checks). The app itself does not use it; it uses API keys.
2. Supabase → your project → **Connect** (top bar) → **Connection String** → Method: **Session
   pooler** → copy the string. Leave `[YOUR-PASSWORD]` in it.
3. Start Docker Desktop, then in PowerShell, in the repository folder:
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\rollout\export-production-schema.ps1
   ```
   Paste the string, then type the password. Both prompts hide what you type.
   - The script runs a schema-only dump and a read-only catalog audit inside the Supabase
     Postgres image.
   - The password reaches Docker only as an environment variable. It is never printed, saved
     or put on a command line.
   - The script refuses a dump that contains data rows.
   - The files land in `e2e/supabase/production/`, which is git-ignored.
   - Never run `supabase db dump --dry-run` with the real connection string: it prints the
     password.

**Claude (after you say "schema exported"):** scan the files for secrets, compare them with the reconstructed schema and the local stack's catalog, then follow `e2e/supabase/BASELINE_NOTES.md`:
1. replace the reconstructed baseline with the dump;
2. remove copies of migrations the dump already contains;
3. reset the local database;
4. run `npm run schema:check` and `npm run test:e2e:all`;
5. report every difference.

Expect: `schema:check` and the browser suite pass. If anything fails, stop: the code assumes
something production does not have, and that is fixed before deploying.

## Step 3 — Send Supabase sign-up emails through Resend (You)

Supabase's built-in email only reaches your own team. Without this step, real readers never get
confirmation or password-reset emails. Resend already sends the newsletter, so reuse it.

1. Resend → **Domains**: `kicker.news` shows **Verified**. If not, do step 7 first.
2. Resend → **API Keys** → **Create API key**:
   - name: `supabase-auth-smtp`;
   - permission: **Sending access**;
   - domain: `kicker.news`.

   Copy the key; you will paste it once in the next step.
3. Supabase → **Authentication** → **Emails** → **SMTP Settings** → **Enable Custom SMTP**:

   | Field | Value |
   |---|---|
   | Sender email | `latest@kicker.news` (any address on the verified domain) |
   | Sender name | `Kicker News` |
   | Host | `smtp.resend.com` |
   | Port | `465` |
   | Username | `resend` |
   | Password | the API key from step 2 |

   Save.
4. Supabase → **Authentication** → **Rate Limits** → **Rate limit for sending emails**: raise it
   from the default (around 30 per hour) to what you expect at launch, for example 100.

Expect: the settings save without an error. Delivery itself is proven in step 9.

## Step 4 — Supabase sign-in settings (You)

In the production Supabase project:

1. **Authentication → Sign In / Providers → Email:**
   - **Confirm email**: on;
   - **Minimum password length**: 8 (the app also enforces 8 itself since ticket 40);
   - **Secure password change**: on. A password change then needs a recent sign-in, which limits
     what a stolen session can do (`docs/readiness/SECURITY_REVIEW.md`).
2. **Authentication → URL Configuration:**
   - **Site URL**: `https://www.kicker.news`;
   - **Redirect URLs**: add `https://www.kicker.news/auth/confirm` and
     `https://www.kicker.news/auth/confirm?next=/account/update-password`.
3. **Authentication → Emails → Templates.** Change only the link in each template:
   - **Confirm signup**:
     `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email`
   - **Reset password**:
     `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/account/update-password`
   - **Change email address** (only if you use it):
     `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email_change`

   These links work on any device. They open a short page with one button, so mail scanners that
   open links in advance cannot use them up. The button label depends on the link type:
   **Confirm your email** (sign-up), **Continue to reset your password** (reset),
   **Confirm your new email** (email change), and **Continue** for any other type. Leave the **Magic link** and **Invite user** templates
   alone: the app never sends them, and since ticket 40 it refuses links of those types.

Expect: each setting saves.

## Step 5 — Vercel and Sentry settings (You)

Vercel → the Kicker News project → **Settings**.

1. **General → Node.js Version**: `24.x`.
2. **Git → Production Branch**: `main`.
3. **Environment Variables**, filtered to **Production**. Check names, never paste values into
   chat:

   | Variable | Production should be |
   |---|---|
   | `CRON_SECRET` | Set: long and random |
   | `APP_BASE_URL`, `NEXT_PUBLIC_APP_BASE_URL` | `https://www.kicker.news` |
   | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Set |
   | `RESEND_API_KEY`, `NEWSLETTER_MAILING_ADDRESS` | Set |
   | `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Set. Sign-in, sign-up, password reset, emailed links and newsletter sign-up need them; without Upstash they refuse requests on purpose |
   | `REDIS_KEYSPACE` | Unset, or `prod-legacy` (any other value stops the app on purpose) |
   | `NEXT_PUBLIC_SENTRY_DSN` | Set. This is the only variable that turns Sentry on: it alone turns on error reporting and the newsletter Crons check-ins. `SENTRY_DSN` is not read, so a project that sets only `SENTRY_DSN` reports nothing. A change takes effect after a redeploy |
   | `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_AUTH_TOKEN` | Set (used at build time) |
   | `NEWSLETTER_DELIVERY_MODE` | `dry-run` now, before the merge; step 9 removes it (unset, production sends for real) |
   | `TEST_NEWSLETTER_EMAIL` | Your own address now, before the merge, for example `you+kicker@gmail.com`; step 9 removes it. Every send then goes only to that address |
   | `RESEND_API_BASE_URL` | Unset (local tests only) |
   | `AI_*`, `ANTHROPIC_API_KEY` | Unchanged; AI stays off unless you turn it on |

   Do not redeploy after adding the two newsletter settings: they take effect with the merge in
   step 8. Until then, the site you have today keeps its normal daily email.
4. **Preview** environment: `REDIS_KEYSPACE` is `preview` (or unset), and `TEST_NEWSLETTER_EMAIL`
   is unset.
5. **Sentry** (sentry.io → your organization → **Settings → Security & Privacy**): turn on
   **Prevent Storing of IP Addresses**. The app already drops IP addresses before sending. This
   is a backstop: the DSN is public, so anyone can send this project events that the app did not
   filter.

## Step 6 — Apply the database migration (You; Claude prepares)

One migration ships: `supabase/migrations/20261213_add_saved_article_length_limits.sql`. It adds
length limits to new saved stories and leaves existing rows alone.

1. Supabase → **SQL Editor** → **New query**.
2. Check that the two earlier migrations are applied. Paste each check, and expect one row each:
   ```sql
   select column_name from information_schema.columns
   where table_schema = 'public' and table_name = 'newsletter_subscriptions'
     and column_name in ('article_mode', 'sort_order');   -- expect 2 rows
   select column_name from information_schema.columns
   where table_schema = 'public' and table_name = 'saved_articles'
     and column_name = 'category';                         -- expect 1 row
   ```
   If a row is missing, run that earlier migration file first (both are safe to re-run).
3. Paste the whole migration file and click **Run**. It stops after 5 seconds rather than
   blocking readers if the table is busy; if that happens, run it again later.
4. Verify:
   ```sql
   select conname, convalidated
   from pg_constraint
   where conname = 'saved_articles_length_limits';
   ```
   Expect one row with `convalidated = false`, which means existing rows were not checked.

## Step 7 — Check email DNS (You)

1. Resend → **Domains** → `kicker.news`. Every record shows **Verified**: SPF (TXT), DKIM (TXT)
   and the MX record for the sending subdomain. If one is not verified, copy the exact name and
   value Resend shows into your DNS provider, wait, then click **Verify**.
2. DMARC: your DNS has a TXT record at `_dmarc.kicker.news`. Start with
   `v=DMARC1; p=none; rua=mailto:latest@kicker.news`, and tighten to `p=quarantine` after a few
   clean weeks.
3. Check from PowerShell:
   ```powershell
   Resolve-DnsName -Type TXT _dmarc.kicker.news
   Resolve-DnsName -Type TXT resend._domainkey.kicker.news
   ```

Expect: both return a record. Final proof is the real email in step 9 showing SPF, DKIM and DMARC
**PASS**.

## Step 8 — Pull request, CI and deploy

1. **Claude (after you approve "push the branch and open a pull request"):**
   ```powershell
   git push -u origin readiness/product-hardening
   gh pr create --base main --head readiness/product-hardening
   ```
2. **You:** in the pull request, wait for the `checks` and `e2e` jobs to turn green. Claude can
   watch them and fix failures after you approve.
3. **You:** open the Vercel **Preview** link from the pull request and check:
   - the homepage, filters, the "new stories" pill and `/newsletter`;
   - `https://<preview-url>/api/health/newsletter` shows `"deliveryMode":"dry-run"`.

   The preview uses the production database, so sign in only with your own test account.
4. **You:** GitHub → **Settings → Branches** → add a rule for `main`:
   - require a pull request;
   - require the `checks` and `e2e` status checks;
   - block force pushes.
5. **You (or Claude after you approve "merge"):** merge the pull request with **Create a merge
   commit**. Vercel deploys `main` to production. Merge early in the day, before 12:00 UTC, so
   steps 8 and 9 can finish before the 13:00 UTC send. Otherwise subscribers skip that day's
   email, because the safety settings hold it back.
6. **You or Claude (read-only checks):**
   - `https://www.kicker.news` loads;
   - `https://www.kicker.news/api/health/newsletter` shows `"deliveryMode":"dry-run"` and
     `"testGateActive":true`: the safety settings from step 5 are active;
   - `curl.exe -sI https://www.kicker.news` shows the security headers and
     `Strict-Transport-Security`;
   - `https://www.kicker.news/api/news?checkForUpdates=1` shows `X-Vercel-Cache: HIT` on a repeat
     request within a minute, because `app/api/news/route.ts` sends `public, s-maxage=60` when the
     feeds are healthy;
   - Sentry shows no new error groups in 30 minutes.
   - Sign in on `https://www.kicker.news` with your own test account. In the browser's developer
     tools (**Application** → **Cookies** in Chrome, **Storage** in Firefox), each
     `sb-…-auth-token` cookie shows **Secure**.
   - A POST to `/monitoring` naming another project is refused. In PowerShell, expect an error
     with `(403) Forbidden`:
     ```powershell
     Invoke-WebRequest -UseBasicParsing -Method Post -Uri https://www.kicker.news/monitoring -ContentType "application/x-sentry-envelope" -Body '{"dsn":"https://abc@o1.ingest.sentry.io/1"}'
     ```
   - After the site has been idle for 30 minutes or more, Vercel → **Logs**, search
     `[rss][snapshot]`: `failedFeeds` stays near its busy-hour level, not near 0;
     `articleCount` stays close to normal instead of falling to a few dozen; a cold instance
     can report slow feeds once. The full list of log lines is in
     [`PRODUCTION_READINESS.md`](PRODUCTION_READINESS.md#after-deploy-feeds-survive-idle-spells).

## Step 9 — One real newsletter to your own inbox (You)

1. Use the address you set as `TEST_NEWSLETTER_EMAIL` in step 5 (Gmail delivers `+` addresses
   to you).
2. On https://www.kicker.news, create an account with it. The confirmation email arrives:
   - click the link;
   - press the button on the page that opens;
   - you land signed in.

   This proves step 3 and step 4.
3. Account → Newsletter: subscribe (Daily).
4. The safety settings from step 5 are live: every send goes only to that address, and nothing
   is sent while `NEWSLETTER_DELIVERY_MODE` is `dry-run`.
5. Dry run first. In PowerShell:
   ```powershell
   $env:CRON = Read-Host "CRON_SECRET"
   curl.exe -H "Authorization: Bearer $env:CRON" "https://www.kicker.news/api/send-newsletter?email=you%2Bkicker%40gmail.com"
   ```
   Expect a summary naming one recipient and `dry-run`, and no email.
6. Live send to yourself:
   - remove `NEWSLETTER_DELIVERY_MODE` and redeploy (**Deployments → … → Redeploy**;
     `TEST_NEWSLETTER_EMAIL` stays set);
   - `/api/health/newsletter` shows `"deliveryMode":"live"` and `"testGateActive":true`;
   - run the same `curl.exe` command again.

   Then check the inbox:
   - the email arrived, and not in spam;
   - **Show original** shows SPF, DKIM and DMARC **PASS**;
   - a story link opens the right article;
   - **Unsubscribe** shows a confirmation page, and pressing its button unsubscribes you;
   - Account → Newsletter: subscribe again.
7. Remove `TEST_NEWSLETTER_EMAIL` and redeploy. `/api/health/newsletter` now shows
   `"deliveryMode":"live"` and `"testGateActive":false`. Run `Remove-Item Env:CRON`. From now on,
   do not trigger a send by hand: without the gate, a send without `?email=` goes to every
   subscriber. The 13:00 UTC schedule does the sending.
8. The next day after 13:00 UTC (8 a.m. Eastern in winter, 9 a.m. in summer):
   - Sentry → **Crons** → `newsletter-send` is OK;
   - `/api/health/newsletter` shows a recent `lastSuccessfulSendAt`;
   - `/api/health/newsletter` shows `"testGateActive":false` after `TEST_NEWSLETTER_EMAIL` was removed;
   - your inbox has the email.

## Step 10 — Test account afterwards (You)

Easiest: keep it. You receive every newsletter, which is a free daily check that sending works.

To delete it:
1. Supabase → **Authentication → Users** → find the address → copy its user id.
2. SQL Editor. Replace both placeholders, run the `select`s first, then the whole block:
   ```sql
   select id, email from auth.users where email = 'TEST_ADDRESS';  -- expect exactly one row
   begin;
   delete from public.email_open_events        where email = 'TEST_ADDRESS';
   delete from public.email_click_events       where email = 'TEST_ADDRESS' or user_id = 'USER_ID';
   delete from public.newsletter_sent_articles where email = 'TEST_ADDRESS' or user_id = 'USER_ID';
   delete from public.email_send_logs          where email = 'TEST_ADDRESS' or user_id = 'USER_ID';
   delete from public.newsletter_subscriptions where email = 'TEST_ADDRESS' or user_id = 'USER_ID';
   delete from public.saved_articles           where user_id = 'USER_ID';
   delete from public.user_preferences         where user_id = 'USER_ID';
   delete from public.user_alert_keywords      where user_id = 'USER_ID';
   commit;
   ```
3. Authentication → Users → the account → **Delete user**.

Only run this after step 2 confirmed the schema. It touches no other account.

## Rollback

| Problem | What to do | Who | Time |
|---|---|---|---|
| Anything wrong after deploy | 1. Vercel → **Schedules** → **Cron Jobs** → **Disable**. 2. **Deployments** → previous production deployment → **Promote**. The previous deployment runs the old sender, which ignores `NEWSLETTER_DELIVERY_MODE` and has none of the round 1 send fixes. Re-enable cron jobs only after a fixed deployment is live and `/api/health/newsletter` looks right | You | 2 minutes |
| Newsletter misbehaving | Vercel → set `NEWSLETTER_DELIVERY_MODE` = `dry-run` (Production) → Redeploy. Nothing is sent until you remove it | You | 2 minutes |
| Bad code on `main` | Cron jobs disabled first (as above). Then `git revert -m 1 <merge commit>` and push; Vercel deploys the revert | Claude (after you approve) | 5 minutes |
| Migration problem | SQL Editor: `alter table public.saved_articles drop constraint saved_articles_length_limits;` | You | seconds |
| Sign-up emails failing | Supabase → SMTP Settings → turn custom SMTP off (team-only email again); restore the old templates | You | minutes |

An Instant Rollback (**Promote** of an older deployment) pauses automatic production deploys
until you promote a deployment again, so a new push does not go live on its own.

No step deletes or rewrites existing data, so rolling back the code never needs a data restore.
