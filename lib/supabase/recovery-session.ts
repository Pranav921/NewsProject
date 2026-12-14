// A password may be set without the old one only shortly after the reader proved
// they control the mailbox. Supabase signs the method and time into the token:
// "recovery" for a reset link, "otp" when it was verified by token hash.
const RECOVERY_METHODS = new Set(["recovery", "otp"]);
const RECOVERY_WINDOW_SECONDS = 60 * 60;

type AuthMethod = { method?: string; timestamp?: number } | string;

export function isRecoveryClaims(amr: unknown, nowSeconds = Date.now() / 1000): boolean {
  return Array.isArray(amr) && (amr as AuthMethod[]).some(
    (entry) => typeof entry === "object" && entry !== null
      && RECOVERY_METHODS.has(entry.method ?? "")
      && nowSeconds - (entry.timestamp ?? 0) <= RECOVERY_WINDOW_SECONDS,
  );
}

export async function hasRecoverySession(client: {
  auth: { getClaims(): Promise<{ data: { claims: { amr?: unknown } } | null; error: unknown }> };
}): Promise<boolean> {
  try {
    const { data, error } = await client.auth.getClaims();
    return !error && isRecoveryClaims(data?.claims.amr);
  } catch {
    return false;
  }
}
