import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { SUPABASE_URL } from "../e2e/backend/env.ts";
import { CheckFailed, runCheck } from "../scripts/dev-check.mjs";
import { removeLocalAccount, run as accounts } from "../scripts/local-accounts.mjs";
import { isResettable, resetLocalSends, run as newsletter } from "../scripts/local-newsletter.mjs";
import { assertLocalAccount, localTarget } from "../scripts/local-stack.mjs";

const stack = { apiUrl: SUPABASE_URL, anonKey: "anon-fixture", serviceRoleKey: "service-fixture" };
const read = () => stack;
const never = () => assert.fail("must not be reached");

test("only kicker-local+<name>@example.com is accepted", () => {
  for (const email of ["kicker-local+alex@example.com", "kicker-local+dev-check-2@example.com"]) {
    assert.doesNotThrow(() => assertLocalAccount(email));
  }
  for (const email of [
    "alex@example.com",
    "kicker-local@example.com",
    "kicker-local+@example.com",
    "kicker-local+Alex@example.com",
    "kicker-local+a.b@example.com",
    "kicker-local+alex@example.test",
    "kicker-local+alex@example.com.evil.test",
    "xkicker-local+alex@example.com",
    "kicker-e2e+alex@example.com",
    undefined,
  ]) {
    assert.throws(() => assertLocalAccount(email), /^Error: Refused/, String(email));
  }
});

test("the tools refuse a non-loopback stack and a key that did not come from supabase status", () => {
  assert.equal(localTarget({ env: {}, read }).stack, stack);
  assert.equal(localTarget({ env: { SUPABASE_SERVICE_ROLE_KEY: stack.serviceRoleKey }, read }).stack, stack);

  const refused = [
    ["NEXT_PUBLIC_SUPABASE_URL", {}, { ...stack, apiUrl: "https://secret.supabase.co" }],
    ["NEXT_PUBLIC_SUPABASE_URL", { NEXT_PUBLIC_SUPABASE_URL: "https://secret.supabase.co" }, stack],
    ["SUPABASE_SERVICE_ROLE_KEY", { SUPABASE_SERVICE_ROLE_KEY: "secret-from-env-file" }, stack],
  ];
  for (const [name, env, reported] of refused) {
    assert.throws(() => localTarget({ env, read: () => reported }), (error) => {
      assert.ok(error.message.includes(name), name);
      assert.doesNotMatch(error.message, /secret|service-fixture/);
      return true;
    });
  }
});

test("both commands check the target before they connect or call the app", async () => {
  const env = { SUPABASE_SERVICE_ROLE_KEY: "from-env-file" };
  await assert.rejects(accounts(["list"], { env, read, connect: never }), /SUPABASE_SERVICE_ROLE_KEY/);
  await assert.rejects(newsletter([], { env, read, connect: never, request: never }), /SUPABASE_SERVICE_ROLE_KEY/);
});

test("local:accounts refuses any other address before connecting", async () => {
  for (const argv of [["delete", "reader@example.com"], ["delete", "kicker-e2e+a@example.com"], ["create", "a@b.com"]]) {
    await assert.rejects(accounts(argv, { env: {}, read, connect: never }), /Refused/);
  }
  await assert.rejects(accounts(["delete"], { env: {}, read, connect: never }), /Usage/);
  await assert.rejects(accounts(["delete", "kicker-local+a@example.com", "--all"], { env: {}, read, connect: never }), /Usage/);
});

test("deleting a local account removes its rows and user, and reports them", async (t) => {
  const email = "kicker-local+alex@example.com";
  const dir = mkdtempSync(path.join(tmpdir(), "local-accounts-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const removed = [];
  const store = {
    listUsers: async () => [{ id: "user-1", email }, { id: "user-2", email: "reader@example.com" }],
    find: async (table) => (table === "saved_articles" ? [{ id: 7 }] : []),
    remove: async (table, _key, ids) => removed.push([table, ids]),
    removeUser: async (id) => removed.push(["user", id]),
  };

  const report = await removeLocalAccount(store, email, { manifestPath: path.join(dir, "manifest.json") });

  assert.deepEqual(removed, [["saved_articles", [7]], ["user", "user-1"]]);
  assert.equal(report, `Deleted ${email}: auth user 1; rows: saved_articles 1.`);
});

test("--reset makes only local test subscriptions due again", async () => {
  const emails = [
    "kicker-local+alex@example.com",
    "kicker-e2e+run-1@example.test",
    "kicker-local+alex@elsewhere.test",
    "reader@example.com",
  ];
  assert.deepEqual(emails.map(isResettable), [true, true, false, false]);

  const updated = [];
  const client = {
    from: () => ({
      // Every read returns every row, so the address filter alone decides.
      select: () => ({
        like: () => ({
          order: () => ({ range: async (from) => ({ data: emails.slice(from).map((email) => ({ email })) }) }),
        }),
      }),
      update: (values) => ({
        eq: async (column, email) => {
          updated.push([values, column, email]);
          return {};
        },
      }),
    }),
  };

  assert.equal(await resetLocalSends(client), 2);
  assert.deepEqual(updated, emails.slice(0, 2).map((email) => [{ last_sent_at: null }, "email", email]));
});

test("local:newsletter needs npm run dev in capture mode before it changes or sends anything", async () => {
  const request = async () => {
    throw new TypeError("fetch failed");
  };
  await assert.rejects(newsletter(["--reset"], { env: {}, read, connect: never, request }), /npm run dev/);
});

test("dev:check fails on any failed step, still cleans up, and hides unexpected messages", async () => {
  const lines = [];
  const cleaned = [];
  const passed = await runCheck({
    steps: [
      ["one", async () => {}],
      ["two", async () => { throw new Error("http://127.0.0.1:55421/auth/v1/verify?token=secret"); }],
      ["three", never],
    ],
    cleanup: [
      ["delete the identity", async () => { throw new CheckFailed("Mailpit answered 500."); }],
      ["stop the server", async () => cleaned.push("server")],
    ],
    log: (line) => lines.push(line),
  });

  assert.equal(passed, false);
  assert.deepEqual(cleaned, ["server"]);
  assert.deepEqual(lines, [
    "PASS 1. one",
    "FAIL 2. two: Error",
    "FAIL 3. three (not run: an earlier step failed)",
    "FAIL 4. delete the identity, stop the server (delete the identity: Mailpit answered 500.)",
  ]);
  assert.equal(await runCheck({ steps: [["one", async () => {}]], cleanup: [], log: () => {} }), true);
});
