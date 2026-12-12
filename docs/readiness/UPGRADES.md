# Dependency upgrades

## Ticket 05: Next.js 16.2.0 → 16.5.1, Sentry 10.51.0 → 10.78.0 (KN-17, decision D3)

`next` and `eslint-config-next` are pinned at 16.5.1; `@sentry/nextjs` is `^10.78.0`
(lockfile: 10.78.0). `npm audit --omit=dev` is run separately by the lead.

### Next.js 16.2 → 16.5

Source: `node_modules/next/dist/docs/` (version histories and
`app/guides/upgrading/version-16.md`).

| Area | Finding | Action |
| --- | --- | --- |
| Proxy | No 16.3–16.5 changes found. `proxy.ts` already uses the Next 16 name. | None |
| Route handler config | `dynamic`, `revalidate`, `runtime`, `maxDuration`: no changes found. The new `instant`, `prefetch` and `ensureStatic` exports are unused. | None |
| Caching | Cache Components is not enabled. The app's `fetch` options (`cache: "no-store"`, `next.revalidate`) need no change. `experimental.prefetchInlining` is on by default since 16.3 (link prefetch requests only). | None |
| `next/image` | No 16.3–16.5 changes found. The app uses local images without query strings and has no `images` config. | None |
| Turbopack build | `turbopack.root` is still valid. Build file-system caching (16.3), prerender source maps (16.3) and `turbopackGc` (16.5) are now on by default. `experimental.lockDistDir` was removed (not set here). | None |
| Client navigation | The new scroll handler (default in 16.3, mandatory in 16.4) leaves focus unchanged after navigation. | None |
| Dev server: `AGENTS.md` | `next dev` (also used by `npm run test:e2e`) now rewrites the managed agent-rules block on startup. | Committed the 16.5.1 block in `AGENTS.md`. Setting `agentRules: false` would instead delete the file, which holds only that block. |
| Upgrade reminders | 16.4 added `experimental.agentUpgrade`, on by default: it checks for advisories during `next dev` and `next build`, adds a second `AGENTS.md` block, and can stop a command run by a coding agent. | `agentUpgrade: false` in `next.config.ts`. Advisories are checked with `npm audit`. |
| Lint | `eslint-config-next` 16.5.1 resolves `eslint-plugin-react-hooks` 7.1.1 (was 7.0.1), which reports `react-hooks/purity` and `react-hooks/set-state-in-effect` errors in unchanged `components/NewsFeed.tsx`. | Both rules are warnings for that file only (`eslint.config.mjs`). **Follow-up:** fix the effects and remove the override. |

Files touched: `next.config.ts`, `AGENTS.md`, `eslint.config.mjs`,
`tests/next-agent-files.test.mjs`.

### Sentry 10.51 → 10.78

- `lib/sentry.ts` and the three init files are unchanged. `tests/sentry-privacy.test.mjs`
  and `tests/sentry-build-config.test.mjs` are unmodified.
- 10.78 can send `gen_ai.*` spans as separate `span` items (`streamGenAiSpans`, on by
  default). `beforeSendTransaction` removes all spans first, so none are sent.
  `scripts/verify-sentry-privacy-local.mjs` (run by the privacy test) now sends a
  `gen_ai` span and rejects any `span` item.
- With source maps disabled (non-Vercel builds), the SDK still does not enable browser
  source maps or upload them. The tunnel route stays `/monitoring`.
- `sendDefaultPii` is deprecated in favour of `dataCollection`; `false` is still honoured.
- **Open observation:** the 10.78 HTTP server integration records request sessions
  (per-minute counts of exited/errored/crashed requests, no user data) and is not
  removed by the `...Session` integration filter. Not compared with 10.51, and not
  changed here.
