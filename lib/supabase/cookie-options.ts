// Added to @supabase/ssr's defaults (path=/, SameSite=Lax). Secure follows the page's
// protocol, not NODE_ENV: local development and the browser tests run over plain http,
// where a Secure cookie would be dropped.
export function authCookieOptions(protocol: string | null | undefined) {
  // Takes "https:" (a URL) or "https" (x-forwarded-proto, which may list one per proxy).
  return { secure: protocol?.split(",")[0].trim().replace(/:$/, "") === "https" };
}
