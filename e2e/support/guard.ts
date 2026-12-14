const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

// A local server needs none of these, and each one reaches a hosted service.
const MUST_BE_EMPTY = [
  "VERCEL",
  "VERCEL_ENV",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
  "ANTHROPIC_API_KEY",
  "SENTRY_DSN",
  "NEXT_PUBLIC_SENTRY_DSN",
  "SENTRY_AUTH_TOKEN",
];

function isLoopbackUrl(value: string | undefined): boolean {
  try {
    return LOOPBACK_HOSTNAMES.has(new URL(value ?? "").hostname);
  } catch {
    // A missing or unreadable URL is treated as not loopback.
    return false;
  }
}

// Aborts a local run (`npm run dev`, both browser suites, local scripts) when the
// app could reach a real backend or send real email. Messages name the variable
// only, never its value.
export function assertIsolatedEnv(env: Record<string, string | undefined>): void {
  const refuse = (name: string, expected: string) => {
    throw new Error(`Isolation guard: ${name} ${expected}.`);
  };

  if (!isLoopbackUrl(env.NEXT_PUBLIC_SUPABASE_URL)) {
    refuse("NEXT_PUBLIC_SUPABASE_URL", "must point at a loopback address");
  }
  if (!env.RESEND_API_KEY?.startsWith("re_test_fixture")) {
    refuse("RESEND_API_KEY", "must be a fixture key starting with re_test_fixture");
  }
  if (env.RESEND_API_BASE_URL && !isLoopbackUrl(env.RESEND_API_BASE_URL)) {
    refuse("RESEND_API_BASE_URL", "must be empty or point at a loopback address");
  }
  if (env.NEWSLETTER_DELIVERY_MODE?.trim() === "live") {
    refuse("NEWSLETTER_DELIVERY_MODE", "must be dry-run or capture");
  }
  for (const name of MUST_BE_EMPTY) {
    if (env[name]) refuse(name, "must be empty");
  }
}
