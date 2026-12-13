// Inventory and cleanup of the records ONE test identity created.
// Usage and safety rules: docs/readiness/E2E_COVERAGE.md.
//
//   node scripts/e2e-identity.mjs inventory|cleanup --email <address> [--apply] [--manifest <file>]
//   node scripts/e2e-identity.mjs inventory --all-test-identities
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const TEST_IDENTITY_PATTERN = /^kicker-e2e\+[a-z0-9-]+@/;
const TEST_IDENTITY_PREFIX = "kicker-e2e+";
const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);
const PAGE_SIZE = 1000;
const CHUNK_SIZE = 100;

// Listed in deletion order: a row is removed before anything that links it to the identity.
const TABLES = [
  { table: "email_open_events", key: "id", by: ["email", "subscription_id", "send_log_id"] },
  { table: "email_click_events", key: "id", by: ["user_id", "email", "subscription_id", "send_log_id"] },
  { table: "newsletter_sent_articles", key: "id", by: ["user_id", "email", "subscription_id", "send_log_id"] },
  { table: "email_send_logs", key: "id", by: ["user_id", "email", "subscription_id"] },
  { table: "newsletter_subscriptions", key: "id", by: ["user_id", "email"] },
  { table: "saved_articles", key: "id", by: ["user_id"] },
  { table: "user_preferences", key: "user_id", by: ["user_id"] },
  { table: "user_alert_keywords", key: "id", by: ["user_id"] },
];

export function assertTestIdentity(email) {
  if (typeof email !== "string" || !TEST_IDENTITY_PATTERN.test(email)) {
    throw new Error(`Refused: the address must match ${TEST_IDENTITY_PATTERN}.`);
  }
}

/** A remote database is allowed only for the one approved test account. */
export function assertTarget({ supabaseUrl, allowRemote, email, testEmail }) {
  let hostname = "";
  try {
    hostname = new URL(supabaseUrl).hostname;
  } catch {
    // A missing or unreadable URL is treated as remote.
  }
  if (LOOPBACK_HOSTNAMES.has(hostname)) return;

  const approved = testEmail?.trim().toLowerCase();
  if (!allowRemote || !approved || email !== approved) {
    throw new Error(
      "Refused: the Supabase URL is not loopback. That needs --allow-remote and an --email equal to TEST_NEWSLETTER_EMAIL.",
    );
  }
}

/** Keys of the local stack. Values are never printed. */
export function readLocalStack(exec = execSync) {
  let output;
  try {
    output = String(
      exec("npx --yes supabase@3.6.0 status --workdir e2e -o env", {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      }),
    );
  } catch {
    throw new Error("The local Supabase stack is not running. Start it with: npx supabase@3.6.0 start --workdir e2e");
  }

  const values = Object.fromEntries(
    [...output.matchAll(/^([A-Z0-9_]+)="?([^"\r\n]*)"?\r?$/gm)].map((match) => [match[1], match[2]]),
  );
  const stack = {
    apiUrl: values.API_URL ?? "",
    anonKey: values.ANON_KEY || values.PUBLISHABLE_KEY || "",
    serviceRoleKey: values.SERVICE_ROLE_KEY || values.SECRET_KEY || "",
  };
  if (!stack.apiUrl || !stack.anonKey || !stack.serviceRoleKey) {
    throw new Error("`supabase status` did not report the API URL and both keys.");
  }
  return stack;
}

/**
 * The few database operations the tool needs, over a service-role client.
 * @param {import("@supabase/supabase-js").SupabaseClient} client
 */
export function supabaseStore(client) {
  const fail = (what, error) => new Error(`${what} failed: ${error.code ?? error.message}`);

  async function readAll(table, key, filtered) {
    const rows = [];
    for (;;) {
      const { data, error } = await filtered().order(key).range(rows.length, rows.length + PAGE_SIZE - 1);
      if (error) throw fail(`Reading ${table}`, error);
      if (!data.length) return rows;
      rows.push(...data);
    }
  }

  return {
    async listUsers() {
      const users = [];
      for (let page = 1; ; page += 1) {
        const { data, error } = await client.auth.admin.listUsers({ page, perPage: PAGE_SIZE });
        if (error) throw fail("Listing users", error);
        if (!data.users.length) return users;
        users.push(...data.users.map((user) => ({ id: user.id, email: user.email, createdAt: user.created_at })));
      }
    },
    async find(table, key, column, values) {
      const rows = [];
      for (let start = 0; start < values.length; start += CHUNK_SIZE) {
        const chunk = values.slice(start, start + CHUNK_SIZE);
        rows.push(...(await readAll(table, key, () => client.from(table).select(key).in(column, chunk))));
      }
      return rows;
    },
    async findByEmailPrefix(table, key, prefix) {
      return readAll(table, key, () => client.from(table).select("email, created_at").like("email", `${prefix}%`));
    },
    async remove(table, key, ids) {
      for (let start = 0; start < ids.length; start += CHUNK_SIZE) {
        const { error } = await client.from(table).delete().in(key, ids.slice(start, start + CHUNK_SIZE));
        if (error) throw fail(`Deleting from ${table}`, error);
      }
    },
    async removeUser(id) {
      const { error } = await client.auth.admin.deleteUser(id);
      if (error) throw fail("Deleting the auth user", error);
    },
  };
}

/**
 * The auth user and every row that belongs to one test identity, as ids.
 * `assertAddress` lets another local tool apply its own address rule.
 */
export async function inventory(store, email, { assertAddress = assertTestIdentity } = {}) {
  assertAddress(email);
  const userIds = (await store.listUsers()).filter((user) => user.email === email).map((user) => user.id);
  const values = { user_id: userIds, email: [email] };
  const found = {};

  async function collect(name) {
    const { table, key, by } = TABLES.find((entry) => entry.table === name);
    const ids = new Set();
    for (const column of by) {
      if (!values[column]?.length) continue;
      for (const row of await store.find(table, key, column, values[column])) ids.add(row[key]);
    }
    found[table] = [...ids];
    return found[table];
  }

  // Parents first: their ids are how child rows are found.
  values.subscription_id = await collect("newsletter_subscriptions");
  values.send_log_id = await collect("email_send_logs");
  for (const { table } of TABLES) {
    if (!found[table]) await collect(table);
  }

  return { email, userIds, tables: found };
}

/** Every address matching the test pattern, with the time it was first seen. */
export async function listTestIdentities(store, { pattern = TEST_IDENTITY_PATTERN, prefix = TEST_IDENTITY_PREFIX } = {}) {
  const seen = new Map();
  const note = (email, createdAt) => {
    if (!email || !pattern.test(email)) return;
    if (!seen.has(email) || Date.parse(createdAt) < Date.parse(seen.get(email))) seen.set(email, createdAt);
  };

  for (const user of await store.listUsers()) note(user.email, user.createdAt);
  // Rows can outlive their auth user.
  for (const { table, key, by } of TABLES) {
    if (!by.includes("email")) continue;
    for (const row of await store.findByEmailPrefix(table, key, prefix)) note(row.email, row.created_at);
  }

  return [...seen].map(([email, createdAt]) => ({ email, createdAt })).sort((a, b) => a.email.localeCompare(b.email));
}

function defaultManifestPath(email) {
  return path.join(".e2e-manifests", `${Date.now()}-${email.split("@")[0]}.json`);
}

/**
 * Dry run unless `apply`. With `apply`, the ids are written to the manifest before
 * anything is deleted; an existing manifest is resumed and nothing outside it is removed.
 * @param {Awaited<ReturnType<typeof supabaseStore>>} store
 * @param {string} email
 * @param {{ apply?: boolean, manifestPath?: string, target?: string, assertAddress?: (email: string) => void }} [options]
 */
export async function cleanup(store, email, options = {}) {
  const { apply = false, target = "", assertAddress = assertTestIdentity } = options;
  assertAddress(email);
  const manifestPath = options.manifestPath ?? defaultManifestPath(email);

  const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, "utf8")) : null;
  if (manifest && (manifest.email !== email || manifest.target !== target)) {
    throw new Error("Refused: the manifest was written for a different address or database.");
  }

  const current = await inventory(store, email, { assertAddress });
  const listed = manifest ?? { ...current, target };
  if (!apply) return { applied: false, listed, manifestPath };

  // Deleting a user or a send log cascades, which would take unlisted rows with it.
  const unlisted = [
    ...current.userIds.filter((id) => !listed.userIds.includes(id)),
    ...TABLES.flatMap(({ table }) => current.tables[table].filter((id) => !listed.tables[table]?.includes(id))),
  ];
  if (unlisted.length) {
    throw new Error(
      `Refused: ${unlisted.length} record(s) are not in the manifest. Run again with a new --manifest path to list them.`,
    );
  }

  if (!manifest) {
    mkdirSync(path.dirname(manifestPath), { recursive: true });
    writeFileSync(manifestPath, `${JSON.stringify(listed, null, 2)}\n`, { flag: "wx" });
  }

  // Only ids that are both listed and still this identity's are deleted.
  for (const { table, key } of TABLES) {
    const present = new Set(current.tables[table]);
    const ids = (listed.tables[table] ?? []).filter((id) => present.has(id));
    if (ids.length) await store.remove(table, key, ids);
  }
  for (const id of listed.userIds) {
    if (current.userIds.includes(id)) await store.removeUser(id);
  }

  return { applied: true, listed, manifestPath };
}

async function connectSupabase(url, key) {
  const { createClient } = await import("@supabase/supabase-js");
  return supabaseStore(createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }));
}

export async function run(argv, env, { connect = connectSupabase, readStack = readLocalStack, log = console.log } = {}) {
  const { parseArgs } = await import("node:util");
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      email: { type: "string" },
      manifest: { type: "string" },
      apply: { type: "boolean", default: false },
      "allow-remote": { type: "boolean", default: false },
      "all-test-identities": { type: "boolean", default: false },
    },
  });
  const [command, ...extra] = positionals;
  const all = values["all-test-identities"];

  if (extra.length || (command !== "inventory" && command !== "cleanup")) {
    throw new Error("Usage: e2e-identity.mjs inventory|cleanup --email <address> [--apply] [--manifest <file>]");
  }
  if (command === "inventory" && values.apply) throw new Error("--apply works with cleanup only.");
  if (all && (command !== "inventory" || values.email)) {
    throw new Error("--all-test-identities works with inventory only, without --email.");
  }
  // Checked before anything connects.
  if (!all) assertTestIdentity(values.email);

  let url = env.NEXT_PUBLIC_SUPABASE_URL;
  let key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url && !key) ({ apiUrl: url, serviceRoleKey: key } = readStack());
  assertTarget({
    supabaseUrl: url,
    allowRemote: values["allow-remote"],
    email: values.email,
    testEmail: env.TEST_NEWSLETTER_EMAIL,
  });
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set for this Supabase URL.");

  const store = await connect(url, key);
  if (all) {
    log(JSON.stringify(await listTestIdentities(store), null, 2));
    return;
  }

  const manifestPath = values.manifest ?? defaultManifestPath(values.email);
  // Printed first, so an interrupted run can be resumed.
  if (values.apply) log(`Manifest: ${manifestPath}`);
  const result = await cleanup(store, values.email, { apply: values.apply, manifestPath, target: url });
  log(JSON.stringify({ userIds: result.listed.userIds, tables: result.listed.tables }, null, 2));
  if (result.applied) log("Deleted the records above.");
  else if (command === "cleanup") log("Dry run: nothing was deleted. Add --apply to delete.");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run(process.argv.slice(2), process.env).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
