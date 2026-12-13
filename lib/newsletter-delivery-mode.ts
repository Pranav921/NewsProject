export type NewsletterDeliveryMode = "live" | "dry-run" | "capture";

type NewsletterDeliveryDecision =
  | { ok: true; mode: "live" | "dry-run" }
  | { ok: true; mode: "capture"; providerBaseUrl: string }
  | { ok: false; reason: string };

const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

// Local environment files can hold production credentials, so only a production
// build on Vercel production sends by default. NODE_ENV describes a build, not a
// deployment, so it is required as well as the Vercel values, never instead.
export function resolveNewsletterDeliveryMode(
  env: Record<string, string | undefined>,
): NewsletterDeliveryDecision {
  const deployment = env.VERCEL_ENV?.trim() ?? "";

  // An unidentifiable Vercel run must fail loudly, never silently skip sends.
  if (env.VERCEL === "1" && !deployment) {
    return { ok: false, reason: "VERCEL_ENV is missing on a Vercel deployment." };
  }

  // `vercel env pull` can copy both Vercel values into a local env file. A
  // development server then fails loudly instead of sending or dry-running.
  const isVercelProduction = env.VERCEL === "1" && deployment === "production";

  if (isVercelProduction && env.NODE_ENV !== "production") {
    return {
      ok: false,
      reason: "Vercel production values require a production build (NODE_ENV=production).",
    };
  }

  const requested = env.NEWSLETTER_DELIVERY_MODE?.trim() ?? "";

  if (requested === "capture") {
    return resolveCaptureDelivery(env, deployment);
  }

  if (requested && requested !== "live" && requested !== "dry-run") {
    return {
      ok: false,
      reason: "NEWSLETTER_DELIVERY_MODE must be live, dry-run or capture.",
    };
  }

  // VERCEL_ENV alone does not identify the production deployment either.
  const mode = requested || (isVercelProduction ? "live" : "dry-run");

  if (mode === "live" && !isVercelProduction && !env.TEST_NEWSLETTER_EMAIL?.trim()) {
    return {
      ok: false,
      reason: "Live delivery outside production requires TEST_NEWSLETTER_EMAIL.",
    };
  }

  return { ok: true, mode: mode as "live" | "dry-run" };
}

// Capture hands real subscriber data to RESEND_API_BASE_URL and marks
// subscribers as sent, so both ends must be on this machine.
function resolveCaptureDelivery(
  env: Record<string, string | undefined>,
  deployment: string,
): NewsletterDeliveryDecision {
  // Refused on the value alone, even if it was only pulled into a local file.
  if (deployment === "production") {
    return {
      ok: false,
      reason: "Capture delivery is not allowed when VERCEL_ENV is production.",
    };
  }

  const providerBaseUrl = env.RESEND_API_BASE_URL?.trim() ?? "";
  const provider = parseUrl(providerBaseUrl);

  if (
    !provider ||
    (provider.protocol !== "http:" && provider.protocol !== "https:") ||
    !LOOPBACK_HOSTNAMES.has(provider.hostname)
  ) {
    return {
      ok: false,
      reason: "Capture delivery requires a loopback http(s) RESEND_API_BASE_URL.",
    };
  }

  const database = parseUrl(env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "");

  if (!database || !LOOPBACK_HOSTNAMES.has(database.hostname)) {
    return {
      ok: false,
      reason: "Capture delivery requires a loopback NEXT_PUBLIC_SUPABASE_URL.",
    };
  }

  return {
    ok: true,
    mode: "capture",
    providerBaseUrl: providerBaseUrl.replace(/\/+$/, ""),
  };
}

function parseUrl(value: string) {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}
