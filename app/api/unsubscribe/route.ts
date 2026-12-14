import { logApiError, logApiInfo } from "@/lib/api-logging";
import { getOwnOrigin } from "@/lib/request-guard";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// The form posts to the URL it was served from, so the token is never written
// into the page, and no client script (or analytics) runs on it.
const CONFIRMATION_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Confirm unsubscribe | Kicker News</title>
</head>
<body style="margin:0;padding:40px 16px;background:#f8fafc;color:#0f172a;font-family:Arial,sans-serif;text-align:center;">
<main style="max-width:640px;margin:0 auto;padding:32px;background:#ffffff;border:1px solid #e2e8f0;border-radius:24px;">
<p style="margin:0;color:#0369a1;font-size:14px;font-weight:700;letter-spacing:0.2em;text-transform:uppercase;">Kicker News</p>
<h1 style="font-size:28px;">Unsubscribe from Kicker News emails?</h1>
<p style="color:#475569;line-height:1.7;">You will stop receiving the newsletter once you confirm.</p>
<form method="post">
<input type="hidden" name="confirm" value="true">
<button type="submit" style="min-height:44px;padding:8px 24px;border:0;border-radius:9999px;background:#0f172a;color:#ffffff;font-size:15px;font-weight:600;cursor:pointer;">Unsubscribe</button>
</form>
</main>
</body>
</html>`;

// Link scanners follow GET and HEAD, so neither may change anything.
export async function GET(request: Request) {
  return showConfirmation(request);
}

export async function HEAD(request: Request) {
  return showConfirmation(request);
}

// The confirmation form is redirected to a result page. Any other POST is an
// RFC 8058 one-click request from a mail client and gets a bare status code.
export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);

  return handleUnsubscribeRequest(
    request,
    form?.get("confirm") === "true" ? "redirect" : "one-click",
  );
}

function showConfirmation(request: Request) {
  const requestUrl = new URL(request.url);

  if (!requestUrl.searchParams.get("token")?.trim()) {
    const redirectUrl = new URL("/unsubscribe/success", requestUrl.origin);
    redirectUrl.searchParams.set("status", "invalid");
    return NextResponse.redirect(redirectUrl);
  }

  return new NextResponse(CONFIRMATION_PAGE, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store, max-age=0",
    },
  });
}

async function handleUnsubscribeRequest(
  request: Request,
  mode: "one-click" | "redirect",
) {
  const requestUrl = new URL(request.url);
  const token = requestUrl.searchParams.get("token")?.trim() ?? "";
  // The page's `form-action 'self'` also covers this redirect, so it must stay
  // on the origin the form was posted to.
  const redirectUrl = new URL("/unsubscribe/success", getOwnOrigin(request));

  if (!token) {
    if (mode === "one-click") {
      return new NextResponse(null, { status: 400 });
    }

    redirectUrl.searchParams.set("status", "invalid");
    return NextResponse.redirect(redirectUrl, 303);
  }

  // The success page words "error" as "Please try again later".
  const tryAgainLater = () => {
    if (mode === "one-click") {
      return new NextResponse(null, { status: 503 });
    }

    redirectUrl.searchParams.set("status", "error");
    return NextResponse.redirect(redirectUrl, 303);
  };

  // A missing service key or an unreachable database must not become a 500 page.
  try {
    const supabase = createSupabaseAdminClient();
    const { data: subscription, error: lookupError } = await supabase
      .from("newsletter_subscriptions")
      .select("id")
      .eq("unsubscribe_token", token)
      .maybeSingle();

    if (lookupError) {
      logApiError("[unsubscribe][lookup]", lookupError);
      return tryAgainLater();
    }

    if (!subscription) {
      if (mode === "one-click") {
        return new NextResponse(null, { status: 404 });
      }

      redirectUrl.searchParams.set("status", "invalid");
      return NextResponse.redirect(redirectUrl, 303);
    }

    const { error: updateError } = await supabase
      .from("newsletter_subscriptions")
      .update({
        is_active: false,
        updated_at: new Date().toISOString(),
      })
      .eq("id", subscription.id);

    if (updateError) {
      logApiError("[unsubscribe][update]", updateError, {
        subscriptionId: subscription.id,
      });
      return tryAgainLater();
    }

    logApiInfo("[unsubscribe][success]", {
      subscriptionId: subscription.id,
    });

    if (mode === "one-click") {
      return new NextResponse(null, { status: 200 });
    }

    redirectUrl.searchParams.set("status", "success");
    return NextResponse.redirect(redirectUrl, 303);
  } catch (error) {
    logApiError("[unsubscribe]", error);
    return tryAgainLater();
  }
}
