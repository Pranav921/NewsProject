# Production readiness

Settings that live outside this repository. The owner confirms each one.

## CI and deploys

CI (`.github/workflows/ci.yml`) runs lint, type check, unit tests, the build and a production
dependency audit (high and above) in `checks`, and the public browser suite in `e2e`. It does not
block a merge or a deploy by itself. To make it do so:

- [ ] **First run passes.** Push the branch and open a pull request: `checks` and `e2e` are green.
- [ ] **`main` is protected** (GitHub → Settings → Rules or Branches): changes need a pull request,
      the `checks` and `e2e` status checks must pass, direct pushes and force pushes are blocked,
      and administrators cannot bypass the rule.
- [ ] **Vercel production deploys only from `main`** (Project → Settings → Git: the Production
      Branch is `main`). Do not deploy to production from a local checkout (`vercel --prod`).
- [ ] **The production commit is recorded** after each production deploy (the Vercel deployment
      page shows it):

      Commit: `________` · Date: `________`

The Node version is set in `.nvmrc` and `package.json` `engines` (change both together). Vercel
only honors the major version, so production runs the latest release of that major.

## Supabase Auth

In the production Supabase project:

- [ ] **Confirm email** is on.
- [ ] **Custom SMTP** is configured. The default SMTP only delivers to team members, so real
      readers would get no confirmation or reset email.
- [ ] **Site URL** is `https://www.kicker.news`.
- [ ] **Redirect allowlist** contains `https://www.kicker.news/auth/confirm`. Password reset links
      add a query string, so also add
      `https://www.kicker.news/auth/confirm?next=/account/update-password`.
- [ ] **Minimum password length** is 8.
- [ ] **Email templates** (Confirm signup, Reset password) are reviewed: sender, wording and link.
      The default `{{ .ConfirmationURL }}` link works, but only in the browser that asked for it.
      For links that also work on another device, use:
  - Confirm signup: `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email`
  - Reset password:
    `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/account/update-password`

The app also needs `APP_BASE_URL=https://www.kicker.news`: the emailed links are built from it.

## Security headers

`next.config.ts` sends these with every page and API response:

- `Content-Security-Policy: frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=(), interest-cohort=()`
- `X-Frame-Options: DENY`

The app does not set HSTS itself. In Vercel:

- [ ] **HSTS** is confirmed on the production domain: `curl -sI https://www.kicker.news` shows a
      `Strict-Transport-Security` header.

## Database migrations

In the production Supabase project:

- [ ] `supabase/migrations/20261213_add_saved_article_length_limits.sql` is applied. The browser
      writes saved stories directly, so until then their length limits hold only in the app.
