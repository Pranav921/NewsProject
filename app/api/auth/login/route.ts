import { logApiError, logApiInfo } from "@/lib/api-logging";
import { authErrorResponse, GENERIC_AUTH_MESSAGE } from "@/lib/auth-messages";
import { enforceRateLimit } from "@/lib/ratelimit";
import { rejectUnsafeRequest } from "@/lib/request-guard";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { NextResponse } from "next/server";

type LoginRequestBody = {
  email?: string;
  password?: string;
};

export async function POST(request: Request) {
  const rejected = rejectUnsafeRequest(request);

  if (rejected) {
    return rejected;
  }

  const rateLimitResponse = await enforceRateLimit(request, "auth-login");

  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  try {
    const body = (await request.json()) as LoginRequestBody;
    const email = body.email?.trim().toLowerCase() ?? "";
    const password = body.password ?? "";

    if (!email || !password) {
      return NextResponse.json(
        { error: "Enter an email and password." },
        { status: 400 },
      );
    }

    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      // Provider messages can quote the address, so only the code is logged.
      logApiError("[auth][login][error]", {
        code: error.code,
        message: error.name,
      });
      const { message, status } = authErrorResponse(error);
      return NextResponse.json({ error: message }, { status });
    }

    logApiInfo("[auth][login]", {
      userId: data.user?.id ?? null,
    });

    return NextResponse.json({
      message: "Sign-in successful.",
    });
  } catch (error) {
    // A body parse error quotes the body, so only the error type is logged.
    logApiError("[auth][login][unexpected]", {
      message: error instanceof Error ? error.name : "Unknown error",
    });
    return NextResponse.json(
      { error: GENERIC_AUTH_MESSAGE },
      { status: 400 },
    );
  }
}
