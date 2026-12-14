import path from "node:path";
import { webServerEnv } from "../support/env.ts";

export const BACKEND_HOST = "127.0.0.1:3301";
export const BACKEND_URL = `http://${BACKEND_HOST}`;
// Ports of the local stack: e2e/supabase/config.jsonc.
export const SUPABASE_HOST = "127.0.0.1:55421";
export const SUPABASE_URL = `http://${SUPABASE_HOST}`;
export const MAILPIT_URL = "http://127.0.0.1:55424";
export const CAPTURE_PORT = 3302;
export const CAPTURE_URL = `http://127.0.0.1:${CAPTURE_PORT}`;
export const CAPTURE_DIR = path.resolve(".next/e2e-captures");
export const MANIFEST_DIR = path.resolve(".next/e2e-manifests");
// The fixture feed with current dates, written by global setup. The sender only
// mails recent stories, and the server's clock cannot be frozen.
export const NEWS_FIXTURE_FILE = path.resolve(".next/e2e-news.json");

// `npm run dev` (scripts/dev-local.mjs). Its ports and folder differ from the
// suites', so both can run at once.
export const DEV_PORT = 3000;
export const DEV_URL = `http://localhost:${DEV_PORT}`;
export const DEV_DIST_DIR = ".next/local-dev";
export const DEV_CAPTURE_PORT = 3303;
export const DEV_CAPTURE_URL = `http://127.0.0.1:${DEV_CAPTURE_PORT}`;
export const DEV_CAPTURE_DIR = path.resolve(DEV_DIST_DIR, "captures");

type StackKeys = { anonKey: string; serviceRoleKey: string };

/**
 * The one builder of a local server's environment: the public suite's fixture
 * values, plus the local stack when there is one. Without it accounts are off.
 */
export function localServerEnv({
  origin,
  distDir,
  fixturePath,
  captureUrl,
  stack,
}: {
  origin: string;
  distDir: string;
  /** Empty for the real RSS feeds. */
  fixturePath: string;
  captureUrl: string;
  stack: StackKeys | null;
}): Record<string, string> {
  return {
    ...webServerEnv,
    APP_BASE_URL: origin,
    NEXT_PUBLIC_APP_BASE_URL: origin,
    KICKER_NEWS_FIXTURE_PATH: fixturePath,
    // Its own build folder, so it can run beside the public suite's dev server.
    KICKER_NEWS_E2E_DIST_DIR: distDir,
    ...(stack && {
      NEXT_PUBLIC_SUPABASE_URL: SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: stack.anonKey,
      SUPABASE_SERVICE_ROLE_KEY: stack.serviceRoleKey,
      NEWSLETTER_DELIVERY_MODE: "capture",
      RESEND_API_BASE_URL: captureUrl,
    }),
  };
}

export function backendServerEnv(stack: StackKeys): Record<string, string> {
  return localServerEnv({
    origin: BACKEND_URL,
    distDir: ".next/e2e-backend",
    fixturePath: NEWS_FIXTURE_FILE,
    captureUrl: CAPTURE_URL,
    stack,
  });
}

export function devServerEnv(stack: StackKeys | null, { fixture = false } = {}): Record<string, string> {
  return localServerEnv({
    origin: DEV_URL,
    distDir: DEV_DIST_DIR,
    fixturePath: fixture ? webServerEnv.KICKER_NEWS_FIXTURE_PATH : "",
    captureUrl: DEV_CAPTURE_URL,
    stack,
  });
}
