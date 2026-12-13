import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
  assertTarget,
  assertTestIdentity,
  cleanup,
  inventory,
  listTestIdentities,
  readLocalStack,
  run,
} from "../scripts/e2e-identity.mjs";

const EMAIL = "kicker-e2e+run-1@example.test";
const OTHER = "reader@example.com";
const LOCAL = "http://127.0.0.1:55421";
const REMOTE = "https://project.supabase.co";

function fakeStore() {
  const rows = (mine, theirs) => [mine, theirs];
  const users = [
    { id: "u1", email: EMAIL, createdAt: "2026-01-01T00:00:00Z" },
    { id: "u2", email: OTHER, createdAt: "2026-01-01T00:00:00Z" },
  ];
  const tables = {
    newsletter_subscriptions: rows({ id: 1, user_id: "u1", email: EMAIL }, { id: 2, user_id: "u2", email: OTHER }),
    // Linked by the subscription only, by the send log only, and so on.
    email_send_logs: rows({ id: "log1", subscription_id: 1 }, { id: "log2", subscription_id: 2, email: OTHER }),
    newsletter_sent_articles: rows({ id: "sent1", send_log_id: "log1" }, { id: "sent2", send_log_id: "log2" }),
    email_open_events: rows({ id: "open1", send_log_id: "log1" }, { id: "open2", email: OTHER }),
    email_click_events: rows({ id: "click1", email: EMAIL }, { id: "click2", user_id: "u2" }),
    saved_articles: rows({ id: "saved1", user_id: "u1" }, { id: "saved2", user_id: "u2" }),
    user_preferences: rows({ user_id: "u1" }, { user_id: "u2" }),
    user_alert_keywords: rows({ id: "key1", user_id: "u1" }, { id: "key2", user_id: "u2" }),
  };
  const deletes = [];
  const store = {
    tables,
    users,
    deletes,
    failOn: null,
    async listUsers() {
      return [...users];
    },
    async find(table, key, column, values) {
      return tables[table].filter((row) => values.includes(row[column]));
    },
    async findByEmailPrefix(table, key, prefix) {
      return tables[table].filter((row) => row.email?.startsWith(prefix));
    },
    async remove(table, key, ids) {
      if (store.failOn === table) throw new Error("interrupted");
      deletes.push(...ids.map((id) => `${table}:${id}`));
      tables[table] = tables[table].filter((row) => !ids.includes(row[key]));
    },
    async removeUser(id) {
      deletes.push(`user:${id}`);
      users.splice(users.findIndex((user) => user.id === id), 1);
    },
  };
  return store;
}

const MINE = [
  "email_open_events:open1",
  "email_click_events:click1",
  "newsletter_sent_articles:sent1",
  "email_send_logs:log1",
  "newsletter_subscriptions:1",
  "saved_articles:saved1",
  "user_preferences:u1",
  "user_alert_keywords:key1",
  "user:u1",
];

function withManifest(t) {
  const dir = mkdtempSync(path.join(tmpdir(), "e2e-identity-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, "manifest.json");
}

test("addresses outside the test pattern are refused before anything connects", async () => {
  for (const email of [OTHER, "kicker-e2e@example.test", "x-kicker-e2e+a@example.test", "kicker-e2e+A@example.test", undefined]) {
    assert.throws(() => assertTestIdentity(email), /must match/);
  }
  const connect = () => assert.fail("connected");
  for (const command of ["inventory", "cleanup"]) {
    await assert.rejects(run([command, "--email", OTHER], {}, { connect, readStack: connect }), /must match/);
  }
  const store = fakeStore();
  await assert.rejects(cleanup(store, OTHER, { apply: true }), /must match/);
  assert.deepEqual(store.deletes, []);
});

test("a remote database needs --allow-remote and the approved test address", async () => {
  const approved = { supabaseUrl: REMOTE, allowRemote: true, email: EMAIL, testEmail: EMAIL };
  assert.doesNotThrow(() => assertTarget(approved));
  assert.doesNotThrow(() => assertTarget({ supabaseUrl: LOCAL }));
  for (const change of [{ allowRemote: false }, { testEmail: undefined }, { testEmail: OTHER }, { email: undefined }]) {
    assert.throws(() => assertTarget({ ...approved, ...change }), /not loopback/);
  }

  const env = { NEXT_PUBLIC_SUPABASE_URL: REMOTE, SUPABASE_SERVICE_ROLE_KEY: "fixture", TEST_NEWSLETTER_EMAIL: EMAIL };
  const connect = () => assert.fail("connected");
  await assert.rejects(run(["cleanup", "--email", EMAIL, "--apply"], env, { connect }), /not loopback/);
  await assert.rejects(run(["inventory", "--all-test-identities", "--allow-remote"], env, { connect }), /not loopback/);
});

test("without --apply the tool lists one identity's records and deletes nothing", async (t) => {
  const store = fakeStore();
  const manifestPath = withManifest(t);
  const output = [];
  await run(["cleanup", "--email", EMAIL, "--manifest", manifestPath], {}, {
    connect: async () => store,
    readStack: () => ({ apiUrl: LOCAL, serviceRoleKey: "fixture" }),
    log: (line) => output.push(line),
  });

  assert.deepEqual(store.deletes, []);
  assert.equal(existsSync(manifestPath), false);
  assert.match(output.join("\n"), /Dry run/);
  const { userIds, tables } = await inventory(store, EMAIL);
  assert.deepEqual(userIds, ["u1"]);
  assert.deepEqual(tables.email_send_logs, ["log1"]);
  assert.deepEqual(tables.email_click_events, ["click1"]);
  assert.deepEqual(tables.user_preferences, ["u1"]);
});

test("apply writes the manifest, then deletes exactly the listed records", async (t) => {
  const store = fakeStore();
  const manifestPath = withManifest(t);
  const remove = store.remove;
  store.remove = async (...args) => {
    assert.ok(existsSync(manifestPath), "the manifest comes first");
    return remove(...args);
  };

  await cleanup(store, EMAIL, { apply: true, manifestPath, target: LOCAL });

  assert.deepEqual(store.deletes, MINE);
  assert.equal(store.users.length, 1);
  for (const rows of Object.values(store.tables)) assert.equal(rows.length, 1);
  assert.deepEqual(JSON.parse(readFileSync(manifestPath, "utf8")).userIds, ["u1"]);
});

test("a rerun with the manifest finishes an interrupted cleanup and nothing else", async (t) => {
  const store = fakeStore();
  const manifestPath = withManifest(t);
  const options = { apply: true, manifestPath, target: LOCAL };
  store.failOn = "newsletter_subscriptions";
  await assert.rejects(cleanup(store, EMAIL, options), /interrupted/);
  store.failOn = null;

  // A record created after the manifest stops the run instead of being swept up.
  store.tables.saved_articles.push({ id: "saved-new", user_id: "u1" });
  const before = store.deletes.length;
  await assert.rejects(cleanup(store, EMAIL, options), /not in the manifest/);
  assert.equal(store.deletes.length, before);
  store.tables.saved_articles.pop();

  await assert.rejects(cleanup(store, EMAIL, { ...options, target: REMOTE }), /different address or database/);
  await cleanup(store, EMAIL, options);
  assert.deepEqual(store.deletes, MINE);
});

test("all test identities are listed, including rows without an auth user", async () => {
  const store = fakeStore();
  store.tables.email_click_events.push({ id: "c3", email: "kicker-e2e+orphan@example.test", created_at: "2026-02-01T00:00:00Z" });
  assert.deepEqual(
    (await listTestIdentities(store)).map(({ email }) => email),
    ["kicker-e2e+orphan@example.test", EMAIL],
  );
});

test("local stack keys are read from `supabase status` output", () => {
  const output = 'API_URL="http://127.0.0.1:55421"\r\nANON_KEY="anon-fixture"\r\nSERVICE_ROLE_KEY="service-fixture"\r\n';
  assert.deepEqual(readLocalStack(() => output), { apiUrl: LOCAL, anonKey: "anon-fixture", serviceRoleKey: "service-fixture" });
  assert.throws(() => readLocalStack(() => { throw new Error("secret output"); }), /not running/);
  assert.throws(() => readLocalStack(() => ""), /did not report/);
});
