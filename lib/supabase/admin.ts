import { createClient } from "@supabase/supabase-js";
import { getSupabaseServiceRoleEnv } from "@/lib/supabase/env";

// This client bypasses row-level security, so it must never run in a browser.
if (typeof window !== "undefined") {
  throw new Error("lib/supabase/admin.ts is server-only and must not be imported by client code.");
}

export function createSupabaseAdminClient() {
  const { supabaseServiceRoleKey, supabaseUrl } = getSupabaseServiceRoleEnv();

  return createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
