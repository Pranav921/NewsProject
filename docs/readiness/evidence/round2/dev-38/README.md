# Dev startup before and after ticket 38

The script is `node scripts/perf/dev-startup.mjs <label> 3210`. It runs `next dev` (Turbopack) with the e2e `webServerEnv`, so the Sentry DSN is blank and no secret is used, and it fetches real public RSS. The Turbopack dev cache was warm in every run. The round 2 baseline is `../dev-startup.json` (5f3f71f).

| Run | Commit | "Ready in" | `next.config.ts` load | First `GET /` (spawn to body) | Second `GET /` |
|---|---|---:|---:|---:|---:|
| Round 2 baseline | 5f3f71f | 4.1 s | 9.1 s | 27.1 s | 0.9 s |
| Before 38, run 1 | 3346812 | 4.0 s | 9.2 s | 25.3 s | 0.6 s |
| Before 38, run 2 | 3346812 | 3.5 s | 8.4 s | 21.5 s | 0.6 s |
| After 38, run 1 | 3235b66 | 4.8 s | **0.34 s** | **17.5 s** | 0.7 s |
| After 38, run 2 | 3235b66 | 3.6 s | **0.26 s** | **13.1 s** | 0.6 s |

The before-38 rows are transcribed from the console summary (`dev-before38-transcribed.json`). The raw files were deleted when ticket 38's verified `next build` cleaned `.next`, where the script writes. The after-38 rows are the raw files.

**Reading.** With no Sentry DSN or token and outside Vercel, the config no longer imports `@sentry/nextjs`. That removes about 8–9 s from the first page in development, and the same cost from `next build`, `next start` and the browser-test servers.

The first page still takes 13–17 s. Most of it is the route compile, plus the real RSS fetch (application code, about 4 s), on a repository inside a OneDrive-synced folder.

**Path checks.**

- Plugin path (taken by Vercel and by any build with a DSN or token): ticket 38's verified `npm run build` loaded `.env.local`, which has a DSN, so it took this path. Its log shows the Sentry plugin loaded, and the build passed.
- Plain path: the full browser suite (744 s) passed with the DSN blank.
