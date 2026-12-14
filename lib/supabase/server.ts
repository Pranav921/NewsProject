import { createServerClient } from "@supabase/ssr";
import { cookies, headers } from "next/headers";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { AUTH_LOOKUP_TIMEOUT_MS, lookupUser } from "./auth-lookup";
import { authCookieOptions } from "./cookie-options";
import { createSupabaseFetch } from "./fetch";

// For pages: gives up on the auth lookup quickly and reports the account as
// unavailable, so an outage is never shown as the signed-out view.
export async function getPageAuth(timeoutMs = AUTH_LOOKUP_TIMEOUT_MS) {
  const supabase = await createSupabaseServerClient(AbortSignal.timeout(timeoutMs));
  const { user, unavailable } = await lookupUser(supabase, timeoutMs);

  return { supabase, user, accountUnavailable: unavailable };
}

export async function createSupabaseServerClient(authDeadline?: AbortSignal) {
  const cookieStore = await cookies();
  // Next sets x-forwarded-proto from the connection when no proxy has.
  const protocol = (await headers()).get("x-forwarded-proto");
  const { supabaseAnonKey, supabaseUrl } = getSupabaseEnv();

  return createServerClient(supabaseUrl, supabaseAnonKey, {
    cookieOptions: authCookieOptions(protocol),
    global: { fetch: createSupabaseFetch(fetch, authDeadline) },
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Server Components cannot always write cookies. Middleware can be
          // added later if/when auth flows need full session refresh support.
        }
      },
    },
  });
}
