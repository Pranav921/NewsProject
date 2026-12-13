# Production readiness

Settings that live outside this repository. The owner confirms each one.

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
