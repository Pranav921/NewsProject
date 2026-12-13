// Triggers a captured newsletter send on the running `npm run dev`.
//
//   npm run local:newsletter [-- --reset]
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DEV_CAPTURE_DIR, DEV_CAPTURE_URL, DEV_PORT, MAILPIT_URL } from "../e2e/backend/env.ts";
import { supabaseStore, TEST_IDENTITY_PATTERN } from "./e2e-identity.mjs";
import { adminClient, LOCAL_ACCOUNT_PATTERN, LOCAL_ACCOUNT_PREFIX, localTarget } from "./local-stack.mjs";

const TABLE = "newsletter_subscriptions";
const NOT_RUNNING =
  "`npm run dev` is not running in local accounts mode. Start the stack (`npm run stack:start`), then `npm run dev`.";

/** Only these subscriptions may be made due again. */
export function isResettable(email) {
  return typeof email === "string" && (LOCAL_ACCOUNT_PATTERN.test(email) || TEST_IDENTITY_PATTERN.test(email));
}

/** Clears `last_sent_at` for local test accounts. Returns how many it cleared. */
export async function resetLocalSends(client) {
  const store = supabaseStore(client);
  const emails = new Set();
  for (const prefix of [LOCAL_ACCOUNT_PREFIX, "kicker-e2e+"]) {
    for (const row of await store.findByEmailPrefix(TABLE, "id", prefix)) {
      if (isResettable(row.email)) emails.add(row.email);
    }
  }
  for (const email of emails) {
    const { error } = await client.from(TABLE).update({ last_sent_at: null }).eq("email", email);
    if (error) throw new Error(`Resetting a subscription failed: ${error.code ?? error.message}`);
  }
  return emails.size;
}

export async function run(
  argv,
  { env = process.env, read, connect = adminClient, request = fetch, log = console.log } = {},
) {
  // Before anything else.
  const target = localTarget({ env, read });
  const { values } = parseArgs({ args: argv, options: { reset: { type: "boolean", default: false } } });

  // Only `npm run dev` in local accounts mode listens here, and it sends in capture mode.
  try {
    await request(DEV_CAPTURE_URL, { signal: AbortSignal.timeout(5_000) });
  } catch {
    throw new Error(NOT_RUNNING);
  }

  if (values.reset) log(`Made ${await resetLocalSends(connect(target))} local test subscription(s) due again.`);

  // 127.0.0.1, where `npm run dev` listens: "localhost" could reach another server.
  const response = await request(`http://127.0.0.1:${DEV_PORT}/api/send-newsletter`, {
    headers: { Authorization: `Bearer ${target.env.CRON_SECRET}` },
    redirect: "error",
    signal: AbortSignal.timeout(300_000),
  });
  if (!response.ok) throw new Error(`The send route answered ${response.status}. See the npm run dev log.`);

  const summary = await response.json();
  log(
    `Send finished: ${["attempted", "sent", "skipped", "failed"].map((name) => `${name} ${summary[name]}`).join(", ")}.`,
  );
  log(`Read captured newsletters in Mailpit at ${MAILPIT_URL} (copies in ${DEV_CAPTURE_DIR}).`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
