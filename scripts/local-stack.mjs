// What every local tool shares: the check that it is aimed at the local stack,
// and the address rule for local test accounts.
import { createClient } from "@supabase/supabase-js";
import { devServerEnv, SUPABASE_URL } from "../e2e/backend/env.ts";
import { assertIsolatedEnv } from "../e2e/support/guard.ts";
import { readLocalStack } from "./e2e-identity.mjs";

export const LOCAL_ACCOUNT_PREFIX = "kicker-local+";
export const LOCAL_ACCOUNT_PATTERN = /^kicker-local\+[a-z0-9-]+@example\.com$/;

export function assertLocalAccount(email) {
  if (typeof email !== "string" || !LOCAL_ACCOUNT_PATTERN.test(email)) {
    throw new Error("Refused: the address must be kicker-local+<name>@example.com (a-z, 0-9 and - in the name).");
  }
}

/**
 * Runs the isolation guard, then allows only the loopback stack with the key
 * `supabase status` reported. A different value already in the shell (from an
 * env file, say) is refused. Messages name the variable, never its value.
 */
export function localTarget({ env: shellEnv = process.env, read = readLocalStack } = {}) {
  const stack = read();
  const env = devServerEnv(stack);
  assertIsolatedEnv({ ...shellEnv, ...env });

  const shellUrl = shellEnv.NEXT_PUBLIC_SUPABASE_URL;
  if (stack.apiUrl !== SUPABASE_URL || (shellUrl && shellUrl !== SUPABASE_URL)) {
    throw new Error(`Refused: NEXT_PUBLIC_SUPABASE_URL must be the loopback stack, ${SUPABASE_URL}.`);
  }
  const shellKey = shellEnv.SUPABASE_SERVICE_ROLE_KEY;
  if (env.SUPABASE_SERVICE_ROLE_KEY !== stack.serviceRoleKey || (shellKey && shellKey !== stack.serviceRoleKey)) {
    throw new Error(
      "Refused: SUPABASE_SERVICE_ROLE_KEY must come from `npx supabase@3.6.0 status --workdir e2e`, not from an env file or the shell.",
    );
  }
  return { stack, env };
}

/** A service-role client for a checked target. */
export function adminClient({ stack }) {
  return createClient(SUPABASE_URL, stack.serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
}
