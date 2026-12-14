import { defineConfig } from "@playwright/test";
import { BACKEND_URL } from "./e2e/backend/env";
import base from "./playwright.config";

// The public projects plus the specs that need the local Supabase stack.
// See docs/readiness/E2E_COVERAGE.md.
const BACKEND_SPECS = "**/backend/**";

export default defineConfig({
  ...base,
  testIgnore: [],
  // The backend setup starts its own app server: its keys come from the running stack.
  globalSetup: ["./e2e/support/global-setup.ts", "./e2e/backend/global-setup.ts"],
  projects: [
    // Without this, "mobile" would also match backend-smoke.spec.ts.
    ...(base.projects ?? []).map((project) => ({ ...project, testIgnore: BACKEND_SPECS })),
    {
      name: "backend",
      testDir: "./e2e/backend",
      use: { baseURL: BACKEND_URL, viewport: { width: 1440, height: 900 } },
    },
  ],
});
