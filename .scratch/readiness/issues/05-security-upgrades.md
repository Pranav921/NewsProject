# 05: Upgrade Next.js and Sentry to versions without critical/high advisories

**What to build:** Upgrade the framework and Sentry SDK to the patched non-major releases approved
by the owner. This removes the critical and high advisories (RSC denial of service, cache
poisoning, proxy bypass, and Sentry tunnel bypass) without changing app behaviour.

**Blocked by:** 04

**Status:** ready-for-agent

**Risk:** high

**Size:** medium

**Milestone:** no

**Before and after:** no

## Acceptance criteria

- [ ] [critical] `package.json` and `package-lock.json` pin `next` 16.5.1 and `eslint-config-next` 16.5.1, and require `@sentry/nextjs` ^10.78.0. No other dependency changes beyond what npm resolves for these.
- [ ] [critical] Breaking or behavioural changes between Next 16.2 and 16.5 that affect this app are found in the installed docs (`node_modules/next/dist/docs/`, including the upgrade guides), adapted where needed, and listed in `docs/readiness/UPGRADES.md` with the files touched. Cover at least the proxy, route handler config, caching, `next/image` and the Turbopack build.
- [ ] [critical] Sentry privacy guarantees are unchanged:
  - the strict allowlist `beforeSend`/`beforeSendTransaction`/`beforeSendSpan` is registered in client, server and edge;
  - session and replay integrations stay disabled;
  - `sendDefaultPii` is false;
  - the existing `tests/sentry-privacy.test.mjs` and `tests/sentry-build-config.test.mjs` pass unmodified (or with changes justified in `UPGRADES.md`).
- [ ] [owner] `npm audit --omit=dev` reports 0 critical and 0 high advisories. This is a registry query, run by the lead after the run.
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes
- [ ] [checks] `npm run build` passes

## Must not change

- App behaviour, routes, and the Sentry tunnel route path `/monitoring`.
- Source maps are uploaded only on Vercel builds.

## Decisions

- Owner approved these upgrades (D3, 2026-12-12).

## Relevant files

- package.json
- package-lock.json
- next.config.ts
- sentry.server.config.ts
- sentry.edge.config.ts
- instrumentation-client.ts
- instrumentation.ts
- lib/sentry.ts
- proxy.ts

## Dependencies

- `next@16.5.1`
- `eslint-config-next@16.5.1` (dev)
- `@sentry/nextjs@^10.78.0`

## Checks

- build
- e2e

## Security

- This closes the advisories in AUDIT_LEDGER KN-17. Telemetry privacy must not regress.

## Out of scope

- Major upgrades, and React upgrades beyond what Next pins.
