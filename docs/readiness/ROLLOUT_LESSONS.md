# Production rollout lessons (Kicker News, 2026-12-14 to 2026-12-15)

Input for the next upgrade of the global efficient-dev workflow. The change itself belongs in a
separate maintenance session, not in this project.

## Manual interactions that were not needed

1. **Dashboard work came back to the owner as screenshots.** The owner ran SQL queries and pasted
   result screenshots, and edited settings by hand, until Claude in Chrome was connected late in
   the rollout. After that, Claude did all of these itself:
   - the Supabase settings, templates and SQL;
   - the Vercel variable, redeploy and cron Run;
   - reading the test emails in Gmail.

   **Proposal:** at the start of any production rollout, check for a browser connector and offer
   to connect it once. Plan the owner's steps around it.
2. **The test address was the owner's personal account.** This was found only after the owner had
   set it as the newsletter gate, so the gate had to be changed and redeployed. **Proposal:**
   propose a dedicated plus-address, such as `name+product-test@…`, from the start, and check
   it with a read-only "does this address exist" query before it goes into any setting.
3. **"Don't click the link" did not work.** The owner clicked the single-use confirmation link
   anyway. **Proposal:** never rely on a person not clicking. Have the automation read the email,
   either through the browser connector or a downloaded `.eml`, and open the link itself.
4. **"Set the variable" and "redeploy" were separate owner steps.** Vercel applies variable
   changes only on redeploy and shows a Redeploy button right after the change. **Proposal:**
   treat them as one step.
5. **Several facts went to the owner that Claude could check read-only:**
   - Supabase's redirect target: a credential-free probe works, `GET
     <supabase>/auth/v1/verify?token=x&type=signup&redirect_to=<app>/auth/confirm`, then read
     the `Location` header;
   - the deployment list;
   - when a variable last changed.

## Human steps that cannot be automated (batch them)

- Vercel asked for an emailed one-time code before a production redeploy. Entering one-time codes
  is the owner's job.
- Secrets such as the Resend key for SMTP are entered by the owner, never by Claude.
- Approval for each production change, real email send and account creation.

## Automation limits hit

- The browser connector blocks JavaScript tool output that contains query strings or tokens.
  Change pages with JavaScript, but read the results from screenshots or page text.
- The safety classifier refuses probes of production tables with the public anon key. Read data
  through the owner's SQL editor session instead.
- Without the Vercel CLI or `CRON_SECRET`, a cron run is possible only through the dashboard.
- Vercel preview deployments sit behind Vercel SSO. Checking one needs a share link or a bypass
  token.
- Supabase's built-in email service allows 2 auth emails an hour per project. That caps how many
  auth-email tests can run, so read Authentication → Rate Limits before planning them.
- The checker reported two false failures:
  - a homepage URL compared without normalising the trailing slash;
  - a page read before waiting for it to render.

  **Proposal:** normalise URLs before comparing, and always wait for the expected element.

## Gap in the pre-deploy audit

The readiness checks covered the database schema but not Supabase Auth settings. Production had
these problems:
- Site URL `http://localhost:3000`;
- an empty redirect list;
- the built-in mail service;
- a 2-per-hour email limit.

**Proposal:** add an auth-settings check to every rollout of a Supabase app: Site URL, redirect
URLs, email templates, SMTP provider and email rate limit.

## What worked and should stay

- A plus-address disposable account, the `TEST_NEWSLETTER_EMAIL` gate, and a health endpoint
  that reports whether the gate is on.
- Cleanup by exact account IDs, with guards that stop and change nothing if a record is not a
  test record. It was tested on a local stub database before it ran on production.
- Verification from the real received email (`.eml`): headers, SPF, DKIM and DMARC, every link,
  layout at two widths, without tokens appearing in any output.
