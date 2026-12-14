# Production rollout walkthrough

> **Updating the live site with this branch: use [PRODUCTION_UPDATE.md](PRODUCTION_UPDATE.md)** (owner decision, 2026-12-14). This file is reference only.

A beginner-friendly companion to [`PRODUCTION_RUNBOOK.md`](PRODUCTION_RUNBOOK.md), written to be
followed together with Claude Code, one step at a time. The runbook has the full reference
detail; this page says what each step is for, where to click, how to know it worked, and how to
back out.

**How we work through it:** you say "start step N". Claude explains anything unclear, runs the
parts it is allowed to run, and checks the results you report. Claude never sees your dashboards
or secrets. Never paste a password, API key or connection string into the chat; where a step
needs one, it shows how to type it into your own terminal.

**Who does what**
- **You:** anything in a dashboard (Supabase, Vercel, Resend, Sentry, Upstash, GitHub settings,
  DNS) and anything that needs a secret.
- **Claude:** local commands, read-only checks of the public site, DNS lookups, and, only after
  you say so for that exact action, the push, the pull request and the merge.

## The newsletter safety rule (read this first)

Real subscribers must not get an unexpected email while we test. Two settings and one fact
make that safe:

| Setting or fact | What it does |
|---|---|
| `TEST_NEWSLETTER_EMAIL` = your own address | Every newsletter send, scheduled or manual, goes only to that address. Both the old code (live today) and the new code obey it. |
| `NEWSLETTER_DELIVERY_MODE` = `dry-run` | The new code builds the email but sends nothing. The **old code ignores this setting.** |
| Vercel bakes settings into each deployment when it is built | A settings change reaches the site only after a redeploy, and **never** reaches an older deployment you roll back to. |

So:
1. **Step 7** sets both safety settings **before** the merge. The new deployment then starts
   with them, and no real subscriber can be emailed during verification.
2. **Step 14** removes them only after your own inbox proves everything works.
3. **For any code rollback, first disable cron jobs** (Vercel → your project → **Schedules** →
   **Cron Jobs** → **Disable**). A rolled-back deployment runs the old sender, which ignores
   dry-run and lacks the round 1 fixes against duplicate sends. Disabling cron jobs is a project
   setting: it takes effect at once and survives rollbacks and promotions.

Until the merge, the site you have today keeps sending its normal daily email. Nothing here
changes that.

**Timing:** the daily send runs at 13:00 UTC. If steps 12–14 cross 13:00 UTC, subscribers skip
that one day's email: the safety settings hold it back. To avoid that, start step 12 early in
the day.

---

## Step 1 — Review the branch (You; Claude runs the checks)
- **What:** read what changed and confirm every local check passes.
- **Why:** this is the last chance to catch a problem before it touches production.
- **Where:** your computer, in the repository folder.
- **Do:**
  - Read `docs/readiness/AUTONOMOUS_DECISIONS.md` (each decision says how to undo it) and
    `docs/readiness/SECURITY_REVIEW.md` (deferred and open decisions).
  - Ask Claude: "run the release checks". Claude runs `npm test`, `npm run lint` and
    `npm run build`, then the local stack and `npm run test:e2e:all`.
- **Check:** every command passes; Claude reports the results.
- **If it fails:** stop here. Claude diagnoses it locally; nothing in production has changed.

## Step 2 — Confirm the real database matches the code (You, then Claude)
- **What:** copy the production *schema* (table definitions, no data) and test the code
  against it.
- **Why:** the local test database was rebuilt from the code, because the real schema has never
  been seen. If production lacks a column the code uses, sign-in, saving or the newsletter would
  break after deploy.
- **Where:** Supabase → your project → **Connect** (top bar) → **Session pooler**; then
  PowerShell in the repository.
- **Do:** follow runbook step 2: find the password, copy the Session pooler string, and run
  `scripts\rollout\export-production-schema.ps1`. Its prompts hide what you type, the password
  never reaches a file, a log or the chat, and it refuses a dump with data rows. Then tell Claude
  "schema exported".
- **Check:** Claude reports `npm run schema:check` and the browser suite passing against your
  schema, and lists any difference.
- **If it fails:** stop. A difference is fixed in code (a new ticket) before deploying.
- **Lost password:** do not reset it until you have checked that nothing else uses it.
  - The app does not use it.
  - In Vercel → Settings → Environment Variables, look for names like `POSTGRES_URL`,
    `DATABASE_URL` or `POSTGRES_PASSWORD`. The app reads none of them, but another tool might.
  - In Supabase → SQL Editor, run the connections query from step 2's instructions. It shows
    who is connected as `postgres`.
  - Think of any outside tool you connected to the database yourself.

  If nothing else uses it, resetting it is safe.

## Step 3 — Sign-up and reset emails go through Resend (You)
- **What:** point Supabase's sign-in emails at Resend's SMTP server.
- **Why:** Supabase's built-in sender only reaches your own team. Without this, real readers
  never receive confirmation or password-reset emails.
- **Where:** Resend → **API Keys**; Supabase → **Authentication** → **Emails** →
  **SMTP Settings**.
- **Do:** runbook step 3: a sending-only key named `supabase-auth-smtp`, host
  `smtp.resend.com`, port `465`, user `resend`, sender `latest@kicker.news`. Then raise
  **Authentication → Rate Limits → emails** to about 100 per hour.
- **Check:** the settings save. Real delivery is proven in step 13.
- **If it fails:** turn custom SMTP off again. Supabase goes back to team-only email, and
  nothing else is affected.

## Step 4 — Sign-in settings and email templates (You)
- **What:** require confirmed emails, set the password rules, and change three email
  templates so their links open the app's confirmation page.
- **Why:**
  - the templates are what make emailed links safe from mail scanners;
  - the new links are the only ones this version accepts (`token_hash`);
  - **Secure password change** limits what a stolen session can do.
- **Where:** Supabase → **Authentication** → **Sign In / Providers** → **Email**; **URL
  Configuration**; **Emails** → **Templates**.
- **Do:** runbook step 4:
  - Confirm email **on**, minimum password **8**, Secure password change **on**;
  - Site URL `https://www.kicker.news` and the two redirect URLs;
  - change only the link line in **Confirm signup**, **Reset password** and (if used)
    **Change email address**;
  - leave Magic link and Invite alone.
- **Check:** each setting saves. Copy each template link back into the chat (it holds no
  secret) and Claude checks it character by character.
- **If it fails:** put the old template text back. The site you have today keeps working until
  the merge.

## Step 5 — Upstash (rate limiting) is ready (You)
- **What:** confirm the Upstash Redis database exists and production has its two variables.
- **Why:** the new code refuses sign-in, sign-up, password reset, emailed links and newsletter
  sign-up when it cannot reach Upstash. This is deliberate, so attackers cannot try passwords
  without limits.
- **Where:** console.upstash.com → your Redis database; Vercel → **Settings** →
  **Environment Variables** (Production).
- **Do:**
  - The database shows as active.
  - `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are set for Production. Check the
    names only, never paste the values into the chat.
  - `REDIS_KEYSPACE` is unset (or `prod-legacy`).
- **Check:** confirmed for real in step 12, when sign-in works on production.
- **If it fails later:** after deploy, sign-in shows "temporarily unavailable, please try
  again shortly". Fix the variables, then redeploy.

## Step 6 — Sentry (error reports) (You)
- **What:** make sure the new code can report errors, and that Sentry stores no IP addresses.
- **Why:** this version turns Sentry on only with `NEXT_PUBLIC_SENTRY_DSN`. A project that sets
  only `SENTRY_DSN` would silently report nothing.
- **Where:** Vercel → **Environment Variables** (Production); sentry.io → **Settings** →
  **Security & Privacy**.
- **Do:**
  - Set `NEXT_PUBLIC_SENTRY_DSN` (Production).
  - Keep `SENTRY_ORG`, `SENTRY_PROJECT` and `SENTRY_AUTH_TOKEN`.
  - In Sentry, turn on **Prevent Storing of IP Addresses**.
- **Check:** confirmed in step 12: Sentry receives events, and the tunnel refuses other
  projects.
- **If it fails:** errors simply go unreported; the site still works. Fix the variable, then
  redeploy.

## Step 7 — Production settings, including the newsletter safety gate (You)
- **What:** check every production variable, and turn on the two newsletter safety settings
  **before** the merge.
- **Why:** this is what keeps real subscribers from receiving anything while we verify (see the
  safety rule above).
- **Where:** Vercel → **Settings** → **Environment Variables**, filtered to **Production**;
  also **General → Node.js Version** and **Git → Production Branch**.
- **Do:**
  - Go through runbook step 5's table, checking names only.
  - Then **add**:
    - `TEST_NEWSLETTER_EMAIL` = an address you read, for example `you+kicker@gmail.com`;
    - `NEWSLETTER_DELIVERY_MODE` = `dry-run`.
  - Preview environment: `TEST_NEWSLETTER_EMAIL` unset, `REDIS_KEYSPACE` `preview` or unset.
  - Do **not** redeploy now. The new settings take effect with the merge in step 12.
- **Check:** both safety variables are listed under Production. Tell Claude the *names* you
  see; Claude compares them with the table.
- **If it fails:** nothing is live yet. Correct the variable.

## Step 8 — Email DNS (You; Claude can look the records up)
- **What:** confirm the `kicker.news` records that let mail servers trust your emails.
- **Why:** without SPF, DKIM and DMARC, confirmation and newsletter emails land in spam or
  bounce.
- **Where:** Resend → **Domains** → `kicker.news`, and wherever your DNS is managed.
- **Do:**
  - Every Resend record shows **Verified**.
  - A DMARC TXT record exists at `_dmarc.kicker.news`; start with `p=none`.
  - Ask Claude "check the DNS records". It runs `Resolve-DnsName` for DMARC and DKIM.
- **Check:** both lookups return a record. The final proof is the PASS lines in step 13.
- **If it fails:** copy Resend's exact record into your DNS, wait up to an hour, then click
  **Verify**.

## Step 9 — Apply the database migration (You; Claude prepares)
- **What:** add length limits for newly saved stories.
- **Why:** it stops oversized rows being written into the database. Existing rows are left
  alone.
- **Where:** Supabase → **SQL Editor** → **New query**.
- **Do:** only after step 2 passed. Run runbook step 6's two pre-checks, then the migration
  file, then the verify query.
- **Check:** one row named `saved_articles_length_limits` with `convalidated = false`.
- **If it fails:** if it timed out (the table was busy), run it again later. To undo:
  `alter table public.saved_articles drop constraint saved_articles_length_limits;`.

## Step 10 — Push, pull request and CI (Claude, after you approve)
- **What:** publish the branch to GitHub and open a pull request into `main`.
- **Why:** GitHub's CI reruns the checks on Linux, and Vercel builds a private preview.
- **Where:** Claude runs it; you watch on GitHub.
- **Do:** say "push the branch and open a pull request". Claude runs
  `git push -u origin readiness/product-hardening` and `gh pr create --base main`.
- **Check:**
  - The `checks` and `e2e` jobs turn green.
  - On the preview link, the homepage, filters, the "new stories" pill and `/newsletter`
    work.
  - `<preview-url>/api/health/newsletter` shows `"deliveryMode":"dry-run"`.

  The preview uses the production database, so sign in only with your own test account.
- **If it fails:** Claude reads the CI log and fixes it on the branch after you approve. CI runs
  on Linux; layout tests measured on Windows may need small adjustments.

## Step 11 — Protect `main` (You)
- **What:** require a pull request and green checks before anything reaches `main`.
- **Why:** this stops an accidental push from going straight to production.
- **Where:** GitHub → the repository → **Settings** → **Branches** → **Add rule** for `main`.
- **Do:** require a pull request; require the `checks` and `e2e` status checks; block force
  pushes.
- **Check:** the pull request now shows the required checks.
- **If it fails:** nothing breaks; only the protection is missing.

## Step 12 — Merge and check the live site (You, or Claude after you approve)
- **What:** merge with **Create a merge commit**; Vercel deploys `main` to production.
- **Why:** this is the launch of the new code. The safety settings from step 7 ship with it.
- **Where:** the pull request on GitHub; then the live site.
- **Do:** merge early in the day, ideally before 12:00 UTC. Then ask Claude "check
  production". It runs these checks, none of which changes anything:
  - https://www.kicker.news loads;
  - `/api/health/newsletter` shows `"deliveryMode":"dry-run"` and `"testGateActive":true`,
    which proves the safety gate is active;
  - the security headers and `Strict-Transport-Security` are present;
  - `/api/news?checkForUpdates=1` shows `X-Vercel-Cache: HIT` on a repeat request;
  - a POST to `/monitoring` naming another Sentry project is refused with 403 (the command is in runbook step 8).

  You check:
  - sign in with your own account;
  - in the browser's developer tools (**Application** → **Cookies**), the `sb-…-auth-token`
    cookie shows **Secure**;
  - Sentry shows no new error groups within 30 minutes.
- **If it fails:**
  1. Vercel → **Schedules** → **Cron Jobs** → **Disable**.
  2. **Deployments** → the previous production deployment → **Promote** (Instant Rollback).
  3. Tell Claude what you saw.

  The safety gate does not protect an older deployment, which is why cron jobs come first.

## Step 13 — Prove the emails work, to your own inbox only (You)
- **What:** a real sign-up, a password reset and one real newsletter, all to your own address.
- **Why:** this is the only proof that confirmation emails, reset emails, the newsletter,
  inbox placement and unsubscribe work for real.
- **Where:** https://www.kicker.news; your inbox; Vercel settings; PowerShell.
- **Do:**
  1. **Sign up** with the address from step 7. Open the confirmation email, press the button,
     and land signed in.
  2. **Password reset:**
     - sign out, then use "Forgot password";
     - open the email and press the button;
     - the page says **Signed in as** your address;
     - set a new password and sign in with it.
  3. **Account → Newsletter:** subscribe (Daily).
  4. **Dry run:** in PowerShell
     ```powershell
     $env:CRON = Read-Host "CRON_SECRET"
     curl.exe -H "Authorization: Bearer $env:CRON" "https://www.kicker.news/api/send-newsletter?email=you%2Bkicker%40gmail.com"
     ```
     Expect a summary naming one recipient and `dry-run`, and no email.
  5. **Live, to you only:**
     - Vercel: delete `NEWSLETTER_DELIVERY_MODE` (Production) and redeploy. Keep
       `TEST_NEWSLETTER_EMAIL`.
     - Claude confirms `/api/health/newsletter` shows `"deliveryMode":"live"` and
       `"testGateActive":true`.
     - Run the same `curl.exe` command.
- **Check:**
  - the email arrives, and not in spam;
  - **Show original** says SPF, DKIM and DMARC **PASS**;
  - a story link opens the right article;
  - **Unsubscribe** shows its page, and the button unsubscribes you;
  - subscribe again afterwards.
- **If it fails:**
  - put `NEWSLETTER_DELIVERY_MODE=dry-run` back and redeploy;
  - the test gate still limits everything to you;
  - Claude helps diagnose (DNS for spam, step 3 for missing auth emails).

## Step 14 — Open the newsletter to subscribers (You)
- **What:** remove the test gate.
- **Why:** after step 13, every part of sending has been proven on production.
- **Where:** Vercel → **Environment Variables** (Production).
- **Do:**
  - Delete `TEST_NEWSLETTER_EMAIL` and redeploy.
  - Run `Remove-Item Env:CRON` in PowerShell.
  - Do **not** trigger a send by hand: the 13:00 UTC schedule sends to everyone.
- **Check:**
  - Claude confirms `/api/health/newsletter` shows `"deliveryMode":"live"` and
    `"testGateActive":false`.
  - The next day after 13:00 UTC:
    - Sentry → **Crons** → `newsletter-send` is OK;
    - the health page shows a recent `lastSuccessfulSendAt`;
    - your inbox has the email.
  - After an idle spell, Vercel → **Logs** `[rss][snapshot]` looks normal (runbook step 8).
- **If it fails:**
  - newsletter wrong: set `NEWSLETTER_DELIVERY_MODE=dry-run` and redeploy; nothing is sent
    until you remove it;
  - code wrong: disable cron jobs first, then roll back (see below).

## Step 15 — The test account (You)
Keeping it is easiest: it gives you a free daily check that sending works. To delete it, follow
runbook step 10 (it only runs after step 2 confirmed the schema).

---

## Rollback quick reference

| Problem | Do this, in this order | Who |
|---|---|---|
| Newsletter misbehaving, code otherwise fine | Vercel: set `NEWSLETTER_DELIVERY_MODE=dry-run` (Production) → redeploy | You |
| Anything wrong with the new code | 1. **Schedules → Cron Jobs → Disable** 2. Deployments → previous production deployment → **Promote** 3. Tell Claude | You |
| After a rollback, a fix is ready | Claude prepares the fix on a branch (after approval). Promote the fixed deployment (this resumes automatic deploys). Check `/api/health/newsletter`, then **re-enable cron jobs** last | You and Claude |
| Bad code already on `main` | `git revert -m 1 <merge commit>` and push (Claude, after approval). Keep cron jobs disabled until the reverted deploy is checked | Claude / You |
| Migration problem | `alter table public.saved_articles drop constraint saved_articles_length_limits;` | You |
| Sign-in emails failing | Supabase → SMTP Settings → custom SMTP off; restore the old templates | You |

Notes:
- **Instant Rollback pauses automatic deploys** until you promote a deployment again, so a new
  push will not go live on its own.
- No step deletes or rewrites existing data, so a code rollback never needs a data restore.

## Decisions that stay yours

Deferred by you on 2026-12-14 (not built; the open risk and the alternatives are in
`SECURITY_REVIEW.md`):
- HttpOnly session cookies (needs an auth redesign);
- a script-blocking Content Security Policy (needs every page rendered per request, which
  removes the homepage cache).

Still open, not accepted on your behalf: reset and sign-up timing hints.

Privacy-page decisions (retention, legal entity, rights wording and six more) are listed in
`PRIVACY_DECISIONS.md`, each with a recommendation and whether it blocks launch.
