# 28: Local test accounts, local newsletter sends and a self-test of the local stack

**What to build:** Ticket 26 makes `npm run dev` run against the isolated local Supabase stack,
with Auth emails and captured newsletters in the stack's Mailpit inbox
(`http://127.0.0.1:55424`). This ticket adds the tools that make that setup practical, and a
self-test that proves sign-up, sign-in, password reset and newsletter capture work end to end
against it.

- `npm run local:accounts` manages local test accounts on the local stack only:
  - `create <name>` makes a confirmed account `kicker-local+<name>@example.com` and prints its
    generated password once;
  - `list` shows them;
  - `delete <email>` and `delete --all` remove the auth user and every row the account owns, in
    every table `scripts/e2e-identity.mjs` knows (reuse that logic, do not copy it).
- `npm run local:newsletter` triggers the send route on the running local dev server, using the
  cron secret from the local environment builder. `--reset` first clears `last_sent_at` for
  local test accounts so they are due again. It prints where to see the result (Mailpit).
- `npm run dev:check` is a self-test. It starts the isolated server in local accounts mode on a
  free port in 3390 to 3399 (ticket 26 allowlisted that range), then:
  1. signs up a disposable local identity through the app;
  2. finds the confirmation email in Mailpit and confirms it through its link;
  3. signs in;
  4. requests a password reset, follows the email link and sets a new password, then signs in
     with it;
  5. subscribes the identity to the newsletter and runs a captured send, which arrives in
     Mailpit;
  6. deletes the identity, stops the server and prints a pass or fail line per step.

**Blocked by:** 26

**Status:** ready-for-agent

**Risk:** high

**Size:** medium

**Milestone:** no

**Before and after:** no

## Acceptance criteria

- [ ] [critical] `local:accounts`, `local:newsletter` and `dev:check` run ticket 26's isolation
  guard first, and refuse to run unless both hold:
  - the Supabase URL is the loopback stack;
  - the service-role key came from `npx supabase@3.6.0 status --workdir e2e`, not from an env
    file.

  Refusal messages name the variable, never its value.
- [ ] [critical] `local:accounts` only ever creates, lists or deletes addresses matching
  `kicker-local+<name>@example.com`; any other address is refused. Deletion removes the auth
  user and that account's rows in every table `scripts/e2e-identity.mjs` lists, and reports
  what it removed.
- [ ] `local:newsletter` sends through the existing `capture` mode only, and `--reset` touches
  only `kicker-local+` and `kicker-e2e+` subscriptions.
- [ ] `npm run dev:check` runs the six steps above. It exits non-zero when any step fails and
  always deletes its identity and stops its server, even after a failure. Its output contains
  no keys, passwords or confirmation links.
- [ ] Unit tests in `tests/local-dev-env.test.mjs`, or a new `tests/local-accounts.test.mjs`,
  cover:
  - the address rule (accepted and refused examples);
  - the refusal for a non-loopback stack and for a service-role key from an env file;
  - `--reset`'s address filter.
- [ ] `README.md`'s "Local development" section adds test accounts, local newsletters (where to
  read them in Mailpit) and `npm run dev:check`.
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes

## Must not change

- Ticket 26's environment builder and guard behaviour, the browser suites, delivery-mode rules,
  `.env.local` (never read or touched) and production behaviour.

## Decisions

- Owner's brief: local sign-up, sign-in and password reset must work, mail must be captured
  locally, and test accounts must be safe to create and delete.

## Constraints

- No new dependencies. Never call hosted services.

## Relevant files

- package.json
- scripts/e2e-identity.mjs
- e2e/support/guard.ts
- e2e/backend/capture-server.ts
- README.md

## Out of scope

- Seeding production-like data, or any tool that can point at a non-local project.
