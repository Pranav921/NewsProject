# Updating the live site with this branch (short path)

Kicker News is already live. This is a normal update of the running app: it does not reconfigure
services that already work. It replaces `ROLLOUT_WALKTHROUGH.md` for this deploy; that file and
`PRODUCTION_RUNBOOK.md` stay as reference.

## What the branch actually needs (checked against `origin/main` on 2026-12-14)

| Area | Needed for this deploy | Evidence |
|---|---|---|
| Database | **Apply migration `20261030`** (`scripts/rollout/apply-20261030.sql`) before the merge. | The read-only compatibility query (2026-12-14) found production without `newsletter_subscriptions.sort_order` and `saved_articles.category`. The code live today already reads and writes both, as does this branch, so saving stories and the newsletter settings are probably failing on the live site now. The migration only adds the two columns; existing rows get the current order and no topic. The branch adds no other table or column. Its duplicate-send protection reuses `last_sent_at`. Its new status values (`in_progress`, `locked`) never reach the database. Migration `20261213` (saved-article length limits) is optional: `lib/saved-articles.ts` already caps those fields. |
| Environment variables | **None.** One temporary safety variable for the test send. | The branch reads two new names: `NEWSLETTER_DELIVERY_MODE` (unset means live in production) and `RESEND_API_BASE_URL` (tests only). Upstash and `APP_BASE_URL` were already required by the live code, and the live health check shows the base URL and Resend key are set. The live client bundle already carries the public Sentry DSN, the only one the branch reads. |
| Supabase auth settings | **None.** | Sign-up works with "Confirm email" on or off. The app enforces 8-character passwords itself. The new links are built from the template, so the redirect allow-list is not involved. |
| Email templates | **Two link lines**, changed right after the deploy. | **Reset password** must change, because password reset is new and needs the `/auth/confirm` link. **Confirm signup** turns on the new confirmation page; without the change, sign-up still works as it does today. |
| Cron | Unchanged (`/api/send-newsletter`, daily at 13:00 UTC). | `vercel.json` is the same as on `main`. |

**Deferred (optional):**
- migration `20261213`;
- "Confirm email", the minimum password length and Secure password change;
- the Sentry IP setting and branch protection;
- the privacy-page update (owner decisions 2, 4, 7, 8 and 9);
- the 90-day event deletion job and the deletion procedure;
- HttpOnly cookies and a script-blocking CSP.

The deploy changes no existing users, subscriptions, saved articles, analytics or AI settings.

## Found in production, not caused by this branch

The compatibility check (`node scripts/rollout/check-production-catalog.mjs <csv>`, 100 of 107
checks pass) also found the following:

- **Row level security is off** on `email_send_logs`, `newsletter_sent_articles`,
  `email_open_events` and `email_click_events`, and none of them has a policy.
  - The public key in every visitor's browser may be able to read or change these rows through
    the Supabase REST API. They hold subscriber emails, send history, and the IP addresses and
    user agents of opens and clicks.
  - The fix is `scripts/rollout/enable-email-tables-rls.sql`: it turns RLS on and adds one
    policy that lets a signed-in user read only their own send history.
  - It works with both the live code and this branch. Everything else that uses these tables
    goes through the service role key.
  - **The owner decides** whether to apply it. Claude recommends applying it together with the
    migration.
- `newsletter_subscriptions` has no unique `user_id`. A user with two subscription rows would see
  an error on the account and newsletter pages. The same is true today. Not a blocker.
- The open and click events record `opened_at` and `clicked_at` instead of `created_at`. The
  analytics code already reads those columns. Not a blocker.
- A `profiles` table and an `auth.users` trigger, `on_auth_user_created` →
  `public.handle_new_user()`, exist. They matter only for the deferred deletion procedure.

## Outcome (2026-12-14 to 2026-12-15)

Deployed with PR #8 (merge `6a32fab`, 21:01 UTC). Verified on production with a disposable
plus-address account (`+kickertest`) through an automated browser; the owner's own account was
not used:
- sign-up and the confirmation email;
- saving a story;
- one gated test send (sent to the test address only; every other subscriber was skipped),
  delivered to the inbox with SPF, DKIM and DMARC passing;
- layout at desktop and phone widths;
- all 41 tracked links, with the clicks and opens recorded;
- unsubscribe by link, by the confirm button and by one-click POST;
- password reset, including that the old password stops working.

`TEST_NEWSLETTER_EMAIL` was removed and production redeployed at about 00:17 UTC. Health then
showed `testGateActive: false`.

Found and fixed in Supabase → Authentication on 2026-12-15. Both problems predate this branch:
- **Site URL** was `http://localhost:3000` and **Redirect URLs** was empty, so every confirmation
  link landed on localhost. They are now `https://www.kicker.news` and `https://www.kicker.news/**`.
- **Confirm signup** template: the link is now the `token_hash` form listed under step 6.
  Retested at 00:33 UTC with a second disposable account, `+kickertest2`. Its emailed link
  confirmed the account and signed it in from a browser that had none of the sign-up's cookies.

Cleanup at 00:35 UTC deleted both test accounts and every record linked to their account IDs, and
nothing else:
- all test counts went to 0, and the owner's account was kept;
- every other count (accounts, subscriptions, send logs, sent articles, opens, clicks, saved
  articles and profiles) was the same before and after.

Health afterwards showed `testGateActive: false`, with `lastSuccessfulSendAt` back at the
2026-12-14 13:04 UTC send. The first scheduled send under the new code is 2026-12-15 at 13:00 UTC.

### Prerequisite before any marketing: move auth emails to Resend SMTP (not done yet)

Supabase sends at most **2 auth emails per hour for the whole project**: sign-up confirmations,
password resets and email changes combined. Supabase marks this service as not for production.
Once more than 2 people an hour sign up or reset a password, the extra emails are not sent. Fix
this before any marketing push. This was confirmed on 2026-12-15: a third sign-up within the hour
was refused (HTTP 429), and the reader saw "Too many attempts. Wait a minute and try again."

To move auth email to the existing Resend account (about 5 minutes, owner only, because it needs
a key):
1. Resend → API Keys → Create: name it `supabase-auth-smtp`, permission **Sending access**,
   domain `kicker.news`. A separate key can be revoked without touching the newsletter's key.
2. Supabase → Authentication → Emails → **SMTP Settings** → enable custom SMTP:
   - sender `no-reply@kicker.news`, sender name `Kicker News`;
   - host `smtp.resend.com`, port `465`;
   - username `resend`, password the new API key.

   Save.
3. Supabase → Authentication → **Rate Limits** → "Rate limit for sending emails": raise it from 2
   (for example to 30 per hour). It can only be changed once custom SMTP is on.
4. Check: request a password reset for a test address. The email should come from
   `no-reply@kicker.news` and appear under Resend → Emails.

## Newsletter safety

`TEST_NEWSLETTER_EMAIL` (Production only) is set **before** the merge. The send route then keeps
only that address's subscription, in memory, before anything is sent or written
(`app/api/send-newsletter/route.ts`), so other subscribers are not touched. Vercel applies
variable changes to new deployments only: the deployment live today keeps sending normally, and
the merge deployment starts with the gate on.

- Merge after the day's 13:00 UTC send.
- Remove the gate and redeploy before the next 13:00 UTC send.
- If that slips, subscribers miss one day's email. Nobody gets an unintended one.

## Steps

| # | Who | Step | Check |
|---|---|---|---|
| 1 | Owner | Supabase → SQL Editor: run `scripts/rollout/production-compatibility.sql` (read-only), then Export → Download CSV. | **Done 2026-12-14.** Findings above. |
| 2 | Owner, after approving it | Supabase → SQL Editor: paste and run `scripts/rollout/apply-20261030.sql`. If approved, also run `scripts/rollout/enable-email-tables-rls.sql`. Either can run before the push, because the live code works with both. | Each ends with a result table: two column rows for the migration, and four tables with `rls_enabled = true` for the RLS script. **Migration applied 2026-12-14:** `sort_order` text, not null, default `'default'`; `category` text, nullable. |
| 3 | Claude, after approval | Push the branch and open the pull request. | CI passes and the Vercel preview builds. |
| 4 | Owner | Vercel → Settings → Environment Variables: add `TEST_NEWSLETTER_EMAIL` = the test inbox, **Production** only. Do not redeploy. | Saved. |
| 5 | Claude, after approval | Merge the pull request; Vercel deploys production. | `/api/health/newsletter` shows `testGateActive: true` and `deliveryMode: "live"`. Claude checks desktop and mobile UI, news, filters and the new-stories button. |
| 6 | Owner | Supabase → Authentication → Emails. First save the current link lines, then change them. | Each template saves. |
| 7 | Owner | Account tests on kicker.news, with Claude checking each result. | See "Verification". |
| 8 | Owner | Vercel: delete `TEST_NEWSLETTER_EMAIL`, then Deployments → current production → Redeploy. | Health shows `testGateActive: false`. |
| 9 | Owner | Clean up: Supabase → Authentication → Users → delete the test user. Claude provides SQL, scoped to the test address, for its leftover newsletter rows. | The test address is gone. |

Template links for step 6 (change only the link):
- **Confirm signup:** `https://www.kicker.news/auth/confirm?token_hash={{ .TokenHash }}&type=email`
- **Reset password:** `https://www.kicker.news/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/account/update-password`

## Verification

**Claude checks, read-only:**
- the UI on desktop and on a phone;
- news loading, filters and the new-stories button;
- the health endpoint;
- the AI routes answering without a model call (a signed-out request is refused before any paid call).

**The owner checks** (each needs an inbox or a password):
1. Sign in with an existing account. Save a story, then find it under Saved stories. This path
   needed migration `20261030`.
2. Register the test account, then confirm it from the email.
3. Subscribe it to the Daily newsletter.
4. Vercel → Settings → Cron Jobs → `/api/send-newsletter` → **Run**. Only the test inbox receives the email. Check the inbox, the spam folder, the links and the unsubscribe link.
5. Unsubscribe from the email's link.
6. "Forgot password?" for the test account: the page says "Signed in as …", and the new password works.
7. Optional: open the AI briefing once while signed in. It is usually served from cache.

## Rollback

1. Vercel → Settings → **Cron Jobs → Disable**. This takes effect at once and survives
   rollbacks.
2. Vercel → Deployments → the previous production deployment (`24df74d`, 2026-11-15) →
   **Instant Rollback**. Later pushes to `main` no longer go live automatically until that
   deployment is promoted again.
3. Supabase → Emails: paste back the saved link lines. The old app has no `/auth/confirm` page.
   Keep the corrected Site URL: the old app also sends confirmations to the Site URL.
4. Re-enable cron jobs once Claude has confirmed the state.

Leave the database as it is. The code on `24df74d` also reads and writes the two new columns.
It also works with RLS on, because its account page reads only the user's own send history.
