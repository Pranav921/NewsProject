import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { assertLocalStack, compareSchema, run } from "../scripts/schema-check.mjs";

const why = { reason: "Needed.", usedBy: ["app/page.tsx"] };
const required = {
  tables: {
    notes: {
      ...why,
      columns: {
        user_id: { type: "uuid", ...why },
        link: { type: "text", ...why },
      },
      unique: [{ columns: ["user_id", "link"], onConflict: true, ...why }],
      rls: { ...why, policies: { select: why, insert: why } },
    },
  },
};

/** Catalog rows that satisfy `required`. */
function catalog() {
  return {
    tables: [{ table_name: "notes", rowsecurity: true }],
    columns: [
      { table_name: "notes", column_name: "user_id", data_type: "uuid", udt_name: "uuid" },
      { table_name: "notes", column_name: "link", data_type: "character varying", udt_name: "varchar" },
    ],
    constraints: [{ table_name: "notes", contype: "u", columns: ["link", "user_id"] }],
    indexes: [],
    policies: [
      { tablename: "notes", cmd: "SELECT", roles: ["authenticated"], permissive: "PERMISSIVE" },
      { tablename: "notes", cmd: "INSERT", roles: ["public"], permissive: "PERMISSIVE" },
    ],
  };
}

const failures = (actual, list = required) =>
  compareSchema(list, actual)
    .filter((result) => !result.ok)
    .map((result) => `${result.name}: ${result.found}`);

test("a complete schema passes every requirement", () => {
  const results = compareSchema(required, catalog());

  assert.equal(results.length, 7);
  assert.deepEqual(failures(catalog()), []);
});

test("a missing table fails each of its requirements", () => {
  const actual = { tables: [], columns: [], constraints: [], indexes: [], policies: [] };
  const failed = failures(actual);

  assert.equal(failed.length, 7);
  assert.equal(failed[0], "table notes: table is missing");
});

test("a missing column fails", () => {
  const actual = catalog();
  actual.columns.pop();

  assert.deepEqual(failures(actual), ["column notes.link (text): column is missing"]);
});

test("a wrong type family fails", () => {
  const actual = catalog();
  actual.columns[0] = { ...actual.columns[0], data_type: "bigint", udt_name: "int8" };

  assert.deepEqual(failures(actual), ["column notes.user_id (uuid): bigint"]);
});

test("a missing unique constraint fails", () => {
  const actual = catalog();
  actual.constraints = [{ table_name: "notes", contype: "u", columns: ["user_id"] }];

  assert.deepEqual(failures(actual), ["unique notes (user_id, link): missing"]);
});

test("a full unique index counts, a partial or non-unique one does not", () => {
  const index = (indexdef) => ({ ...catalog(), constraints: [], indexes: [{ tablename: "notes", indexdef }] });
  const on = "ON public.notes USING btree (user_id, link)";

  assert.deepEqual(failures(index(`CREATE UNIQUE INDEX k ${on}`)), []);
  assert.equal(failures(index(`CREATE UNIQUE INDEX k ${on} WHERE (link IS NOT NULL)`)).length, 1);
  assert.equal(failures(index(`CREATE INDEX k ${on}`)).length, 1);
});

test("a primary key requirement is not met by another unique constraint", () => {
  const list = structuredClone(required);
  list.tables.notes.unique[0].primaryKey = true;

  assert.deepEqual(failures(catalog(), list), ["primary key notes (user_id, link): missing"]);
});

test("disabled row-level security fails", () => {
  const actual = catalog();
  actual.tables[0].rowsecurity = false;

  assert.deepEqual(failures(actual), ["row-level security notes: disabled"]);
});

test("a required operation without a usable policy fails", () => {
  for (const change of [{ cmd: "UPDATE" }, { roles: ["anon"] }, { permissive: "RESTRICTIVE" }]) {
    const actual = catalog();
    Object.assign(actual.policies[1], change);

    assert.deepEqual(failures(actual), ["policy notes for insert: missing"]);
  }
});

test("every listed requirement has a reason and names code that exists", () => {
  const list = JSON.parse(readFileSync(new URL("../e2e/supabase/required-schema.json", import.meta.url), "utf8"));
  const requirements = Object.values(list.tables).flatMap((table) => [
    table,
    ...Object.values(table.columns),
    ...(table.unique ?? []),
    ...(table.rls ? [table.rls, ...Object.values(table.rls.policies)] : []),
  ]);

  for (const { reason, usedBy } of requirements) {
    assert.ok(reason && usedBy.length);
    for (const file of usedBy) assert.ok(existsSync(new URL(`../${file}`, import.meta.url)), file);
  }
});

/** A stand-in for `execFileSync` that records each Docker call. */
function fakeDocker({ host = "npipe:////./pipe/docker_engine", project = "kicker-news-e2e" } = {}) {
  const calls = [];
  const exec = (command, args) => {
    calls.push([command, ...args]);
    if (args[0] === "context") return `${host}\n`;
    if (args[0] === "inspect") return `${project}\n`;
    return JSON.stringify({ tables: [], columns: [], constraints: [], indexes: [], policies: [] });
  };
  return { calls, exec };
}

test("anything but the local e2e stack is refused before a query", () => {
  for (const [options, env] of [
    [{ host: "ssh://someone@example.invalid" }, {}],
    [{}, { DOCKER_HOST: "tcp://10.0.0.5:2375" }],
    [{ project: "another-project" }, {}],
  ]) {
    const { calls, exec } = fakeDocker(options);

    assert.throws(() => run({ exec, env, log: () => {} }), /Refused/);
    assert.ok(calls.every(([, verb]) => verb !== "exec"));
  }
  assert.doesNotThrow(() => assertLocalStack(fakeDocker().exec, {}));
});

test("the command prints one line per requirement and exits non-zero on a failure", () => {
  const { exec } = fakeDocker();
  const lines = [];

  assert.equal(run({ exec, env: {}, log: (line) => lines.push(line) }), 1);
  assert.match(lines.at(-1), /^0 passed, \d+ failed\.$/);
  assert.equal(lines.length - 1, Number(/(\d+) failed/.exec(lines.at(-1))[1]));
});
