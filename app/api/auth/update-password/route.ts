import { logApiError, logApiInfo } from "@/lib/api-logging";
import { authErrorResponse, GENERIC_AUTH_MESSAGE, MIN_PASSWORD_LENGTH, WEAK_PASSWORD_MESSAGE } from "@/lib/auth-messages";
import { enforceRateLimit } from "@/lib/ratelimit";
import { rejectUnsafeRequest } from "@/lib/request-guard";
import { hasRecoverySession } from "@/lib/supabase/recovery-session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { NextResponse } from "next/server";

function failure(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

export async function POST(request: Request) {
  const rejected = rejectUnsafeRequest(request);

  if (rejected) {
    return rejected;
  }

  const rateLimitResponse = await enforceRateLimit(request, "auth-update-password");

  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  try {
    const body = (await request.json()) as { password?: string; confirmation?: string };
    const password = typeof body.password === "string" ? body.password : "";

    if (password.length < MIN_PASSWORD_LENGTH) return failure(WEAK_PASSWORD_MESSAGE);
    if (password !== body.confirmation) return failure("The passwords do not match.");

    const supabase = await createSupabaseServerClient();

    if (!(await hasRecoverySession(supabase))) {
      return failure("Your reset link has expired. Request a new one from the sign-in panel.", 401);
    }

    const { error } = await supabase.auth.updateUser({ password });

    if (error) {
      logApiError("[auth][update-password][error]", { code: error.code, message: error.name });
      if (error.code === "same_password") return failure("Choose a password you have not used for this account.");
      const { message, status } = authErrorResponse(error);
      return failure(message, status);
    }

    logApiInfo("[auth][update-password]", {});
    return NextResponse.json({ message: "Your password has been updated." });
  } catch (error) {
    logApiError("[auth][update-password][unexpected]", {
      message: error instanceof Error ? error.name : "Unknown error",
    });
    return failure(GENERIC_AUTH_MESSAGE);
  }
}
