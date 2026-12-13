import { assertIsolatedEnv } from "../support/guard.ts";
import { CAPTURE_URL, SUPABASE_URL } from "./env.ts";

// Aborts the backend run before any write unless every backend is the local one.
// Messages name the variable only, never its value.
export function assertBackendEnv(
  env: Record<string, string | undefined>,
  stack: { apiUrl: string; serviceRoleKey: string },
): void {
  const refuse = (name: string, expected: string) => {
    throw new Error(`Backend E2E guard: ${name} must be ${expected}.`);
  };

  if (env.NEXT_PUBLIC_SUPABASE_URL !== SUPABASE_URL || stack.apiUrl !== SUPABASE_URL) {
    refuse("NEXT_PUBLIC_SUPABASE_URL", SUPABASE_URL);
  }
  if (!stack.serviceRoleKey || env.SUPABASE_SERVICE_ROLE_KEY !== stack.serviceRoleKey) {
    refuse("SUPABASE_SERVICE_ROLE_KEY", "the local stack's key");
  }
  if (env.NEWSLETTER_DELIVERY_MODE !== "capture") refuse("NEWSLETTER_DELIVERY_MODE", "capture");
  if (env.RESEND_API_BASE_URL !== CAPTURE_URL) refuse("RESEND_API_BASE_URL", "the local capture server");
  if (env.NODE_ENV !== "test") refuse("NODE_ENV", "test");

  assertIsolatedEnv(env);
}
