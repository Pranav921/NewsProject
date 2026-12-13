# 38: Development and local builds do not load the Sentry build plugin

**What to build:** Round 2 profiling (`docs/readiness/evidence/round2/dev-startup.json`) measured
`next dev` ready in 4.1 s, but the first homepage request takes 27.1 s.
- Loading `next.config.ts` alone takes 9.1 s, and `require("@sentry/nextjs")` is 6.0 s of that
  (813 modules), because the file imports `withSentryConfig` at the top.
- The same cost hits every `next build` and `next start`: the browser-test servers, the
  workflow's build check and CI.
- Locally the plugin does nothing useful: there is no DSN, no auth token, and no source maps to
  upload.

After this change `next.config.ts` loads `@sentry/nextjs` only when the build needs it:
- on Vercel (`VERCEL=1`);
- or when `SENTRY_AUTH_TOKEN` or `NEXT_PUBLIC_SENTRY_DSN` is set.

Otherwise it exports the plain config.

**Blocked by:** none

**Status:** ready-for-agent

**Risk:** medium

**Size:** medium

**Milestone:** no

**Before and after:** no

## Acceptance criteria

- [ ] [critical] The decision to wrap is a small pure function, for example
  `shouldUseSentryBuildPlugin(env)`. It returns true when `VERCEL=1`, or when `SENTRY_AUTH_TOKEN`
  or `NEXT_PUBLIC_SENTRY_DSN` is non-empty, and false otherwise. Unit tests in
  `tests/sentry-build-config.test.mjs` cover each case.
- [ ] [critical] When it returns true, the exported config equals today's: the same
  `withSentryConfig` options (tunnel route, source maps, org and project, and so on), the same
  security headers and the same `distDir` rule. Existing tests in
  `tests/sentry-build-config.test.mjs` pass unchanged, or are extended rather than weakened.
- [ ] When it returns false, `@sentry/nextjs` is never imported while the config loads (use an
  async config export or a dynamic `import()`, after reading `node_modules/next/dist/docs/` on
  `next.config.ts` and async configs). Security headers, `distDir` and every other option are
  unchanged. A unit test proves the module is not imported in that case.
- [ ] Runtime Sentry (`instrumentation-client.ts`, `sentry.server.config.ts`,
  `sentry.edge.config.ts`, `lib/sentry.ts`) is unchanged.
- [ ] `README.md` notes that local builds skip the Sentry build plugin and Vercel builds use it.
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes
- [ ] [checks] `npm run build` passes

## Must not change

- Production builds on Vercel (same plugin and options), runtime error reporting and its privacy
  allowlist, security headers, and the e2e `distDir` rule.

## Decisions

- Owner's brief: improve local development startup and compilation speed with measured evidence.
  The lead measures before and after with `scripts/perf/dev-startup.mjs`.

## Constraints

- No new dependencies.

## Relevant files

- next.config.ts
- tests/sentry-build-config.test.mjs
- README.md

## Out of scope

- Moving the repository out of OneDrive or deleting caches (owner steps), and Turbopack
  settings.
