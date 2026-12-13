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

/** The public suite's fixture environment, pointed at the local stack. */
export function backendServerEnv(stack: { anonKey: string; serviceRoleKey: string }): Record<string, string> {
  return {
    ...webServerEnv,
    APP_BASE_URL: BACKEND_URL,
    NEXT_PUBLIC_APP_BASE_URL: BACKEND_URL,
    KICKER_NEWS_FIXTURE_PATH: NEWS_FIXTURE_FILE,
    NEXT_PUBLIC_SUPABASE_URL: SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: stack.anonKey,
    SUPABASE_SERVICE_ROLE_KEY: stack.serviceRoleKey,
    NEWSLETTER_DELIVERY_MODE: "capture",
    RESEND_API_BASE_URL: CAPTURE_URL,
    // Its own build folder, so it can run beside the public suite's dev server.
    KICKER_NEWS_E2E_DIST_DIR: ".next/e2e-backend",
  };
}
