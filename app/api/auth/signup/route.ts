import { logApiError, logApiInfo } from "@/lib/api-logging";
import {
  authErrorResponse,
  CONFIRMATION_SENT_MESSAGE,
  GENERIC_AUTH_MESSAGE,
  MIN_PASSWORD_LENGTH,
  WEAK_PASSWORD_MESSAGE,
} from "@/lib/auth-messages";
import { authConfirmUrl } from "@/lib/auth-redirect";
import { enforceRateLimit } from "@/lib/ratelimit";
import { rejectUnsafeRequest } from "@/lib/request-guard";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { NextResponse } from "next/server";

type SignupRequestBody = {
  email?: string;
  password?: string;
};

export async function POST(request: Request) {
  const rejected = rejectUnsafeRequest(request);

  if (rejected) {
    return rejected;
  }

  const rateLimitResponse = await enforceRateLimit(request, "auth-signup");

  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  try {
    const body = (await request.json()) as SignupRequestBody;
    const email = body.email?.trim().toLowerCase() ?? "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!email || !password) {
      return NextResponse.json(
        { error: "Enter an email and password." },
        { status: 400 },
      );
    }

    // Enforced here too: the Supabase dashboard setting defaults to a lower floor.
    if (password.length < MIN_PASSWORD_LENGTH) {
      return NextResponse.json({ error: WEAK_PASSWORD_MESSAGE }, { status: 400 });
    }

    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: authConfirmUrl() },
    });

    // An existing address is answered like a new one, so sign-up cannot be used
    // to find out who has an account.
    const alreadyRegistered = error?.code === "user_already_exists" || error?.code === "email_exists";

    if (error) {
      // Provider messages can quote the address, so only the code is logged.
      logApiError("[auth][signup][error]", {
        code: error.code,
        message: error.name,
      });
      if (!alreadyRegistered) {
        const { message, status } = authErrorResponse(error);
        return NextResponse.json({ error: message }, { status });
      }
    }

    const confirmationRequired = alreadyRegistered || Boolean(data.user && !data.session);

    if (!alreadyRegistered) {
      logApiInfo("[auth][signup]", {
        confirmationRequired,
        userId: data.user?.id ?? null,
      });
    }

    return NextResponse.json({
      confirmationRequired,
      message: confirmationRequired ? CONFIRMATION_SENT_MESSAGE : "Sign-up successful.",
    });
  } catch (error) {
    // A body parse error quotes the body, so only the error type is logged.
    logApiError("[auth][signup][unexpected]", {
      message: error instanceof Error ? error.name : "Unknown error",
    });
    return NextResponse.json(
      { error: GENERIC_AUTH_MESSAGE },
      { status: 400 },
    );
  }
}
