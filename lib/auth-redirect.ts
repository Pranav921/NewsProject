export const UPDATE_PASSWORD_PATH = "/account/update-password";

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
