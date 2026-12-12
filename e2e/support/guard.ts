const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

// Aborts the run when the app under test could reach a real backend or send real
// email. Messages name the variable only, never its value.
export function assertIsolatedEnv(env: Record<string, string | undefined>): void {
  let supabaseHostname = "";
  try {
    supabaseHostname = new URL(env.NEXT_PUBLIC_SUPABASE_URL ?? "").hostname;
  } catch {
    // A missing or unreadable URL is treated as not loopback.
  }

  if (!LOOPBACK_HOSTNAMES.has(supabaseHostname)) {
    throw new Error("E2E guard: NEXT_PUBLIC_SUPABASE_URL must point at a loopback address.");
  }

  if (!env.RESEND_API_KEY?.startsWith("re_test_fixture")) {
    throw new Error("E2E guard: RESEND_API_KEY must be a fixture key starting with re_test_fixture.");
  }
}
