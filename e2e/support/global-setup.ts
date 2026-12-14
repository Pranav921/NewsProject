import type { FullConfig } from "@playwright/test";
import { BASE_URL } from "./env";
import { assertIsolatedEnv } from "./guard";

export default async function globalSetup(config: FullConfig) {
  // The same layering Playwright uses for the web server process.
  assertIsolatedEnv({ ...process.env, ...config.webServer?.env });

  // Compile each route once so no test spends its time budget on the dev server.
  for (const route of ["/", "/about", "/newsletter", "/privacy", "/api/news"]) {
    await fetch(`${BASE_URL}${route}`);
  }
}
