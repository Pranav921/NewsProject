import path from "node:path";

export const APP_HOST = "127.0.0.1:3300";
export const BASE_URL = `http://${APP_HOST}`;

// Nothing listens on port 9 and fetch refuses it, so a stray call fails at once.
const UNUSED_LOOPBACK_URL = "http://127.0.0.1:9";

// Variables the app reads that stay empty. Listing a name here, even with no
// value, stops any env file on this machine from filling it in.
const EMPTY_VARIABLES = [
  "AI_ASK_ANSWER_TOKENS",
  "AI_ASK_CACHE_SECONDS",
  "AI_ASK_DAILY_MODEL_ATTEMPTS",
  "AI_ASK_DAILY_RESERVED_TOKENS",
  "AI_ASK_SELECTION_TOKENS",
  "AI_BRIEFING_CACHE_SECONDS",
  "AI_BRIEFING_DAILY_ATTEMPTS",
  "AI_BRIEFING_EXPLANATION_CHARS",
  "AI_BRIEFING_HEADLINE_CHARS",
  "AI_BRIEFING_LIVE_SMOKE_APPROVED",
  "AI_BRIEFING_MAX_ARTICLES",
  "AI_BRIEFING_MAX_INPUT_BYTES",
  "AI_BRIEFING_MAX_ITEMS",
  "AI_BRIEFING_MAX_OUTPUT_TOKENS",
  "AI_BRIEFING_MODEL",
  "AI_BRIEFING_PROVIDER",
  "AI_BRIEFING_RETRY_SECONDS",
  "AI_BRIEFING_TIMEOUT_MS",
  "AI_BRIEFING_USER_REQUESTS_PER_MINUTE",
  "ANTHROPIC_API_KEY",
  "KICKER_NEWS_E2E_DIST_DIR",
  "NEWSLETTER_MAILING_ADDRESS",
  "NEXT_PUBLIC_GA_MEASUREMENT_ID",
  "NEXT_PUBLIC_IN_FEED_SPONSOR_ENABLED",
  "NEXT_PUBLIC_PLAUSIBLE_DOMAIN",
  "NEXT_PUBLIC_POSTHOG_KEY",
  "NEXT_PUBLIC_SENTRY_DSN",
  "REDIS_KEYSPACE",
  "RESEND_API_BASE_URL",
  "SENTRY_AUTH_TOKEN",
  "SENTRY_DSN",
  "SENTRY_ORG",
  "SENTRY_PROJECT",
  "TEST_NEWSLETTER_EMAIL",
  "UPSTASH_REDIS_REST_TOKEN",
  "UPSTASH_REDIS_REST_URL",
  "VERCEL",
  "VERCEL_ENV",
  ...["NEWSLETTER_TOP_SPONSOR", "NEWSLETTER_MID_SPONSOR"].flatMap((prefix) =>
    ["LABEL", "TITLE", "DESCRIPTION", "CTA_TEXT", "CTA_URL"].map((field) => `${prefix}_${field}`),
  ),
];

// Fixture-only values. They override anything inherited from the shell.
export const webServerEnv: Record<string, string> = {
  ...Object.fromEntries(EMPTY_VARIABLES.map((name) => [name, ""])),
  AI_BRIEFING_ENABLED: "false",
  AI_BRIEFING_PRODUCTION_VERIFIED: "false",
  APP_BASE_URL: BASE_URL,
  CRON_SECRET: "fixture-cron-secret",
  KICKER_NEWS_FIXTURE_PATH: path.resolve("e2e/fixtures/news.json"),
  NEWSLETTER_DELIVERY_MODE: "dry-run",
  NEXT_PUBLIC_APP_BASE_URL: BASE_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "fixture-anon-key",
  NEXT_PUBLIC_SUPABASE_URL: UNUSED_LOOPBACK_URL,
  NEXT_TELEMETRY_DISABLED: "1",
  NODE_ENV: "test",
  RESEND_API_KEY: "re_test_fixture_e2e",
  SUPABASE_SERVICE_ROLE_KEY: "fixture-service-role-key",
  // Server and browser format dates in the same zone.
  TZ: "UTC",
};
