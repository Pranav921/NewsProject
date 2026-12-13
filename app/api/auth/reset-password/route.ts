import { logApiError, logApiInfo } from "@/lib/api-logging";
import { RESET_REQUESTED_MESSAGE } from "@/lib/auth-messages";
import { authConfirmUrl, UPDATE_PASSWORD_PATH } from "@/lib/auth-redirect";
import { enforceRateLimit } from "@/lib/ratelimit";
import { rejectUnsafeRequest } from "@/lib/request-guard";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { NextResponse } from "next/server";

export async function POST(request: Request) {
  const rejected = rejectUnsafeRequest(request);

  if (rejected) {
    return rejected;
  }

  const rateLimitResponse = await enforceRateLimit(request, "auth-reset-password");

  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  // Every outcome below gets the same answer, so it says nothing about the account.
  try {
    const body = (await request.json()) as { email?: string };
    const email = body.email?.trim().toLowerCase() ?? "";

    if (email) {
      const supabase = await createSupabaseServerClient();
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: authConfirmUrl(UPDATE_PASSWORD_PATH),
      });

      if (error) {
        logApiError("[auth][reset-password][error]", { code: error.code, message: error.name });
      } else {
        logApiInfo("[auth][reset-password]", {});
      }
    }
  } catch (error) {
    logApiError("[auth][reset-password][unexpected]", {
      message: error instanceof Error ? error.name : "Unknown error",
    });
  }

  return NextResponse.json({ message: RESET_REQUESTED_MESSAGE });
}
