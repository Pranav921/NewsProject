export const UPDATE_PASSWORD_PATH = "/account/update-password";
export const LINK_EXPIRED_PATH = "/?auth=link-expired#public-auth-panel-login";
// The link was not used up, so these ask the reader to try it again.
export const LINK_UNCHECKED_PATH = "/?auth=link-unchecked#public-auth-panel-login";
export const LINK_LIMITED_PATH = "/?auth=link-limited#public-auth-panel-login";

// Only the types this app's emails send. A sign-in link type would let someone
// else's link sign a reader into that person's account.
const OTP_TYPES = ["signup", "recovery", "email_change", "email"] as const;

export type ConfirmLink = { code: string } | { tokenHash: string; type: (typeof OTP_TYPES)[number] };

/** What an emailed link asks to verify, or null when parameters are missing or unknown. */
export function readConfirmLink(params: URLSearchParams): ConfirmLink | null {
  const code = params.get("code");
  if (code) return { code };

  const tokenHash = params.get("token_hash");
  const type = OTP_TYPES.find((known) => known === params.get("type"));
  return tokenHash && type ? { tokenHash, type } : null;
}

// Stands in for the real origin while a `next` value is checked.
const PLACEHOLDER_ORIGIN = "http://placeholder.invalid";

/** `next` only if it is a relative path on this site, starting with a single "/". */
export function safeNextPath(next: string | null): string {
  // Browsers read "\" as "/" and drop tabs and newlines, so both are refused.
  if (!next || !next.startsWith("/") || next.startsWith("//") || /[\\\u0000-\u001f\u007f]/.test(next)) return "/";
  const url = new URL(next, PLACEHOLDER_ORIGIN);
  // Dot segments can normalise into a protocol-relative path ("/.//host").
  if (url.origin !== PLACEHOLDER_ORIGIN || url.pathname.startsWith("//")) return "/";
  return `${url.pathname}${url.search}${url.hash}`;
}

/** The emailed link's landing page. Undefined leaves Supabase on its Site URL. */
export function authConfirmUrl(next?: string): string | undefined {
  const baseUrl = process.env.APP_BASE_URL?.trim().replace(/\/+$/, "");
  if (!baseUrl) return undefined;
  return `${baseUrl}/auth/confirm${next ? `?next=${next}` : ""}`;
}
