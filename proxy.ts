import type { NextRequest } from "next/server";
import { updateSupabaseSession } from "@/lib/supabase/middleware";

export function proxy(request: NextRequest) {
  return updateSupabaseSession(request);
}

export const config = {
  // API handlers authenticate from cookies themselves, and the Sentry tunnel needs no session.
  matcher: [
    "/((?!api/|monitoring$|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
