// Checks that the LOCAL e2e database has everything the code relies on, as listed
// in e2e/supabase/required-schema.json. Reads the catalogs only, never a data row.
// Procedure: e2e/supabase/BASELINE_NOTES.md.
//
//   npm run schema:check
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PROJECT_ID = "kicker-news-e2e";
const CONTAINER = `supabase_db_${PROJECT_ID}`;
const PROJECT_LABEL = "com.supabase.cli.project";
const LOCAL_DOCKER_HOST = /^(npipe:|unix:|tcp:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$))/;
const REQUIRED_SCHEMA = new URL("../e2e/supabase/required-schema.json", import.meta.url);

const TYPE_FAMILIES = {
  text: "text",
  "character varying": "text",
  character: "text",
  citext: "text",
  "timestamp with time zone": "timestamp",
  "timestamp without time zone": "timestamp",
  uuid: "uuid",
  boolean: "boolean",
  smallint: "integer",
  integer: "integer",
  bigint: "integer",
  jsonb: "jsonb",
};

const rows = (query) => `(select coalesce(json_agg(q), '[]'::json) from (${query}) q)`;

// One JSON document, so the database is asked once.
const CATALOG_QUERY = `select json_build_object(
  'tables', ${rows(`select t.table_name, p.rowsecurity
    from information_schema.tables t
    join pg_tables p on p.schemaname = t.table_schema and p.tablename = t.table_name
    where t.table_schema = 'public'`)},
  'columns', ${rows(`select table_name, column_name, data_type, udt_name
    from information_schema.columns where table_schema = 'public'`)},
  'constraints', ${rows(`select r.relname as table_name, c.contype,
      (select json_agg(a.attname) from pg_attribute a
        where a.attrelid = c.conrelid and a.attnum = any (c.conkey)) as columns
    from pg_constraint c
    join pg_class r on r.oid = c.conrelid
    join pg_namespace n on n.oid = r.relnamespace
    where n.nspname = 'public' and c.contype in ('p', 'u')`)},
  'indexes', ${rows(`select tablename, indexdef from pg_indexes where schemaname = 'public'`)},
  'policies', ${rows(`select tablename, cmd, roles, permissive from pg_policies where schemaname = 'public'`)}
)`;

/** The key columns of a unique index, or null when it is not one over plain columns. */
function parseUniqueIndex(indexdef) {
  if (!indexdef.startsWith("CREATE UNIQUE INDEX")) return null;
  const match = /USING \w+ \(([^()]*)\)(.*)$/.exec(indexdef);
  if (!match) return null;

  return {
    columns: match[1].split(",").map((part) => part.trim().split(" ")[0].replaceAll('"', "")),
    predicate: / WHERE (.*)$/.exec(match[2])?.[1] ?? null,
  };
}

const sameColumns = (left, right) =>
  left.length === right.length && left.every((column) => right.includes(column));

function hasUniqueKey(table, requirement, actual) {
  const { columns, primaryKey, onConflict } = requirement;
  const constrained = actual.constraints.some(
    (constraint) =>
      constraint.table_name === table &&
      (!primaryKey || constraint.contype === "p") &&
      sameColumns(constraint.columns, columns),
  );
  if (constrained || primaryKey) return constrained;

  return actual.indexes.some((index) => {
    const unique = index.tablename === table ? parseUniqueIndex(index.indexdef) : null;
    if (!unique || !sameColumns(unique.columns, columns)) return false;
    if (!unique.predicate) return true;
    // A partial index cannot be an `onConflict` target. A lookup by value is
    // still unique when only NULLs are left out.
    return !onConflict && columns.length === 1 && unique.predicate === `(${columns[0]} IS NOT NULL)`;
  });
}

// Only a permissive policy grants anything, and the user client is `authenticated`.
function hasPolicy(table, operation, policies) {
  return policies.some(
    (policy) =>
      policy.tablename === table &&
      policy.permissive === "PERMISSIVE" &&
      (policy.cmd === "ALL" || policy.cmd === operation.toUpperCase()) &&
      policy.roles.some((role) => role === "authenticated" || role === "public"),
  );
}

/**
 * One result per requirement. `actual` holds the catalog rows of `CATALOG_QUERY`.
 * @returns {{ ok: boolean, name: string, found: string, reason: string, usedBy: string[] }[]}
 */
export function compareSchema(required, actual) {
  const results = [];

  for (const [table, spec] of Object.entries(required.tables)) {
    const existing = actual.tables.find((row) => row.table_name === table);
    const add = (name, requirement, ok, found) =>
      results.push({
        ok: Boolean(existing) && ok,
        name,
        found: existing ? found : "table is missing",
        reason: requirement.reason,
        usedBy: requirement.usedBy,
      });

    add(`table ${table}`, spec, true, "present");

    for (const [column, requirement] of Object.entries(spec.columns)) {
      const row = actual.columns.find((entry) => entry.table_name === table && entry.column_name === column);
      const type = row && (row.data_type === "USER-DEFINED" ? row.udt_name : row.data_type);
      const accepted = [requirement.type].flat();
      add(
        `column ${table}.${column} (${accepted.join(" or ")})`,
        requirement,
        accepted.includes(TYPE_FAMILIES[type]),
        row ? type : "column is missing",
      );
    }

    for (const requirement of spec.unique ?? []) {
      const ok = hasUniqueKey(table, requirement, actual);
      const kind = requirement.primaryKey ? "primary key" : "unique";
      add(`${kind} ${table} (${requirement.columns.join(", ")})`, requirement, ok, ok ? "present" : "missing");
    }

    if (!spec.rls) continue;
    const enabled = existing?.rowsecurity === true;
    add(`row-level security ${table}`, spec.rls, enabled, enabled ? "enabled" : "disabled");

    for (const [operation, requirement] of Object.entries(spec.rls.policies)) {
      const ok = hasPolicy(table, operation, actual.policies);
      add(`policy ${table} for ${operation}`, requirement, ok, ok ? "present" : "missing");
    }
  }

  return results;
}

/** Throws unless Docker is on this machine and the container belongs to the local e2e stack. */
export function assertLocalStack(exec, env) {
  const docker = (args) => String(exec("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })).trim();
  const notRunning = "Start it with: npm run stack:start";

  let host;
  let project;
  try {
    host = env.DOCKER_HOST || docker(["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"]);
  } catch {
    throw new Error("Refused: Docker is not available.");
  }
  if (!LOCAL_DOCKER_HOST.test(host)) {
    throw new Error("Refused: Docker points at another machine. Only the local e2e stack may be checked.");
  }
  try {
    project = docker(["inspect", "--format", `{{index .Config.Labels "${PROJECT_LABEL}"}}`, CONTAINER]);
  } catch {
    throw new Error(`Refused: the container ${CONTAINER} was not found. ${notRunning}`);
  }
  if (project !== PROJECT_ID) {
    throw new Error(`Refused: ${CONTAINER} is not part of the local ${PROJECT_ID} stack.`);
  }
}

export function run({ exec = execFileSync, env = process.env, log = console.log } = {}) {
  assertLocalStack(exec, env);

  const output = exec(
    "docker",
    ["exec", CONTAINER, "psql", "-U", "postgres", "-d", "postgres", "-X", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-c", CATALOG_QUERY],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 16 * 1024 * 1024 },
  );
  const results = compareSchema(JSON.parse(readFileSync(REQUIRED_SCHEMA, "utf8")), JSON.parse(String(output)));

  for (const { ok, name, found, reason, usedBy } of results) {
    log(ok ? `PASS ${name}` : `FAIL ${name}: ${found}. ${reason} (${usedBy.join(", ")})`);
  }
  const failed = results.filter((result) => !result.ok).length;
  log(`${results.length - failed} passed, ${failed} failed.`);

  return failed ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = run();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
