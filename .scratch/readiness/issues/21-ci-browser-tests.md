# 21: CI runs the browser suite and the advisory audit on a pinned Node

**What to build:** CI gives the same answer as local checks and covers what matters before a
merge:

- **Node version.** It is pinned to one version, shared by `.nvmrc`, `package.json` `engines` and
  CI.
- **Browser tests.** CI runs the public browser suite (smoke, accessibility, new updates,
  filtering) on the installed Chrome, and uploads the report when it fails.
- **Advisories.** CI fails on any production dependency advisory of high severity or above.

Whether CI blocks deploys is the owner's branch-protection setting, so it is documented here
rather than changed.

**Blocked by:** 20

**Status:** ready-for-agent

**Risk:** high

**Size:** medium

**Milestone:** yes (release readiness)

**Before and after:** no

## Acceptance criteria

- [ ] [critical] `.nvmrc`, `package.json` `engines.node` and `.github/workflows/ci.yml` all name the same Node major and minor version as the local toolchain (`node -v` here: 24.12). CI uses `node-version-file: .nvmrc`.
- [ ] [critical] `ci.yml` keeps lint, typecheck, unit tests and build, and adds an `e2e` job.
  - The job runs `npm run test:e2e` (the public suite only, never the backend project) on `ubuntu-latest` with Google Chrome (`channel: "chrome"`).
  - It sets `CI=true` and never needs repository secrets.
  - It uploads `playwright-report/` and `test-results/` as artifacts on failure.
- [ ] [critical] A CI step runs `npm audit --omit=dev --audit-level=high` and fails on high or critical advisories.
- [ ] The Playwright config uses CI-appropriate settings when `CI` is set: one retry, a list plus HTML reporter, traces kept on failure, and `webServer.reuseExistingServer` off. Local behaviour is unchanged.
- [ ] `docs/readiness/PRODUCTION_READINESS.md` documents the owner's steps:
  - protect `main` (a pull request with green CI, no direct pushes);
  - make the Vercel production deploy depend on `main`;
  - record the production commit.
- [ ] [owner] After the owner pushes the branch, the first CI run passes all jobs.
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes

## Checks

- e2e

## Must not change

- The local `npm run test:e2e` and `npm run test:e2e:all` behaviour.
- The existing CI checks.

## Decisions

- CI never runs the backend suite: it needs Docker and the owner's schema, so it stays a local gate.

## Relevant files

- .github/workflows/ci.yml
- .nvmrc
- package.json
- playwright.config.ts
- docs/readiness/PRODUCTION_READINESS.md
- docs/readiness/E2E_COVERAGE.md

## Security

- Do not use `pull_request_target`.
- Use no repository secrets.
- Use the default `contents: read` permissions.

## Out of scope

- Branch protection settings.
- Deploy hooks.
- Running CI on Windows.
