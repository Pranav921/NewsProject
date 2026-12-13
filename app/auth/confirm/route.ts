import { logApiError, logApiInfo } from "@/lib/api-logging";
import { safeNextPath } from "@/lib/auth-redirect";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { EmailOtpType } from "@supabase/supabase-js";

const OTP_TYPES: readonly string[] = ["signup", "invite", "magiclink", "recovery", "email_change", "email"];
const FAILURE_PATH = "/?auth=link-expired#public-auth-panel-login";

// A relative Location stays on whichever origin the reader used.
function redirectTo(location: string) {
  return new Response(null, { status: 303, headers: { Location: location, "Cache-Control": "no-store" } });
}

function withConfirmedNotice(path: string) {
  const url = new URL(path, "http://placeholder.invalid");
  url.searchParams.set("auth", "confirmed");
  return `${url.pathname}${url.search}${url.hash}`;
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const code = params.get("code");
  const tokenHash = params.get("token_hash");
  const type = params.get("type");

  try {
    let result;

    if (code) {
      const supabase = await createSupabaseServerClient();
      result = await supabase.auth.exchangeCodeForSession(code);
    } else if (tokenHash && type && OTP_TYPES.includes(type)) {
      const supabase = await createSupabaseServerClient();
      result = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: type as EmailOtpType });
    } else {
      return redirectTo(FAILURE_PATH);
    }

    if (result.error) {
      logApiError("[auth][confirm][error]", { code: result.error.code, message: result.error.name });
      return redirectTo(FAILURE_PATH);
    }

    logApiInfo("[auth][confirm]", { userId: result.data.user?.id ?? null });
    return redirectTo(withConfirmedNotice(safeNextPath(params.get("next"))));
  } catch (error) {
    logApiError("[auth][confirm][unexpected]", {
      message: error instanceof Error ? error.name : "Unknown error",
    });
    return redirectTo(FAILURE_PATH);
  }
}
