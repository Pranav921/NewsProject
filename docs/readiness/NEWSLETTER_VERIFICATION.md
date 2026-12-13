# Newsletter verification

`e2e/backend/newsletter-journey.spec.ts` drives the whole newsletter experience with one
disposable reader, `kicker-e2e+<run-id>-journey@example.test`, against the local Supabase stack
and the local capture server. No hosted service is contacted and no email leaves the machine.

## Steps and what each proves

| Step | What happens | What it proves |
|---|---|---|
| 1. Create user | A confirmed user is made through the local admin API | The run starts from a known, synthetic account |
| 2. Sign in | Email and password through the sign-in panel | A confirmed reader can sign in |
| 3. Subscribe | Weekly on `/newsletter`, then the list (compact) format in account settings, as `/newsletter` has no format control | Both pages save preferences |
| 4. Reload | The pages and the database row are read again | The preferences persisted |
| 5. Send | `/api/send-newsletter?email=<identity>` with the run's local cron secret | Exactly one request, to the reader only, with the weekly subject, at most 40 stories, both `List-Unsubscribe` headers, HTML under 100,000 bytes and the unsubscribe link inside it |
| 6. Tracked link | One article link from the email is requested | It redirects to that article and records exactly one click for the send log |
| 7. Tampered link | The same link with a foreign URL | It redirects to the homepage and records nothing |
| 8. Second send | The send is triggered again the same day | Nothing more is captured |
| 9. Daily | The frequency is changed in account settings | The change persisted |
| 10. Unsubscribe | The emailed link is opened, then confirmed | Opening it changes nothing; confirming sets `is_active=false` |
| 11. Resubscribe | From `/newsletter` | The subscription is active again and the format is still compact |
| 12. Cleanup | The identity tool removes the reader | No user or row remains for the identity |

The sender only mails recent stories, so backend global setup writes a copy of
`e2e/fixtures/news.json` to `.next/e2e-news.json` with every date moved forward to the present.

## Delivery guarantee

At most one email per subscriber per New York day, and no repeat within the subscriber's cadence
after an unclear provider response. A provider outage can delay or skip a reader's email but never
duplicates it. The journey does not exercise unclear responses; `tests/newsletter-send.test.mjs`
covers them with fakes.

## How to run it

Docker must be running, and ports 3300 to 3302 free. See `E2E_COVERAGE.md`.

```sh
npx supabase@3.6.0 start --workdir e2e
npm run test:e2e:all -- newsletter-journey
npx supabase@3.6.0 stop --workdir e2e
```

## How to read the captures

In `ui-evidence/` (not committed). Each run replaces the journey's files.

| File | Content |
|---|---|
| `newsletter-journey/*.png` | One screenshot per step, numbered as above. Steps without an app page (1, 6, 8, 12) show what the test observed. Step 5 shows the captured email |
| `newsletter-journey/email.html` | The captured email HTML, as sent |
| `newsletter-journey/request.json` | The captured request headers with `authorization` redacted, plus sender, recipient, subject and the email's `List-Unsubscribe` headers |
| `manifest.json` | Captures with `journey: "newsletter"`; `measurements.durationMs` is the step's time |

Timings come from `next dev`, which compiles routes on first use. They are not performance figures.
The raw request, key included (a fixture value), is in `.next/e2e-captures/`.

## What it does not prove

- Real inbox delivery: the capture server only stands in for Resend's `POST /emails`.
- Spam placement.
- Provider DNS: SPF, DKIM and DMARC.
- Gmail clipping in the real client: only the HTML size is checked.
- Production data: the schema is reconstructed (`e2e/supabase/BASELINE_NOTES.md`), the news is a
  fixture, and existing subscribers, settings and the cron schedule are not exercised.

## Staged production plan

For the one approved test account (the address in `TEST_NEWSLETTER_EMAIL`) only. This test does not
run any of it. Stop at the first unexpected result.

| Stage | Action | Approval |
|---|---|---|
| 1 | Check the production settings, including `TEST_NEWSLETTER_EMAIL`, so that the sender can reach no one else | needs owner approval |
| 2 | Check SPF, DKIM and DMARC for `kicker.news` in DNS and in the Resend dashboard | needs owner approval |
| 3 | Sign in as the test account, subscribe and save its preferences | needs owner approval |
| 4 | Trigger one send with `?email=<test account>` while delivery mode is `dry-run`, and review the report | needs owner approval |
| 5 | Trigger one live send with `?email=<test account>` | needs owner approval |
| 6 | In the real inbox, check arrival, spam placement, the authentication results in the original message, and whether Gmail clips it | needs owner approval |
| 7 | Open one article link, then unsubscribe and resubscribe | needs owner approval |
| 8 | Run `scripts/e2e-identity.mjs` only if the account's address matches the test identity pattern (dry run first, then `--apply` with `--allow-remote`); otherwise leave its records | needs owner approval |
| 9 | Restore any setting changed for the test | needs owner approval |

`TEST_NEWSLETTER_EMAIL` limits every send, including the daily cron, to that address while it is
set, so stage 9 matters: other subscribers receive nothing until it is removed.
