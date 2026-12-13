import { defineConfig } from "@playwright/test";
import { BASE_URL, webServerEnv } from "./e2e/support/env";
import { assertIsolatedEnv } from "./e2e/support/guard";

// Playwright starts the web server before global setup, so the guard runs here too.
assertIsolatedEnv({ ...process.env, ...webServerEnv });

// See docs/readiness/E2E_COVERAGE.md.
export default defineConfig({
  testDir: "./e2e",
  // Needs the local Supabase stack: run through playwright.all.config.ts.
  testIgnore: "**/backend/**",
  timeout: 60_000,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  // CI uploads the HTML report when the run fails.
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  globalSetup: "./e2e/support/global-setup.ts",
  use: {
    baseURL: BASE_URL,
    // The installed Google Chrome, so no browser download is needed.
    channel: "chrome",
    locale: "en-US",
    timezoneId: "UTC",
    serviceWorkers: "block",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
    {
      name: "mobile",
      testMatch: /smoke\.spec\.ts/,
      use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
    },
  ],
  webServer: {
    command: "npx next dev -H 127.0.0.1 -p 3300",
    url: `${BASE_URL}/about`,
    env: webServerEnv,
    // Never reuse a running server: it may hold real credentials.
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
