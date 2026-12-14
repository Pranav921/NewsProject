import { NextResponse, type NextRequest } from "next/server";
import { LINK_EXPIRED_PATH, readConfirmLink } from "@/lib/auth-redirect";
import { updateSupabaseSession } from "@/lib/supabase/middleware";

export function proxy(request: NextRequest) {
  // Mail scanners open emailed links, so opening one must not reach Supabase Auth
  // or set a cookie, even in a signed-in browser.
  if (request.nextUrl.pathname === "/auth/confirm") {
    // Redirected here because the page would stream its loading state first.
    return readConfirmLink(request.nextUrl.searchParams)
      ? NextResponse.next()
      : NextResponse.redirect(new URL(LINK_EXPIRED_PATH, request.url), 303);
  }

  return updateSupabaseSession(request);
}

export const config = {
  // API handlers authenticate from cookies themselves, and the Sentry tunnel needs no session.
  matcher: [
    "/((?!api/|monitoring$|sentry-tunnel$|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
