// Test accounts on the local stack only. See README.md, "Local development".
//
//   npm run local:accounts -- create <name>
//   npm run local:accounts -- list
//   npm run local:accounts -- delete <email> | --all
import { randomBytes } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { SUPABASE_URL } from "../e2e/backend/env.ts";
import { cleanup, listTestIdentities, supabaseStore } from "./e2e-identity.mjs";
import {
  adminClient,
  assertLocalAccount,
  LOCAL_ACCOUNT_PATTERN,
  LOCAL_ACCOUNT_PREFIX,
  localTarget,
} from "./local-stack.mjs";

const USAGE = "Usage: npm run local:accounts -- create <name> | list | delete <email> | delete --all";

function connectLocal(target) {
  const client = adminClient(target);
  return { client, store: supabaseStore(client) };
}

/** Deletes one local account through the identity tool, and says what went. */
export async function removeLocalAccount(store, email, { manifestPath } = {}) {
  const { listed } = await cleanup(store, email, {
    apply: true,
    target: SUPABASE_URL,
    assertAddress: assertLocalAccount,
    manifestPath,
  });
  const rows = Object.entries(listed.tables)
    .filter(([, ids]) => ids.length)
    .map(([table, ids]) => `${table} ${ids.length}`);
  return `Deleted ${email}: auth user ${listed.userIds.length}; rows: ${rows.join(", ") || "none"}.`;
}

export async function run(argv, { env = process.env, read, connect = connectLocal, log = console.log } = {}) {
  // Before anything else.
  const target = localTarget({ env, read });
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { all: { type: "boolean", default: false } },
  });
  const [command, argument, ...extra] = positionals;
  const valid = {
    create: argument !== undefined && !values.all,
    list: argument === undefined && !values.all,
    delete: (argument !== undefined) !== values.all,
  };
  if (extra.length || !Object.hasOwn(valid, command ?? "") || !valid[command]) throw new Error(USAGE);

  if (command === "create") {
    const email = `${LOCAL_ACCOUNT_PREFIX}${argument}@example.com`;
    assertLocalAccount(email);
    const password = randomBytes(18).toString("base64url");
    const { error } = await connect(target).client.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) throw new Error(`Creating ${email} failed: ${error.code ?? error.name}`);
    log(`Created ${email}`);
    log(`Password (shown only now): ${password}`);
    return;
  }

  if (argument !== undefined && command === "delete") assertLocalAccount(argument);
  const { store } = connect(target);
  const accounts = async () =>
    (await listTestIdentities(store, { pattern: LOCAL_ACCOUNT_PATTERN, prefix: LOCAL_ACCOUNT_PREFIX })).map(
      (identity) => identity.email,
    );

  const emails = command === "delete" && !values.all ? [argument] : await accounts();
  if (!emails.length) return log("No local test accounts.");
  for (const email of emails) {
    log(command === "list" ? email : await removeLocalAccount(store, email));
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
