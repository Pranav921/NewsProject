import { logApiError, logApiInfo } from "@/lib/api-logging";
import { LINK_EXPIRED_PATH, LINK_LIMITED_PATH, LINK_UNCHECKED_PATH, readConfirmLink, safeNextPath } from "@/lib/auth-redirect";
import { enforceRateLimit } from "@/lib/ratelimit";
import { isCrossOrigin } from "@/lib/request-guard";
import { isAuthOutage } from "@/lib/supabase/auth-lookup";
import { createSupabaseServerClient } from "@/lib/supabase/server";

// A relative Location stays on whichever origin the reader used.
function redirectTo(location: string) {
  return new Response(null, { status: 303, headers: { Location: location, "Cache-Control": "no-store" } });
}

function withConfirmedNotice(path: string) {
  const url = new URL(path, "http://placeholder.invalid");
  url.searchParams.set("auth", "confirmed");
  return `${url.pathname}${url.search}${url.hash}`;
}

// Only the button on /auth/confirm posts here. Another site's form could
// otherwise sign the reader into an account of its choosing.
export async function POST(request: Request) {
  if (isCrossOrigin(request)) return redirectTo(LINK_EXPIRED_PATH);

  // A form post is a page load, so a refusal redirects instead of showing the limiter's JSON.
  const refused = await enforceRateLimit(request, "auth-confirm");
  if (refused) return redirectTo(refused.status === 429 ? LINK_LIMITED_PATH : LINK_UNCHECKED_PATH);

  try {
    // Only the body is read: a token in the URL would end up in request logs.
    const params = new URLSearchParams(await request.text());
    const link = readConfirmLink(params);
    if (!link) return redirectTo(LINK_EXPIRED_PATH);

    const supabase = await createSupabaseServerClient();
    const result = "code" in link
      ? await supabase.auth.exchangeCodeForSession(link.code)
      : await supabase.auth.verifyOtp({ token_hash: link.tokenHash, type: link.type });

    if (result.error) {
      logApiError("[auth][confirm][error]", { code: result.error.code, message: result.error.name });
      if (result.error.status === 429) return redirectTo(LINK_LIMITED_PATH);
      return redirectTo(isAuthOutage(result.error) ? LINK_UNCHECKED_PATH : LINK_EXPIRED_PATH);
    }

    logApiInfo("[auth][confirm]", { userId: result.data.user?.id ?? null });
    return redirectTo(withConfirmedNotice(safeNextPath(params.get("next"))));
  } catch (error) {
    logApiError("[auth][confirm][unexpected]", {
      message: error instanceof Error ? error.name : "Unknown error",
    });
    return redirectTo(LINK_UNCHECKED_PATH);
  }
}
