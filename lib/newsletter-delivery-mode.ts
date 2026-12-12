export type NewsletterDeliveryMode = "live" | "dry-run";

type NewsletterDeliveryDecision =
  | { ok: true; mode: NewsletterDeliveryMode }
  | { ok: false; reason: string };

// Local environment files can hold production credentials, so only Vercel
// production sends by default. NODE_ENV describes a build, not a deployment.
export function resolveNewsletterDeliveryMode(
  env: Record<string, string | undefined>,
): NewsletterDeliveryDecision {
  const deployment = env.VERCEL_ENV?.trim() ?? "";

  // An unidentifiable Vercel run must fail loudly, never silently skip sends.
  if (env.VERCEL === "1" && !deployment) {
    return { ok: false, reason: "VERCEL_ENV is missing on a Vercel deployment." };
  }

  const requested = env.NEWSLETTER_DELIVERY_MODE?.trim() ?? "";

  if (requested && requested !== "live" && requested !== "dry-run") {
    return {
      ok: false,
      reason: "NEWSLETTER_DELIVERY_MODE must be live or dry-run.",
    };
  }

  // `vercel env pull` can copy VERCEL_ENV=production into a local env file, so
  // that value alone does not identify the production deployment.
  const isProduction = env.VERCEL === "1" && deployment === "production";
  const mode = requested || (isProduction ? "live" : "dry-run");

  if (mode === "live" && !isProduction && !env.TEST_NEWSLETTER_EMAIL?.trim()) {
    return {
      ok: false,
      reason: "Live delivery outside production requires TEST_NEWSLETTER_EMAIL.",
    };
  }

  return { ok: true, mode: mode as NewsletterDeliveryMode };
}
