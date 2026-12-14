"use client";

import { createBrowserClient } from "@supabase/ssr";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { authCookieOptions } from "./cookie-options";
import { createSupabaseFetch } from "./fetch";

export function createSupabaseBrowserClient() {
  const { supabaseAnonKey, supabaseUrl } = getSupabaseEnv();

  return createBrowserClient(supabaseUrl, supabaseAnonKey, {
    cookieOptions: authCookieOptions(typeof window === "undefined" ? null : window.location.protocol),
    global: { fetch: createSupabaseFetch() },
  });
}
